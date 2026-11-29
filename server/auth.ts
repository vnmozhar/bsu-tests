import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto'
import { isIP } from 'node:net'
import type { IncomingMessage } from 'node:http'
import type { ClientSession, Db, ObjectId } from 'mongodb'

export type AccessRole = 'learner' | 'admin'
export type LoginOutcome = 'success' | 'failure' | 'rate_limited'

export interface AccessIdentity {
  _id: ObjectId
  identifier: string
  accessKeyHash: string
  tenantId: string
  testBankId: string
  role: AccessRole
  status: 'active' | 'revoked'
  createdAt: Date
}

interface SessionDocument {
  _id: string
  accessIdentityId: ObjectId
  expiresAt: Date
  createdAt: Date
}

interface LoginRateLimitDocument {
  _id: string
  attempts: number
  expiresAt: Date
}

const SESSION_COOKIE_NAME = 'portal_session'
const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1_000
const SESSION_MAX_AGE_SECONDS = SESSION_LIFETIME_MS / 1_000
const LOGIN_WINDOW_MS = 15 * 60 * 1_000
const MAX_FAILED_LOGINS_PER_IP = 10
const AUDIT_RETENTION_SECONDS = 90 * 24 * 60 * 60
const DUMMY_ACCESS_KEY_HASH = createHash('sha256').update('invalid-access-key').digest()

let authIndexesPromise: Promise<void> | undefined

export async function ensureAuthIndexes(db: Db): Promise<void> {
  if (!authIndexesPromise) {
    authIndexesPromise = Promise.all([
      db.collection('accessIdentities').createIndex({ identifier: 1 }, { unique: true }),
      db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('loginRateLimits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('auditEvents').createIndex(
        { occurredAt: 1 },
        { expireAfterSeconds: AUDIT_RETENTION_SECONDS }
      ),
      db.collection('auditEvents').createIndex({ tenantId: 1, occurredAt: -1 }),
    ])
      .then(() => undefined)
      .catch((error: unknown) => {
        authIndexesPromise = undefined
        throw error
      })
  }

  await authIndexesPromise
}

export function normalizeIdentifier(identifier: string): string {
  return identifier.trim().toLowerCase()
}

export function isValidIdentifier(identifier: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{2,63}$/.test(identifier)
}

export function hashAccessKey(accessKey: string): string {
  return createHash('sha256').update(accessKey, 'utf8').digest('hex')
}

