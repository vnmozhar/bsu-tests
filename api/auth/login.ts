import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  clearLoginRateLimit,
  createSession,
  deleteSession,
  ensureAuthIndexes,
  getClientIp,
  getLoginRateLimitExpiry,
  isValidIdentifier,
  normalizeIdentifier,
  recordAuthEvent,
  recordFailedLogin,
  serializeSessionCookie,
  verifyAccessKey,
  type AccessIdentity,
} from '../../server/auth.js'
import { getDatabase } from '../../server/mongodb.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function logDatabaseError(error: unknown): void {
  const missingVariables = ['MONGODB_URI', 'MONGODB_DB_NAME'].filter(
    (name) => !process.env[name]
  )

  if (missingVariables.length > 0) {
    console.error(`Login request failed: missing ${missingVariables.join(', ')}.`)
    return
  }

  const errorName = error instanceof Error ? error.name : 'UnknownError'
  console.error(`Login request failed (${errorName}).`)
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

  if (
    !isRecord(body) ||
    typeof body.identifier !== 'string' ||
    typeof body.accessKey !== 'string' ||
    body.accessKey.length === 0 ||
    body.accessKey.length > 256
  ) {
    sendJson(response, 400, { status: 'invalid_request' })
    return
  }

  const identifier = normalizeIdentifier(body.identifier)
  const accessKey = body.accessKey

  try {
    const database = await getDatabase()
    await ensureAuthIndexes(database)

    const clientIp = getClientIp(request)
    const rateLimitKey = clientIp ?? 'unknown'
    const now = new Date()
    const rateLimitExpiry = await getLoginRateLimitExpiry(database, rateLimitKey, now)

    if (rateLimitExpiry) {
      await recordAuthEvent(database, request, 'login', 'rate_limited')
      response.setHeader(
        'Retry-After',
        String(Math.max(1, Math.ceil((rateLimitExpiry.getTime() - now.getTime()) / 1_000)))
      )
      sendJson(response, 429, { status: 'too_many_attempts' })
      return
    }

    const identity = isValidIdentifier(identifier)
      ? await database
          .collection<AccessIdentity>('accessIdentities')
          .findOne({ identifier })
      : null
    const validKey = verifyAccessKey(identity?.accessKeyHash, accessKey)

    if (!identity || identity.status !== 'active' || !validKey) {
      await recordFailedLogin(database, rateLimitKey, now)
      await recordAuthEvent(database, request, 'login', 'failure', identity)
      sendJson(response, 401, { status: 'invalid_credentials' })
      return
    }

    const session = await createSession(database, identity)
    await clearLoginRateLimit(database, rateLimitKey)

    try {
      await recordAuthEvent(database, request, 'login', 'success', identity)
    } catch (error) {
      await deleteSession(database, session.sessionId)
      throw error
    }

    response.setHeader('Set-Cookie', serializeSessionCookie(session.token))
    sendJson(response, 200, {
      status: 'ok',
      identity: {
        identifier: identity.identifier,
        role: identity.role,
      },
    })
  } catch (error) {
    logDatabaseError(error)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
