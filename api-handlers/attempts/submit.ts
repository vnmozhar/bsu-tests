import type { IncomingMessage, ServerResponse } from 'node:http'
import { getDatabase, getMongoClient } from '../../server/mongodb.js'
import { recordAuditEvent } from '../../server/auth.js'
import {
  reviewAnswer,
  type AnswerReview,
  type TestVersionDocument,
} from '../../server/legacy-tests.js'
import {
  ensureAttemptIndexes,
  type AttemptDocument,
} from '../../server/attempts.js'
import { getRequestIdentity } from '../../server/request-identity.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'
import {
  applyGamificationAward,
  ensureGamificationIndexes,
  type GamificationProfile,
} from '../../server/gamification.js'

interface SubmittedAnswer {
  testId: string
  questionId: number
  answer: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSubmittedAnswer(value: unknown): value is SubmittedAnswer {
  return (
    isRecord(value) &&
    typeof value.testId === 'string' &&
    Number.isSafeInteger(value.questionId) &&
    Array.isArray(value.answer) &&
    value.answer.every((item) => typeof item === 'string')
  )
}

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    sendJson(response, 405, { status: 'method_not_allowed' })
    return
  }

  let body: unknown
  try {
    body = await readJsonBody(request, 64 * 1024)
  } catch (error) {
    if (error instanceof HttpInputError) {
      sendJson(response, error.statusCode, { status: 'invalid_request' })
      return
    }
    throw error
  }

  if (
    !isRecord(body) ||
    typeof body.attemptId !== 'string' ||
    !Array.isArray(body.answers) ||
    !body.answers.every(isSubmittedAnswer)
  ) {
    sendJson(response, 400, { status: 'invalid_request' })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getRequestIdentity(database, request, response)
    if (!identity) return
    await ensureAttemptIndexes(database)
    await ensureGamificationIndexes(database)

    const attempts = database.collection<AttemptDocument>('attempts')
    const attempt = await attempts.findOne({
      _id: body.attemptId,
      tenantId: identity.tenantId,
      accessIdentityId: identity._id,
      expiresAt: { $gt: new Date() },
      status: 'in_progress',
    })
    if (!attempt) {
      sendJson(response, 404, { status: 'attempt_not_found' })
      return
    }

    const selectedByRef = new Map(
      attempt.questions.map((reference) => [
        `${reference.testId}:${reference.questionId}`,
        reference,
      ])
    )
    const answersByRef = new Map<string, string[]>()
    for (const submitted of body.answers as SubmittedAnswer[]) {
      const key = `${submitted.testId}:${submitted.questionId}`
      const reference = selectedByRef.get(key)
      if (!reference || answersByRef.has(key)) {
        sendJson(response, 400, { status: 'invalid_answer' })
        return
      }
      answersByRef.set(key, submitted.answer)
    }

    const versions = new Map<string, TestVersionDocument | null>()
    for (const reference of attempt.questions) {
      if (!versions.has(reference.versionId)) {
        versions.set(
          reference.versionId,
          await database.collection<TestVersionDocument>('testVersions').findOne({
            _id: reference.versionId,
            testId: reference.testId,
            tenantId: identity.tenantId,
            testBankId: identity.testBankId,
          })
        )
      }
    }

    const reviews: AnswerReview[] = []
    for (const reference of attempt.questions) {
      const version = versions.get(reference.versionId)
      const question = version?.questions.find((item) => item.id === reference.questionId)
      if (!question) {
        sendJson(response, 503, { status: 'attempt_data_unavailable' })
        return
      }

      const key = `${reference.testId}:${reference.questionId}`
      const answer = answersByRef.get(key) ?? []
      const dropdownCount = question.type === 'dropdown_group' ? question.dropdowns?.length ?? 0 : 0
      const clozeBlanks = question.type === 'cloze'
        ? [...(question.cloze?.blanks ?? [])].sort((a, b) => a.start - b.start)
        : []
      const invalidDropdownAnswer =
        question.type === 'dropdown_group' &&
        (
          answer.length !== dropdownCount ||
          answer.some((option) => !Object.prototype.hasOwnProperty.call(question.options, option)) ||
          (question.dropdowns ?? []).some((dropdown, index) => !dropdown.optionKeys.includes(answer[index]))
        )
      const invalidClozeAnswer =
        question.type === 'cloze' &&
        (
          answer.length !== clozeBlanks.length ||
          answer.some((option) => !Object.prototype.hasOwnProperty.call(question.options, option)) ||
          clozeBlanks.some((blank, index) => !blank.optionKeys.includes(answer[index]))
        )
      const invalidChoiceAnswer =
        question.type !== 'dropdown_group' && question.type !== 'cloze' &&
        (
          (question.selection === 'single' && answer.length > 1) ||
          answer.some((option) => !Object.prototype.hasOwnProperty.call(question.options, option))
        )
      if (invalidDropdownAnswer || invalidClozeAnswer || invalidChoiceAnswer) {
        sendJson(response, 400, { status: 'invalid_answer' })
        return
      }
      reviews.push(
        reviewAnswer(
          { ...reference, question },
          answer
        )
      )
    }

    const correct = reviews.filter((review) => review.isCorrect).length
    const total = reviews.length
    const percent = Math.round((correct / total) * 100)
    const submittedAt = new Date()
    const answers = [...answersByRef].map(([key, answer]) => ({ key, answer }))
    const client = await getMongoClient()
    const session = client.startSession()
    let attemptAlreadySubmitted = false
    let gamification: GamificationProfile | undefined
    try {
      await session.withTransaction(async () => {
        const updateResult = await attempts.updateOne(
          {
            _id: attempt._id,
            tenantId: identity.tenantId,
            accessIdentityId: identity._id,
            expiresAt: { $gt: submittedAt },
            status: 'in_progress',
          },
          {
            $set: {
              status: 'submitted',
              submittedAt,
              durationSeconds: Math.max(
                0,
                Math.round((submittedAt.getTime() - attempt.startedAt.getTime()) / 1_000)
              ),
              answers,
              result: { correct, total, percent },
            },
            $unset: { expiresAt: '' },
          },
          { session }
        )
        if (updateResult.modifiedCount !== 1) {
          attemptAlreadySubmitted = true
          throw new Error('Attempt is no longer active.')
        }

        await recordAuditEvent(
          database,
          request,
          'attempt.submitted',
          'success',
          identity,
          session
        )
        gamification = await applyGamificationAward(
          database,
          identity,
          'quiz_submission',
          attempt._id,
          20 + Math.round(percent / 2),
          1,
          submittedAt,
          session
        )
      })
    } catch (error) {
      if (attemptAlreadySubmitted) {
        sendJson(response, 409, { status: 'attempt_already_submitted' })
        return
      }
      throw error
    } finally {
      await session.endSession()
    }

    sendJson(response, 200, {
      status: 'ok',
      result: { correct, total, percent },
      questions: reviews,
      ...(gamification ? { gamification } : {}),
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Attempt submission failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
