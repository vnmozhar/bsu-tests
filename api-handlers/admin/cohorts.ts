import type { IncomingMessage, ServerResponse } from 'node:http'
import { getAdminActor, getAdminTenantIds, isSuperadmin } from '../../server/admin.js'
import { getDatabase } from '../../server/mongodb.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export default async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
  try {
    const database = await getDatabase()
    const actor = await getAdminActor(database, request, response)
    if (!actor) return
    const superadmin = isSuperadmin(actor)
    const tenantIds = superadmin ? null : getAdminTenantIds(actor)

    if (request.method === 'GET') {
      const filter = tenantIds ? { tenantId: { $in: tenantIds } } : {}
      const cohorts = await database.collection('cohorts').find(filter).sort({ name: 1 }).toArray()
      sendJson(response, 200, { status: 'ok', cohorts })
      return
    }
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'GET, POST')
      sendJson(response, 405, { status: 'method_not_allowed' })
      return
    }

    let body: unknown
    try { body = await readJsonBody(request) } catch (error) {
      if (error instanceof HttpInputError) { sendJson(response, error.statusCode, { status: 'invalid_request' }); return }
      throw error
    }
    if (!isRecord(body) || typeof body.id !== 'string' || typeof body.name !== 'string' ||
        typeof body.tenantId !== 'string' || !Array.isArray(body.identityIdentifiers) ||
        body.identityIdentifiers.some((value) => typeof value !== 'string')) {
      sendJson(response, 400, { status: 'invalid_request' })
      return
    }
    if (tenantIds && !tenantIds.includes(body.tenantId)) {
      sendJson(response, 403, { status: 'tenant_not_allowed' })
      return
    }
    const tenant = await database.collection<{ _id: string; testBankId?: string }>('tenants').findOne({ _id: body.tenantId })
    if (!tenant?.testBankId) {
      sendJson(response, 400, { status: 'tenant_not_configured' })
      return
    }
    const identifiers = [...new Set(body.identityIdentifiers as string[])]
    const identities = await database.collection('accessIdentities').find(
      { identifier: { $in: identifiers } },
      { projection: { identifier: 1 } }
    ).toArray()
    if (identities.length !== identifiers.length) {
      sendJson(response, 400, { status: 'identity_not_found' })
      return
    }
    await database.collection<{ _id: string; tenantId: string; testBankId: string; name: string; identityIdentifiers: string[]; createdAt: Date }>('cohorts').insertOne({
      _id: body.id,
      tenantId: body.tenantId,
      testBankId: tenant.testBankId,
      name: body.name,
      identityIdentifiers: identifiers,
      createdAt: new Date(),
    })
    sendJson(response, 201, { status: 'ok' })
  } catch (error) {
    console.error('Cohort request failed.')
    sendJson(response, 503, { status: 'unavailable' })
  }
}
