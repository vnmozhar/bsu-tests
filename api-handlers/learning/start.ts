import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getDatabase } from '../../server/mongodb.js'
import {
  getQuestionReferences,
  getPublicQuestion,
} from '../../server/legacy-tests.js'
import {
  ensureLearningIndexes,
  getLearningQuestionRefs,
  type LearningSessionDocument,
} from '../../server/learning.js'
import { getRequestIdentity } from '../../server/request-identity.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'
import { isTestVisibleToIdentity } from '../../server/assignments.js'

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

  if (!isRecord(body) || typeof body.sourceKey !== 'string') {
    sendJson(response, 400, { status: 'invalid_request' })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getRequestIdentity(database, request, response)
    if (!identity) return
    await ensureLearningIndexes(database)

    const references = await getQuestionReferences(
      database,
      identity.testBankId,
      identity.tenantId,
      body.sourceKey
    )
    if (!references) {
      sendJson(response, 404, { status: 'not_found' })
      return
    }
    const testIds = [...new Set(references.map((reference) => reference.testId))]
    for (const testId of testIds) {
      if (!await isTestVisibleToIdentity(database, identity.tenantId, identity.testBankId, identity.identifier, testId)) {
        sendJson(response, 403, { status: 'test_not_assigned' })
        return
      }
    }

    const now = new Date()
    const sessionId = randomUUID()
    const session: LearningSessionDocument = {
      _id: sessionId,
      accessIdentityId: identity._id,
      tenantId: identity.tenantId,
      testBankId: identity.testBankId,
      questions: getLearningQuestionRefs(references),
      createdAt: now,
      expiresAt: new Date(now.getTime() + 12 * 60 * 60 * 1_000),
    }
    await database.collection<LearningSessionDocument>('learningSessions').insertOne(session)

    sendJson(response, 201, {
      status: 'ok',
      sessionId,
      questions: references.map(getPublicQuestion),
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Learning session start failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
