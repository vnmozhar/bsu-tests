import { randomInt, randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getDatabase, getMongoClient } from '../../server/mongodb.js'
import { recordAuditEvent } from '../../server/auth.js'
import {
  getQuestionReferences,
  getPublicQuestion,
  type QuestionReference,
  type TestDocument,
} from '../../server/legacy-tests.js'
import {
  ensureAttemptIndexes,
  type AttemptDocument,
} from '../../server/attempts.js'
import { getRequestIdentity } from '../../server/request-identity.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'
import { isTestVisibleToIdentity } from '../../server/assignments.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function shuffle<T>(values: T[]): T[] {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1)
    ;[values[index], values[swapIndex]] = [values[swapIndex], values[index]]
  }
  return values
}

class AttemptSourceUnavailableError extends Error {}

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
    typeof body.sourceKey !== 'string' ||
    !Number.isSafeInteger(body.questionCount) ||
    (body.questionCount as number) < 1 ||
    !['live', 'end'].includes(String(body.feedbackMode)) ||
    !Number.isSafeInteger(body.secondsPerQuestion) ||
    (body.secondsPerQuestion as number) < 5 ||
    (body.secondsPerQuestion as number) > 60
  ) {
    sendJson(response, 400, { status: 'invalid_request' })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getRequestIdentity(database, request, response)
    if (!identity) return
    await ensureAttemptIndexes(database)

    const pool = await getQuestionReferences(
      database,
      identity.testBankId,
      identity.tenantId,
      body.sourceKey
    )
    if (!pool) {
      sendJson(response, 404, { status: 'not_found' })
      return
    }
    if ((body.questionCount as number) > pool.length) {
      sendJson(response, 400, { status: 'question_count_exceeds_source' })
      return
    }

    const selected = shuffle([...pool]).slice(0, body.questionCount as number)
    const testIds = [...new Set(selected.map((reference) => reference.testId))]
    for (const testId of testIds) {
      if (!await isTestVisibleToIdentity(database, identity.tenantId, identity.testBankId, identity.identifier, testId)) {
        sendJson(response, 403, { status: 'test_not_assigned' })
        return
      }
    }
    const attemptId = randomUUID()
    const startedAt = new Date()
    const attempt: AttemptDocument = {
      _id: attemptId,
      tenantId: identity.tenantId,
      accessIdentityId: identity._id,
      testBankId: identity.testBankId,
      sourceKey: body.sourceKey,
      feedbackMode: body.feedbackMode as 'live' | 'end',
      secondsPerQuestion: body.secondsPerQuestion as number,
      questions: selected.map(({ testId, questionId, versionId }) => ({
        testId,
        questionId,
        versionId,
      })),
      startedAt,
      expiresAt: new Date(startedAt.getTime() + 12 * 60 * 60 * 1_000),
      status: 'in_progress',
    }

    const client = await getMongoClient()
    const session = client.startSession()
    let sourceUnavailable = false
    try {
      await session.withTransaction(async () => {
        const testIds = [...new Set(attempt.questions.map((question) => question.testId))].sort()
        for (const testId of testIds) {
          const result = await database.collection<TestDocument>('tests').updateOne(
            {
              _id: testId,
              testBankId: identity.testBankId,
              tenantId: identity.tenantId,
              status: 'published',
            },
            { $inc: { attemptCount: 1 } },
            { session }
          )
          if (result.matchedCount !== 1) {
            sourceUnavailable = true
            throw new AttemptSourceUnavailableError()
          }
        }
        await database.collection<AttemptDocument>('attempts').insertOne(attempt, { session })
        await recordAuditEvent(
          database,
          request,
          'attempt.started',
          'success',
          identity,
          session
        )
      })
    } catch (error) {
      if (!(error instanceof AttemptSourceUnavailableError)) throw error
    } finally {
      await session.endSession()
    }

    if (sourceUnavailable) {
      sendJson(response, 409, { status: 'not_found' })
      return
    }

    sendJson(response, 201, {
      status: 'ok',
      attemptId,
      questions: selected.map((reference: QuestionReference) => getPublicQuestion(reference)),
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Attempt start failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
