import type { IncomingMessage, ServerResponse } from 'node:http'
import { ObjectId } from 'mongodb'
import {
  getAdminActor,
  getAdminTenantIds,
  isSuperadmin,
} from '../../server/admin.js'
import {
  ensureAuthIndexes,
  hashAccessKey,
  isValidIdentifier,
  normalizeAccessIdentity,
  normalizeIdentifier,
  recordAuditEvent,
  type AccessIdentity,
  type TenantDocument,
  type TenantMembership,
  type TenantRole,
} from '../../server/auth.js'
import { getDatabase, getMongoClient } from '../../server/mongodb.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'

interface IdentityRequest {
  identifier: string
  accessKey: string
  issuedFor?: string
  memberships: TenantMembership[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000
}

function parseIdentityRequest(body: unknown): IdentityRequest | null {
  if (
    !isRecord(body) ||
    typeof body.identifier !== 'string' ||
    typeof body.accessKey !== 'string' ||
    !Array.isArray(body.memberships)
  ) {
    return null
  }

  const memberships: TenantMembership[] = []
  for (const membership of body.memberships) {
    if (
      !isRecord(membership) ||
      typeof membership.tenantId !== 'string' ||
      !['learner', 'editor', 'admin'].includes(String(membership.role))
    ) {
      return null
    }
    memberships.push({
      tenantId: membership.tenantId,
      role: membership.role as TenantRole,
    })
  }

  if (
    body.issuedFor !== undefined &&
    typeof body.issuedFor !== 'string'
  ) {
    return null
  }

  return {
    identifier: body.identifier,
    accessKey: body.accessKey,
    memberships,
    ...(typeof body.issuedFor === 'string' ? { issuedFor: body.issuedFor } : {}),
  }
}

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  try {
    const database = await getDatabase()
    const actor = await getAdminActor(database, request, response)
    if (!actor) return

    if (request.method === 'GET') {
      const superadmin = isSuperadmin(actor)
      const adminTenantIds = getAdminTenantIds(actor)
      const documents = await database
        .collection<AccessIdentity>('accessIdentities')
        .find(
          superadmin
            ? {}
            : {
                $or: [
                  { 'memberships.tenantId': { $in: adminTenantIds } },
                  { tenantId: { $in: adminTenantIds } },
                ],
              }
        )
        .project<AccessIdentity>({
          _id: 1,
          identifier: 1,
          memberships: 1,
          systemRole: 1,
          issuedFor: 1,
          tenantId: 1,
          role: 1,
          status: 1,
          createdAt: 1,
        })
        .sort({ identifier: 1 })
        .toArray()

      sendJson(response, 200, {
        status: 'ok',
        identities: documents.map((document) => {
          const identity = normalizeAccessIdentity(document)
          const memberships = superadmin
            ? identity.memberships
            : identity.memberships.filter((membership) =>
                adminTenantIds.includes(membership.tenantId)
              )
          return {
            identifier: identity.identifier,
            systemRole: superadmin ? identity.systemRole ?? null : null,
            issuedFor: identity.issuedFor ?? '',
            memberships,
            status: identity.status,
            createdAt: identity.createdAt,
          }
        }),
      })
      return
    }

    if (request.method === 'PATCH') {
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
      if (!isRecord(body) ||
          typeof body.identifier !== 'string' ||
          typeof body.accessKey !== 'string' ||
          body.accessKey.length < 8 ||
          body.accessKey.length > 256) {
        sendJson(response, 400, { status: 'invalid_request' })
        return
      }

      const identifier = normalizeIdentifier(body.identifier)
      const target = await database.collection<AccessIdentity>('accessIdentities').findOne({ identifier })
      if (!target) {
        sendJson(response, 404, { status: 'identity_not_found' })
        return
      }
      const superadmin = isSuperadmin(actor)
      const adminTenantIds = getAdminTenantIds(actor)
      const targetIdentity = normalizeAccessIdentity(target)
      const canManageTarget =
        superadmin ||
        (target.systemRole !== 'superadmin' &&
          targetIdentity.memberships.some((membership) => adminTenantIds.includes(membership.tenantId)))
      if (!canManageTarget) {
        sendJson(response, 403, { status: 'identity_not_allowed' })
        return
      }

      await database.collection<AccessIdentity>('accessIdentities').updateOne(
        { _id: target._id, accessKeyHash: target.accessKeyHash },
        { $set: { accessKeyHash: await hashAccessKey(body.accessKey) } }
      )
      await database.collection('sessions').deleteMany({ accessIdentityId: target._id })
      await recordAuditEvent(database, request, 'admin.access_key_reset', 'success', actor, undefined, {
        targetIdentifier: identifier,
      })
      sendJson(response, 200, { status: 'ok' })
      return
    }

    if (request.method !== 'POST') {
      response.setHeader('Allow', 'GET, POST, PATCH')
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

    const input = parseIdentityRequest(body)
    if (!input) {
      sendJson(response, 400, { status: 'invalid_request' })
      return
    }

    const identifier = normalizeIdentifier(input.identifier)
    const issuedFor = input.issuedFor?.trim() ?? ''
    if (!isValidIdentifier(identifier)) {
      sendJson(response, 400, { status: 'invalid_identifier' })
      return
    }
    if (input.accessKey.length < 8 || input.accessKey.length > 256) {
      sendJson(response, 400, { status: 'invalid_access_key' })
      return
    }
    if (issuedFor.length > 120) {
      sendJson(response, 400, { status: 'invalid_recipient' })
      return
    }
    if (input.memberships.length === 0 || input.memberships.length > 20) {
      sendJson(response, 400, { status: 'invalid_memberships' })
      return
    }

    const tenantIds = input.memberships.map((membership) => membership.tenantId)
    if (new Set(tenantIds).size !== tenantIds.length) {
      sendJson(response, 400, { status: 'duplicate_membership' })
      return
    }

    const superadmin = isSuperadmin(actor)
    const manageableTenantIds = getAdminTenantIds(actor)
    if (
      input.memberships.some(
        ({ tenantId, role }) =>
          !isValidIdentifier(tenantId) ||
          (!superadmin &&
            (!manageableTenantIds.includes(tenantId) ||
              !['learner', 'editor'].includes(role)))
      )
    ) {
      sendJson(response, 403, { status: 'membership_not_allowed' })
      return
    }

    const tenants = await database
      .collection<TenantDocument>('tenants')
      .find({ _id: { $in: tenantIds } })
      .toArray()
    if (tenants.length !== tenantIds.length || tenants.some((tenant) => !tenant.testBankId)) {
      sendJson(response, 400, { status: 'tenant_not_configured' })
      return
    }

    const createdAt = new Date()
    const identity: AccessIdentity = {
      _id: new ObjectId(),
      identifier,
      accessKeyHash: await hashAccessKey(input.accessKey),
      memberships: input.memberships,
      status: 'active',
      createdAt,
      ...(issuedFor ? { issuedFor } : {}),
    }
    await ensureAuthIndexes(database)

    const client = await getMongoClient()
    const session = client.startSession()
    try {
      await session.withTransaction(async () => {
        const result = await database
          .collection<AccessIdentity>('accessIdentities')
          .insertOne(identity, { session })
        await recordAuditEvent(
          database,
          request,
          'admin.identity_created',
          'success',
          actor,
          session,
          {
            targetIdentityId: result.insertedId.toHexString(),
            targetIdentifier: identifier,
            issuedFor: issuedFor || null,
            memberships: input.memberships,
          }
        )
      })
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        sendJson(response, 409, { status: 'identifier_exists' })
        return
      }
      throw error
    } finally {
      await session.endSession()
    }

    sendJson(response, 201, {
      status: 'ok',
      identity: {
        identifier,
        issuedFor,
        memberships: input.memberships,
        status: 'active',
        createdAt,
      },
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Admin identities request failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
