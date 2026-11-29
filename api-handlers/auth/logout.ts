import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  clearSessionCookie,
  deleteSession,
  ensureAuthIndexes,
  getAuthenticatedIdentity,
  hashSessionToken,
  getSessionToken,
  recordAuthEvent,
} from '../../server/auth.js'
import { getDatabase } from '../../server/mongodb.js'
import { sendJson } from '../../server/http.js'

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    sendJson(response, 405, { status: 'method_not_allowed' })
    return
  }

  response.setHeader('Set-Cookie', clearSessionCookie())
  const token = getSessionToken(request)

  if (!token) {
    sendJson(response, 200, { status: 'ok' })
    return
  }

  try {
    const database = await getDatabase()
    await ensureAuthIndexes(database)

    const identity = await getAuthenticatedIdentity(database, request)
    await deleteSession(database, hashSessionToken(token))

    if (identity) {
      await recordAuthEvent(database, request, 'logout', 'success', identity)
    }

    sendJson(response, 200, { status: 'ok' })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Logout request failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
