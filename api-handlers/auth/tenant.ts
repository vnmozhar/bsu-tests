import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  getAuthenticatedIdentity,
  getAvailableTenants,
  getSessionToken,
  recordAuditEvent,
  setSessionActiveTenant,
} from '../../server/auth.js'
import { getDatabase, getMongoClient } from '../../server/mongodb.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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

  if (!isRecord(body) || typeof body.tenantId !== 'string') {
    sendJson(response, 400, { status: 'invalid_request' })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getAuthenticatedIdentity(database, request)
    if (!identity) {
      sendJson(response, 401, { status: 'unauthenticated' })
      return
    }

    const tenants = await getAvailableTenants(database, identity)
    const tenant = tenants.find((item) => item._id === body.tenantId)
    if (!tenant) {
      sendJson(response, 403, { status: 'tenant_access_denied' })
      return
    }

    const sessionToken = getSessionToken(request)
    if (!sessionToken) {
      sendJson(response, 401, { status: 'unauthenticated' })
      return
    }

    const client = await getMongoClient()
    const session = client.startSession()
    let sessionExists = false
    try {
      await session.withTransaction(async () => {
        sessionExists = await setSessionActiveTenant(database, request, tenant._id, session)
        if (sessionExists) {
          await recordAuditEvent(
            database,
            request,
            'tenant.selected',
            'success',
            { ...identity, activeTenantId: tenant._id },
            session,
            { selectedTenantId: tenant._id }
          )
        }
      })
    } finally {
      await session.endSession()
    }

    if (!sessionExists) {
      sendJson(response, 401, { status: 'unauthenticated' })
      return
    }

    sendJson(response, 200, {
      status: 'ok',
      activeTenantId: tenant._id,
      tenantName: tenant.name,
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Tenant selection failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
