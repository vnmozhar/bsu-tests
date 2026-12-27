import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  clearSessionCookie,
  getAuthenticatedIdentity,
  getAvailableTenants,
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

    const tenants = await getAvailableTenants(database, identity)
    sendJson(response, 200, {
      status: 'ok',
      identity: {
        identifier: identity.identifier,
        systemRole: identity.systemRole ?? null,
        memberships: identity.memberships,
        activeTenantId: identity.activeTenantId ?? null,
      },
      tenants: tenants.map(({ _id, name }) => ({ id: _id, name })),
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Session check failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
