import type { IncomingMessage, ServerResponse } from 'node:http'
import { ObjectId } from 'mongodb'
import { getDatabase } from '../server/mongodb.js'
import { getRequestIdentity } from '../server/request-identity.js'
import { HttpInputError, readJsonBody, sendJson } from '../server/http.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function canReview(role: string): boolean {
  return role === 'editor' || role === 'admin' || role === 'superadmin'
}

export default async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
  try {
    const database = await getDatabase()
    const identity = await getRequestIdentity(database, request, response)
    if (!identity) return
    const reviewAllowed = canReview(identity.role)
    const collection = database.collection('questionFeedback')

    if (request.method === 'GET') {
      const feedback = await collection.find(reviewAllowed
        ? { tenantId: identity.tenantId, testBankId: identity.testBankId }
        : { tenantId: identity.tenantId, testBankId: identity.testBankId, accessIdentityId: identity._id }
      ).sort({ createdAt: -1 }).toArray()
      sendJson(response, 200, {
        status: 'ok',
        feedback: feedback.map((item) => ({
          ...item,
          _id: String(item._id),
          accessIdentityId: String(item.accessIdentityId),
        })),
      })
      return
    }

    if (request.method === 'POST') {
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
      const result = await collection.insertOne({
        tenantId: identity.tenantId,
        testBankId: identity.testBankId,
        accessIdentityId: identity._id,
        testId: body.testId,
        questionId: body.questionId,
        attemptId: typeof body.attemptId === 'string' ? body.attemptId : null,
        comment: body.comment.trim(),
        status: 'new',
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      sendJson(response, 201, { status: 'ok', id: result.insertedId.toHexString() })
      return
    }

    if (request.method === 'PATCH') {
      if (!reviewAllowed) {
        sendJson(response, 403, { status: 'review_access_required' })
        return
      }
      let body: unknown
      try { body = await readJsonBody(request, 16 * 1024) } catch (error) {
        if (error instanceof HttpInputError) { sendJson(response, error.statusCode, { status: 'invalid_request' }); return }
        throw error
      }
      if (!isRecord(body) || typeof body.id !== 'string' ||
          !['reviewed', 'accepted', 'rejected'].includes(String(body.status)) ||
          (body.response !== undefined && typeof body.response !== 'string')) {
        sendJson(response, 400, { status: 'invalid_request' })
        return
      }
      if (!ObjectId.isValid(body.id)) {
        sendJson(response, 400, { status: 'invalid_feedback_id' })
        return
      }
      const result = await collection.updateOne({
        _id: new ObjectId(body.id),
        tenantId: identity.tenantId,
        testBankId: identity.testBankId,
      }, {
        $set: {
          status: body.status,
          response: typeof body.response === 'string' ? body.response.trim().slice(0, 4000) : '',
          reviewedAt: new Date(),
          reviewedBy: identity._id,
        },
      })
      if (result.matchedCount !== 1) {
        sendJson(response, 404, { status: 'feedback_not_found' })
        return
      }
      sendJson(response, 200, { status: 'ok' })
      return
    }

    response.setHeader('Allow', 'GET, POST, PATCH')
    sendJson(response, 405, { status: 'method_not_allowed' })
  } catch (error) {
    console.error('Question feedback request failed.')
    sendJson(response, 503, { status: 'unavailable' })
  }
}
