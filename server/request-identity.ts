import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Db } from 'mongodb'
import {
  clearSessionCookie,
  getAuthenticatedIdentity,
  getSessionToken,
  resolveActiveIdentity,
  type ActiveAccessIdentity,
} from './auth.js'
import { sendJson } from './http.js'

export async function getRequestIdentity(
  database: Db,
  request: IncomingMessage,
  response: ServerResponse
): Promise<ActiveAccessIdentity | null> {
  const identity = await getAuthenticatedIdentity(database, request)
  if (!identity) {
    if (getSessionToken(request)) response.setHeader('Set-Cookie', clearSessionCookie())
    sendJson(response, 401, { status: 'unauthenticated' })
    return null
  }

  const activeIdentity = await resolveActiveIdentity(database, identity)
  if (activeIdentity) return activeIdentity

  sendJson(response, 409, { status: 'tenant_required' })
  return null
}
