import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Db } from 'mongodb'
import {
  clearSessionCookie,
  getAuthenticatedIdentity,
  getSessionToken,
  type TenantMembership,
} from './auth.js'
import { sendJson } from './http.js'

export type AdminActor = Awaited<ReturnType<typeof getAuthenticatedIdentity>>

export function isSuperadmin(
  identity: NonNullable<AdminActor>
): boolean {
  return identity.systemRole === 'superadmin'
}

export function getAdminTenantIds(identity: NonNullable<AdminActor>): string[] {
  return identity.memberships
    .filter((membership: TenantMembership) => membership.role === 'admin')
    .map((membership) => membership.tenantId)
}

export async function getAdminActor(
  database: Db,
  request: IncomingMessage,
  response: ServerResponse
): Promise<NonNullable<AdminActor> | null> {
  const identity = await getAuthenticatedIdentity(database, request)
  if (!identity) {
    if (getSessionToken(request)) response.setHeader('Set-Cookie', clearSessionCookie())
    sendJson(response, 401, { status: 'unauthenticated' })
    return null
  }

  if (identity.systemRole !== 'superadmin' && !getAdminTenantIds(identity).length) {
    sendJson(response, 403, { status: 'forbidden' })
    return null
  }

  return identity
}
