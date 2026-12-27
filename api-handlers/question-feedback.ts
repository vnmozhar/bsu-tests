import type { IncomingMessage, ServerResponse } from 'node:http'
import { getDatabase } from '../server/mongodb.js'
import { getRequestIdentity } from '../server/request-identity.js'
import { HttpInputError, readJsonBody, sendJson } from '../server/http.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export default async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
  try {
    const database = await getDatabase()
    const identity = await getRequestIdentity(database, request, response)
    if (!identity) return
    if (request.method === 'GET') {
      sendJson(response, 200, {
        status: 'ok',
        feedback: await database.collection('questionFeedback').find({
          tenantId: identity.tenantId,
          accessIdentityId: identity._id,
        }).sort({ createdAt: -1 }).toArray(),
      })
      return
    }
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'GET, POST')
      sendJson(response, 405, { status: 'method_not_allowed' })
      return
    }
    let body: unknown
    try { body = await readJsonBody(request, 16 * 1024) } catch (error) {
      if (error instanceof HttpInputError) { sendJson(response, error.statusCode, { status: 'invalid_request' }); return }
      throw error
    }
    if (!isRecord(body) || typeof body.testId !== 'string' || !Number.isSafeInteger(body.questionId) ||
        typeof body.comment !== 'string' || body.comment.trim().length < 3 || body.comment.length > 4000) {
      sendJson(response, 400, { status: 'invalid_request' })
      return
    }
    const test = await database.collection<{ _id: string; tenantId: string; testBankId: string }>('tests').findOne({
      _id: body.testId,
      tenantId: identity.tenantId,
      testBankId: identity.testBankId,
    })
    if (!test) {
      sendJson(response, 404, { status: 'test_not_found' })
      return
    }
    await database.collection('questionFeedback').insertOne({
      tenantId: identity.tenantId,
      testBankId: identity.testBankId,
      accessIdentityId: identity._id,
      testId: body.testId,
      questionId: body.questionId,
      attemptId: typeof body.attemptId === 'string' ? body.attemptId : null,
      comment: body.comment.trim(),
      status: 'new',
      createdAt: new Date(),
    })
    sendJson(response, 201, { status: 'ok' })
  } catch (error) {
    console.error('Question feedback request failed.')
    sendJson(response, 503, { status: 'unavailable' })
  }
}
