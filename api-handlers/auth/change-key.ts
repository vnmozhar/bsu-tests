import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  clearSessionCookie,
  getAuthenticatedIdentity,
  getSessionToken,
  hashAccessKey,
  verifyAccessKey,
} from '../../server/auth.js'
import { getDatabase } from '../../server/mongodb.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export default async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    sendJson(response, 405, { status: 'method_not_allowed' })
    return
  }

  let body: unknown
  try {
    body = await readJsonBody(request, 16 * 1024)
  } catch (error) {
    if (error instanceof HttpInputError) {
      sendJson(response, error.statusCode, { status: 'invalid_request' })
      return
    }
    throw error
  }
  if (!isRecord(body) ||
      typeof body.currentAccessKey !== 'string' ||
      typeof body.newAccessKey !== 'string' ||
      body.newAccessKey.length < 8 ||
      body.newAccessKey.length > 256 ||
      body.currentAccessKey === body.newAccessKey) {
    sendJson(response, 400, { status: 'invalid_request' })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getAuthenticatedIdentity(database, request)
    if (!identity) {
      if (getSessionToken(request)) response.setHeader('Set-Cookie', clearSessionCookie())
      sendJson(response, 401, { status: 'unauthenticated' })
      return
    }
    if (!await verifyAccessKey(identity.accessKeyHash, body.currentAccessKey)) {
      sendJson(response, 401, { status: 'invalid_current_access_key' })
      return
    }

    await database.collection('accessIdentities').updateOne(
      { _id: identity._id, accessKeyHash: identity.accessKeyHash },
      { $set: { accessKeyHash: await hashAccessKey(body.newAccessKey) } }
    )
    await database.collection('sessions').deleteMany({ accessIdentityId: identity._id })
    response.setHeader('Set-Cookie', clearSessionCookie())
    sendJson(response, 200, { status: 'ok' })
  } catch (error) {
    console.error('Access key change failed.')
    sendJson(response, 503, { status: 'unavailable' })
  }
}
