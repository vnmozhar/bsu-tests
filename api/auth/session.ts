import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  clearSessionCookie,
  getAuthenticatedIdentity,
  getSessionToken,
} from '../../server/auth.js'
import { getDatabase } from '../../server/mongodb.js'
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
    const identity = await getAuthenticatedIdentity(database, request)

    if (!identity) {
      if (getSessionToken(request)) {
        response.setHeader('Set-Cookie', clearSessionCookie())
      }
      sendJson(response, 401, { status: 'unauthenticated' })
      return
    }

    sendJson(response, 200, {
      status: 'ok',
      identity: {
        identifier: identity.identifier,
        role: identity.role,
      },
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Session check failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