export function verifyAccessKey(
  storedHash: string | undefined,
  accessKey: string
): boolean {
  const isValidHash = typeof storedHash === 'string' && /^[a-f0-9]{64}$/i.test(storedHash)
  const expectedHash = isValidHash
    ? Buffer.from(storedHash, 'hex')
    : DUMMY_ACCESS_KEY_HASH
  const suppliedHash = Buffer.from(hashAccessKey(accessKey), 'hex')
  const matches = timingSafeEqual(expectedHash, suppliedHash)

  return Boolean(isValidHash && matches)
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function getClientIp(request: IncomingMessage): string | null {
  const trustedForwardedFor =
    request.headers['x-vercel-forwarded-for'] ?? request.headers['x-forwarded-for']
  const value = Array.isArray(trustedForwardedFor)
    ? trustedForwardedFor[0]
    : trustedForwardedFor
  const address = value?.split(',')[0]?.trim()

  return address && isIP(address) ? address : null
}

export async function getLoginRateLimitExpiry(
  db: Db,
  rateLimitKey: string,
  now: Date
): Promise<Date | null> {
  const activeLimit = await db.collection<LoginRateLimitDocument>('loginRateLimits').findOne({
    _id: rateLimitKey,
    attempts: { $gte: MAX_FAILED_LOGINS_PER_IP },
    expiresAt: { $gt: now },
  })

  return activeLimit?.expiresAt ?? null
}

export async function recordFailedLogin(
  db: Db,
  rateLimitKey: string,
  now: Date
): Promise<void> {
  await db.collection<LoginRateLimitDocument>('loginRateLimits').updateOne(
    { _id: rateLimitKey },
    [
      {
        $set: {
          attempts: {
            $cond: [
              { $gt: ['$expiresAt', now] },
              { $add: [{ $ifNull: ['$attempts', 0] }, 1] },
              1,
            ],
          },
          expiresAt: {
            $cond: [
              { $gt: ['$expiresAt', now] },
              '$expiresAt',
              new Date(now.getTime() + LOGIN_WINDOW_MS),
            ],
          },
        },
      },
    ],
    { upsert: true }
  )
}

export async function clearLoginRateLimit(db: Db, rateLimitKey: string): Promise<void> {
  await db.collection<LoginRateLimitDocument>('loginRateLimits').deleteOne({
    _id: rateLimitKey,
  })
}

export async function recordAuthEvent(
  db: Db,
  request: IncomingMessage,
  event: 'login' | 'logout',
  outcome: LoginOutcome,
  identity?: AccessIdentity | null
): Promise<void> {
  await recordAuditEvent(db, request, `auth.${event}`, outcome, identity)
}

export async function recordAuditEvent(
  db: Db,
  request: IncomingMessage,
  eventType: string,
  outcome: string,
  identity?: AccessIdentity | null,
  session?: ClientSession
): Promise<void> {
  const requestIdHeader = request.headers['x-vercel-id']
  const requestId = Array.isArray(requestIdHeader)
    ? requestIdHeader[0]
    : requestIdHeader

  await db.collection('auditEvents').insertOne(
    {
      eventType,
      occurredAt: new Date(),
      tenantId: identity?.tenantId ?? null,
      accessIdentityId: identity?._id.toHexString() ?? null,
      outcome,
      requestId: requestId || randomUUID(),
      ipAddress: getClientIp(request),
    },
    { session }
  )
}

export async function createSession(
  db: Db,
  identity: AccessIdentity
): Promise<{ token: string; sessionId: string }> {
  const token = randomBytes(32).toString('base64url')
  const sessionId = hashSessionToken(token)
  const now = new Date()

  await db.collection<SessionDocument>('sessions').insertOne({
    _id: sessionId,
    accessIdentityId: identity._id,
    createdAt: now,
    expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS),
  })

  return { token, sessionId }
}

export function getSessionToken(request: IncomingMessage): string | null {
  const cookieHeader = request.headers.cookie
  if (!cookieHeader) return null

  for (const cookie of cookieHeader.split(';')) {
    const separatorIndex = cookie.indexOf('=')
    if (separatorIndex === -1) continue

    const name = cookie.slice(0, separatorIndex).trim()
    if (name === SESSION_COOKIE_NAME) {
      return cookie.slice(separatorIndex + 1).trim() || null
    }
  }

  return null
}

export async function getAuthenticatedIdentity(
  db: Db,
  request: IncomingMessage
): Promise<AccessIdentity | null> {
  const token = getSessionToken(request)
  if (!token) return null

  const sessionId = hashSessionToken(token)
  const session = await db.collection<SessionDocument>('sessions').findOne({
    _id: sessionId,
    expiresAt: { $gt: new Date() },
  })

  if (!session) {
    await db.collection<SessionDocument>('sessions').deleteOne({ _id: sessionId })
    return null
  }

  const identity = await db.collection<AccessIdentity>('accessIdentities').findOne({
    _id: session.accessIdentityId,
    status: 'active',
  })

  if (!identity) {
    await db.collection<SessionDocument>('sessions').deleteOne({ _id: sessionId })
    return null
  }

  return identity
}

export async function deleteSession(db: Db, sessionId: string): Promise<void> {
  await db.collection<SessionDocument>('sessions').deleteOne({ _id: sessionId })
}

export function serializeSessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`
}

export function clearSessionCookie(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
}
