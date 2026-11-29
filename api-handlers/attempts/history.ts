import type { IncomingMessage, ServerResponse } from 'node:http'
import { getDatabase } from '../../server/mongodb.js'
import {
  ensureAttemptIndexes,
  type AttemptDocument,
} from '../../server/attempts.js'
import { getRequestIdentity } from '../../server/request-identity.js'
import { sendJson } from '../../server/http.js'

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET')
    sendJson(response, 405, { status: 'method_not_allowed' })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getRequestIdentity(database, request, response)
    if (!identity) return
    await ensureAttemptIndexes(database)

    const attempts = await database
      .collection<AttemptDocument>('attempts')
      .find({
        tenantId: identity.tenantId,
        accessIdentityId: identity._id,
        status: { $in: ['submitted', 'abandoned'] },
      })
      .sort({ startedAt: -1 })
      .limit(50)
      .toArray()

    sendJson(response, 200, {
      status: 'ok',
      attempts: attempts.map((attempt) => ({
        id: attempt._id,
        sourceKey: attempt.sourceKey,
        startedAt: attempt.startedAt,
        durationSeconds: attempt.durationSeconds,
        feedbackMode: attempt.feedbackMode,
        questionCount: attempt.questions.length,
        result: attempt.result ?? null,
        status: attempt.status,
      })),
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Attempt history request failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
