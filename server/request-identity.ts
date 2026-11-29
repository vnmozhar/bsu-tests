import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Db } from 'mongodb'
import {
  clearSessionCookie,
  getAuthenticatedIdentity,
  getSessionToken,
  type AccessIdentity,
} from './auth'
import { sendJson } from './http'

export async function getRequestIdentity(
  database: Db,
  request: IncomingMessage,
  response: ServerResponse
): Promise<AccessIdentity | null> {
  const identity = await getAuthenticatedIdentity(database, request)
  if (identity) return identity

  if (getSessionToken(request)) response.setHeader('Set-Cookie', clearSessionCookie())
  sendJson(response, 401, { status: 'unauthenticated' })
  return null
}
