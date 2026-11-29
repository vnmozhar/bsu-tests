import type { IncomingMessage, ServerResponse } from 'node:http'
import { getDatabase, getMongoClient } from '../../server/mongodb.js'
import { recordAuditEvent } from '../../server/auth.js'
import {
  ensureAttemptIndexes,
  type AttemptDocument,
} from '../../server/attempts.js'
import { getRequestIdentity } from '../../server/request-identity.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'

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

  if (!isRecord(body) || typeof body.attemptId !== 'string') {
    sendJson(response, 400, { status: 'invalid_request' })
    return
  }
  const attemptId = body.attemptId

  try {
    const database = await getDatabase()
    const identity = await getRequestIdentity(database, request, response)
    if (!identity) return
    await ensureAttemptIndexes(database)

    const client = await getMongoClient()
    const session = client.startSession()
    let attemptNotFound = false
    try {
      await session.withTransaction(async () => {
        const result = await database.collection<AttemptDocument>('attempts').updateOne(
          {
            _id: attemptId,
            tenantId: identity.tenantId,
            accessIdentityId: identity._id,
            expiresAt: { $gt: new Date() },
            status: 'in_progress',
          },
          {
            $set: { status: 'abandoned', submittedAt: new Date() },
            $unset: { expiresAt: '' },
          },
          { session }
        )
        if (result.matchedCount === 0) {
          attemptNotFound = true
          throw new Error('Attempt is no longer active.')
        }

        await recordAuditEvent(
          database,
          request,
          'attempt.abandoned',
          'success',
          identity,
          session
        )
      })
    } catch (error) {
      if (!attemptNotFound) throw error
      sendJson(response, 404, { status: 'attempt_not_found' })
      return
    } finally {
      await session.endSession()
    }

    sendJson(response, 200, { status: 'ok' })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Attempt abandonment failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
