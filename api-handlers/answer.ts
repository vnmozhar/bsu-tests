import type { IncomingMessage, ServerResponse } from 'node:http'
import { getDatabase, getMongoClient } from '../server/mongodb.js'
import { reviewAnswer, type TestVersionDocument } from '../server/legacy-tests.js'
import { type AttemptDocument } from '../server/attempts.js'
import {
  ensureLearningIndexes,
  type LearningSessionDocument,
} from '../server/learning.js'
import { getRequestIdentity } from '../server/request-identity.js'
import { HttpInputError, readJsonBody, sendJson } from '../server/http.js'
import {
  applyGamificationAward,
  ensureGamificationIndexes,
} from '../server/gamification.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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
    body = await readJsonBody(request)
  } catch (error) {
    if (error instanceof HttpInputError) {
      sendJson(response, error.statusCode, { status: 'invalid_request' })
      return
    }
    throw error
  }

  if (
    !isRecord(body) ||
    typeof body.testId !== 'string' ||
    !Number.isSafeInteger(body.questionId) ||
    (typeof body.attemptId !== 'string' &&
      typeof body.learningSessionId !== 'string') ||
    (typeof body.attemptId === 'string' &&
      typeof body.learningSessionId === 'string') ||
    (body.answer !== undefined &&
      (!Array.isArray(body.answer) ||
        body.answer.some((value) => typeof value !== 'string')))
  ) {
    sendJson(response, 400, { status: 'invalid_request' })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getRequestIdentity(database, request, response)
    if (!identity) return
    await ensureLearningIndexes(database)
    await ensureGamificationIndexes(database)

    let versionId: string | undefined
    if (typeof body.attemptId === 'string') {
      if (!Array.isArray(body.answer)) {
        sendJson(response, 400, { status: 'invalid_answer' })
        return
      }
      const attempt = await database.collection<AttemptDocument>('attempts').findOne({
        _id: body.attemptId,
        tenantId: identity.tenantId,
        accessIdentityId: identity._id,
        testBankId: identity.testBankId,
        expiresAt: { $gt: new Date() },
        status: 'in_progress',
        feedbackMode: 'live',
      })
      versionId = attempt?.questions.find(
        (item) => item.testId === body.testId && item.questionId === body.questionId
      )?.versionId
    } else {
      const learningSessionId =
        typeof body.learningSessionId === 'string' ? body.learningSessionId : ''
      const learningSession = await database
        .collection<LearningSessionDocument>('learningSessions')
        .findOne({
          _id: learningSessionId,
          accessIdentityId: identity._id,
          tenantId: identity.tenantId,
          testBankId: identity.testBankId,
          expiresAt: { $gt: new Date() },
        })
      versionId = learningSession?.questions.find(
        (item) => item.testId === body.testId && item.questionId === body.questionId
      )?.versionId
    }

    const answer = (body.answer as string[] | undefined) ?? []
    if (!versionId) {
      sendJson(response, 404, { status: 'not_found' })
      return
    }

    const version = await database.collection<TestVersionDocument>('testVersions').findOne({
      _id: versionId,
      testId: body.testId,
      tenantId: identity.tenantId,
      testBankId: identity.testBankId,
    })
    const question = version?.questions.find((item) => item.id === body.questionId)
    if (!question) {
      sendJson(response, 503, { status: 'question_unavailable' })
      return
    }
    const dropdownCount = question.type === 'dropdown_group' ? question.dropdowns?.length ?? 0 : 0
    if (question.type === 'dropdown_group') {
      if (
        answer.length !== dropdownCount ||
        answer.some((key) => !Object.prototype.hasOwnProperty.call(question.options, key)) ||
        (question.dropdowns ?? []).some((dropdown, index) => !dropdown.optionKeys.includes(answer[index]))
      ) {
        sendJson(response, 400, { status: 'invalid_answer' })
        return
      }
    } else if (question.type === 'cloze') {
      const blanks = [...(question.cloze?.blanks ?? [])].sort((a, b) => a.start - b.start)
      if (
        answer.length !== blanks.length ||
        answer.some((key) => !Object.prototype.hasOwnProperty.call(question.options, key)) ||
        blanks.some((blank, index) => !blank.optionKeys.includes(answer[index]))
      ) {
        sendJson(response, 400, { status: 'invalid_answer' })
        return
      }
    } else if (
      (question.selection === 'single' && answer.length > 1) ||
      answer.some((key) => !Object.prototype.hasOwnProperty.call(question.options, key))
    ) {
      sendJson(response, 400, { status: 'invalid_answer' })
      return
    }

    const review = reviewAnswer(
      {
        testId: body.testId,
        questionId: question.id,
        versionId,
        question,
      },
      answer
    )

    if (typeof body.learningSessionId === 'string' && answer.length > 0) {
      const client = await getMongoClient()
      const session = client.startSession()
      try {
        await session.withTransaction(async () => {
          await applyGamificationAward(
            database,
            identity,
            'learning_answer',
            `${body.learningSessionId}:${body.testId}:${body.questionId}`,
            5,
            1,
            new Date(),
            session
          )
        })
      } finally {
        await session.endSession()
      }
    }

    sendJson(response, 200, { status: 'ok', review })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Answer check failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
