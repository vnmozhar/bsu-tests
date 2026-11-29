import type { IncomingMessage, ServerResponse } from 'node:http'
import { getAdminActor, getAdminTenantIds, isSuperadmin } from '../../server/admin.js'
import {
  getDatabase,
  getMongoClient,
} from '../../server/mongodb.js'
import {
  isValidIdentifier,
  normalizeIdentifier,
  recordAuditEvent,
  type TenantDocument,
} from '../../server/auth.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'

interface TestBankDocument {
  _id: string
  name: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000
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
      const tenantIds = getAdminTenantIds(actor)
      const [tenants, testBanks] = await Promise.all([
        database
          .collection<TenantDocument>('tenants')
          .find(superadmin ? {} : { _id: { $in: tenantIds } })
          .sort({ name: 1 })
          .toArray(),
        superadmin
          ? database
              .collection<TestBankDocument>('testBanks')
              .find({})
              .sort({ name: 1 })
              .toArray()
          : Promise.resolve([]),
      ])

      sendJson(response, 200, {
        status: 'ok',
        tenants: tenants.map(({ _id, name, testBankId }) => ({
          id: _id,
          name,
          testBankId: testBankId ?? null,
        })),
        testBanks: testBanks.map(({ _id, name }) => ({ id: _id, name })),
      })
      return
    }

    if (request.method !== 'POST') {
      response.setHeader('Allow', 'GET, POST')
      sendJson(response, 405, { status: 'method_not_allowed' })
      return
    }

    if (!isSuperadmin(actor)) {
      sendJson(response, 403, { status: 'forbidden' })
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
      typeof body.id !== 'string' ||
      typeof body.name !== 'string' ||
      typeof body.testBankId !== 'string'
    ) {
      sendJson(response, 400, { status: 'invalid_request' })
      return
    }

    const id = normalizeIdentifier(body.id)
    const name = body.name.trim()
    const testBankId = normalizeIdentifier(body.testBankId)
    if (!isValidIdentifier(id) || !isValidIdentifier(testBankId) || !name || name.length > 120) {
      sendJson(response, 400, { status: 'invalid_tenant' })
      return
    }

    const testBankExists = await database
      .collection<TestBankDocument>('testBanks')
      .findOne({ _id: testBankId })
    if (!testBankExists) {
      sendJson(response, 400, { status: 'test_bank_not_found' })
      return
    }

    const tenant: TenantDocument = {
      _id: id,
      name,
      testBankId,
      createdAt: new Date(),
    }
    const client = await getMongoClient()
    const session = client.startSession()
    try {
      await session.withTransaction(async () => {
        await database.collection<TenantDocument>('tenants').insertOne(tenant, { session })
        await recordAuditEvent(
          database,
          request,
          'admin.tenant_created',
          'success',
          actor,
          session,
          { targetTenantId: id, testBankId }
        )
      })
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        sendJson(response, 409, { status: 'tenant_exists' })
        return
      }
      throw error
    } finally {
      await session.endSession()
    }

    sendJson(response, 201, { status: 'ok', tenant: { id, name, testBankId } })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Admin tenants request failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
