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
      const tenantFilter = tenantIds ? { tenantId: { $in: tenantIds } } : {}
      const tests = await database.collection('tests').find(tenantFilter).project({ _id: 1, tenantId: 1, title: 1, subject: 1 }).sort({ subject: 1, title: 1 }).toArray()
      sendJson(response, 200, {
        status: 'ok',
        assignments: await database.collection('testAssignments').find(filter).sort({ createdAt: -1 }).toArray(),
        tests,
      })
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
    if (!isRecord(body) || typeof body.id !== 'string' || typeof body.tenantId !== 'string' ||
        typeof body.testId !== 'string' || typeof body.cohortId !== 'string') {
      sendJson(response, 400, { status: 'invalid_request' })
      return
    }
    if (tenantIds && !tenantIds.includes(body.tenantId)) {
      sendJson(response, 403, { status: 'tenant_not_allowed' })
      return
    }
    const tenant = await database.collection<{ _id: string; testBankId?: string }>('tenants').findOne({ _id: body.tenantId })
    const cohort = await database.collection<{ _id: string; tenantId: string }>('cohorts').findOne({ _id: body.cohortId, tenantId: body.tenantId })
    const test = await database.collection<{ _id: string; tenantId: string; testBankId: string }>('tests').findOne({ _id: body.testId, tenantId: body.tenantId, testBankId: tenant?.testBankId })
    if (!tenant?.testBankId || !cohort || !test) {
      sendJson(response, 400, { status: 'assignment_target_not_found' })
      return
    }
    await database.collection<{ _id: string; tenantId: string; testBankId: string; cohortId: string; testId: string; status: string; createdAt: Date }>('testAssignments').insertOne({
      _id: body.id,
      tenantId: body.tenantId,
      testBankId: tenant.testBankId,
      cohortId: body.cohortId,
      testId: body.testId,
      status: 'active',
      createdAt: new Date(),
    })
    sendJson(response, 201, { status: 'ok' })
  } catch (error) {
    console.error('Assignment request failed.')
    sendJson(response, 503, { status: 'unavailable' })
  }
}
