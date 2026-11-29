import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'
import { isIP } from 'node:net'
import type { IncomingMessage } from 'node:http'
import type { ClientSession, Db, ObjectId } from 'mongodb'

export type TenantRole = 'learner' | 'editor' | 'admin'
export type SystemRole = 'superadmin'
export type LoginOutcome = 'success' | 'failure' | 'rate_limited'

export interface TenantMembership {
  tenantId: string
  role: TenantRole
}

export interface TenantDocument {
  _id: string
  name: string
  testBankId?: string
  createdAt: Date
}

export interface AccessIdentity {
  _id: ObjectId
  identifier: string
  accessKeyHash: string
  memberships?: TenantMembership[]
  systemRole?: SystemRole
  issuedFor?: string
  activeTenantId?: string | null
  tenantId?: string
  testBankId?: string
  role?: TenantRole | 'admin' | 'superadmin'
  status: 'active' | 'revoked'
  createdAt: Date
}

export interface ActiveAccessIdentity extends AccessIdentity {
  memberships: TenantMembership[]
  activeTenantId: string
  tenantId: string
  testBankId: string
  role: TenantRole | 'superadmin'
}

interface SessionDocument {
  _id: string
  accessIdentityId: ObjectId
  activeTenantId?: string | null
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
const SCRYPT_COST = 16_384
const SCRYPT_BLOCK_SIZE = 8
const SCRYPT_PARALLELIZATION = 1
const ACCESS_KEY_HASH_BYTES = 64
const DUMMY_SCRYPT_SALT = Buffer.from('portal-dummy-salt')
const DUMMY_SCRYPT_HASH = scryptSync(
  'not-a-real-access-key',
  DUMMY_SCRYPT_SALT,
  ACCESS_KEY_HASH_BYTES,
  { N: SCRYPT_COST, r: SCRYPT_BLOCK_SIZE, p: SCRYPT_PARALLELIZATION }
)

let authIndexesPromise: Promise<void> | undefined

export async function ensureAuthIndexes(db: Db): Promise<void> {
  if (!authIndexesPromise) {
    authIndexesPromise = Promise.all([
      db.collection('accessIdentities').createIndex({ identifier: 1 }, { unique: true }),
      db.collection('accessIdentities').createIndex({ 'memberships.tenantId': 1 }),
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

export function normalizeAccessIdentity(identity: AccessIdentity): AccessIdentity & {
  memberships: TenantMembership[]
} {
  if (Array.isArray(identity.memberships)) {
    return { ...identity, memberships: identity.memberships }
  }

  if (identity.tenantId) {
    return {
      ...identity,
      memberships: [
        {
          tenantId: identity.tenantId,
          role: identity.role === 'admin' ? 'admin' : identity.role === 'editor' ? 'editor' : 'learner',
        },
      ],
    }
  }

  return { ...identity, memberships: [] }
}

function deriveAccessKeyHash(accessKey: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      accessKey,
      salt,
      ACCESS_KEY_HASH_BYTES,
      {
        N: SCRYPT_COST,
        r: SCRYPT_BLOCK_SIZE,
        p: SCRYPT_PARALLELIZATION,
        maxmem: 64 * 1024 * 1024,
      },
      (error, derivedKey) => {
        if (error) reject(error)
        else resolve(derivedKey)
      }
    )
  })
}

export async function hashAccessKey(accessKey: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await deriveAccessKeyHash(accessKey, salt)
  return `scrypt$${SCRYPT_COST}$${SCRYPT_BLOCK_SIZE}$${SCRYPT_PARALLELIZATION}$${salt.toString('base64url')}$${hash.toString('base64url')}`
}

export function isLegacyAccessKeyHash(storedHash: string | undefined): boolean {
  return typeof storedHash === 'string' && /^[a-f0-9]{64}$/i.test(storedHash)
}

export async function verifyAccessKey(
  storedHash: string | undefined,
  accessKey: string
): Promise<boolean> {
  if (typeof storedHash === 'string' && isLegacyAccessKeyHash(storedHash)) {
    const expectedHash = Buffer.from(storedHash, 'hex')
    const suppliedHash = Buffer.from(createHash('sha256').update(accessKey, 'utf8').digest('hex'), 'hex')
    const matches = timingSafeEqual(expectedHash, suppliedHash)
    await deriveAccessKeyHash(accessKey, DUMMY_SCRYPT_SALT)
    return matches
  }

  const parts = storedHash?.split('$')
  const validScryptHash =
    parts?.length === 6 &&
    parts[0] === 'scrypt' &&
    parts[1] === String(SCRYPT_COST) &&
    parts[2] === String(SCRYPT_BLOCK_SIZE) &&
    parts[3] === String(SCRYPT_PARALLELIZATION) &&
    /^[A-Za-z0-9_-]{20,24}$/.test(parts[4] ?? '') &&
    /^[A-Za-z0-9_-]{80,90}$/.test(parts[5] ?? '')

  const salt = validScryptHash
    ? Buffer.from(parts[4] ?? '', 'base64url')
    : DUMMY_SCRYPT_SALT
  const expectedHash = validScryptHash
    ? Buffer.from(parts[5] ?? '', 'base64url')
    : DUMMY_SCRYPT_HASH
  const suppliedHash = await deriveAccessKeyHash(accessKey, salt)
  const matches =
    expectedHash.length === suppliedHash.length &&
    timingSafeEqual(expectedHash, suppliedHash)

  return Boolean(validScryptHash && matches)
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
  session?: ClientSession,
  details?: Record<string, unknown>
): Promise<void> {
  const requestIdHeader = request.headers['x-vercel-id']
  const requestId = Array.isArray(requestIdHeader)
    ? requestIdHeader[0]
    : requestIdHeader

  await db.collection('auditEvents').insertOne(
    {
      eventType,
      occurredAt: new Date(),
      tenantId:
        identity?.activeTenantId ??
        identity?.tenantId ??
        (identity?.memberships?.length === 1 ? identity.memberships[0].tenantId : null),
      accessIdentityId: identity?._id.toHexString() ?? null,
      outcome,
      requestId: requestId || randomUUID(),
      ipAddress: getClientIp(request),
      ...(details ? { details } : {}),
    },
    { session }
  )
}

export async function createSession(
  db: Db,
  identity: AccessIdentity,
  activeTenantId: string | null
): Promise<{ token: string; sessionId: string }> {
  const token = randomBytes(32).toString('base64url')
  const sessionId = hashSessionToken(token)
  const now = new Date()

  await db.collection<SessionDocument>('sessions').insertOne({
    _id: sessionId,
    accessIdentityId: identity._id,
    activeTenantId,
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
): Promise<(AccessIdentity & { memberships: TenantMembership[] }) | null> {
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

  const storedIdentity = await db.collection<AccessIdentity>('accessIdentities').findOne({
    _id: session.accessIdentityId,
    status: 'active',
  })

  if (!storedIdentity) {
    await db.collection<SessionDocument>('sessions').deleteOne({ _id: sessionId })
    return null
  }

  const identity = normalizeAccessIdentity(storedIdentity)
  const activeTenantId =
    session.activeTenantId ??
    (identity.memberships.length === 1 ? identity.memberships[0].tenantId : null)
  return { ...identity, activeTenantId }
}

export async function getAvailableTenants(
  db: Db,
  identity: AccessIdentity & { memberships: TenantMembership[] }
): Promise<TenantDocument[]> {
  const tenantIds =
    identity.systemRole === 'superadmin'
      ? null
      : [...new Set(identity.memberships.map((membership) => membership.tenantId))]
  if (tenantIds && tenantIds.length === 0) return []

  const tenants = await db
    .collection<TenantDocument>('tenants')
    .find(tenantIds ? { _id: { $in: tenantIds } } : {})
    .sort({ name: 1 })
    .toArray()

  return tenants
    .map((tenant) => {
      if (tenant.testBankId || identity.tenantId !== tenant._id || !identity.testBankId) {
        return tenant
      }
      return { ...tenant, testBankId: identity.testBankId }
    })
    .filter((tenant) => Boolean(tenant.testBankId))
}

export async function resolveActiveIdentity(
  db: Db,
  identity: AccessIdentity & { memberships: TenantMembership[] }
): Promise<ActiveAccessIdentity | null> {
  const tenantId = identity.activeTenantId
  if (!tenantId) return null

  const membership = identity.memberships.find((item) => item.tenantId === tenantId)
  if (!membership && identity.systemRole !== 'superadmin') return null

  const tenant = await db.collection<TenantDocument>('tenants').findOne({ _id: tenantId })
  const testBankId =
    tenant?.testBankId ??
    (identity.tenantId === tenantId ? identity.testBankId : undefined)
  if (!testBankId) return null

  return {
    ...identity,
    activeTenantId: tenantId,
    tenantId,
    testBankId,
    role: membership?.role ?? 'superadmin',
  }
}

export async function setSessionActiveTenant(
  db: Db,
  request: IncomingMessage,
  tenantId: string,
  session?: ClientSession
): Promise<boolean> {
  const token = getSessionToken(request)
  if (!token) return false

  const result = await db.collection<SessionDocument>('sessions').updateOne(
    { _id: hashSessionToken(token), expiresAt: { $gt: new Date() } },
    { $set: { activeTenantId: tenantId } },
    { session }
  )
  return result.matchedCount === 1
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
