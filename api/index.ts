import type { IncomingMessage, ServerResponse } from 'node:http'
import adminIdentities from '../api-handlers/admin/identities.js'
import adminTenants from '../api-handlers/admin/tenants.js'
import answer from '../api-handlers/answer.js'
import attemptAbandon from '../api-handlers/attempts/abandon.js'
import attemptHistory from '../api-handlers/attempts/history.js'
import attemptStart from '../api-handlers/attempts/start.js'
import attemptSubmit from '../api-handlers/attempts/submit.js'
import authLogin from '../api-handlers/auth/login.js'
import authLogout from '../api-handlers/auth/logout.js'
import authSession from '../api-handlers/auth/session.js'
import authTenant from '../api-handlers/auth/tenant.js'
import catalog from '../api-handlers/catalog.js'
import editorExport from '../api-handlers/editor/export.js'
import editorImport from '../api-handlers/editor/import.js'
import editorPublish from '../api-handlers/editor/publish.js'
import editorTest from '../api-handlers/editor/test.js'
import editorTests from '../api-handlers/editor/tests.js'
import health from '../api-handlers/health.js'
import learningStart from '../api-handlers/learning/start.js'
import gamificationProfile from '../api-handlers/gamification/profile.js'
import adminCohorts from '../api-handlers/admin/cohorts.js'
import adminAssignments from '../api-handlers/admin/assignments.js'
import questionFeedback from '../api-handlers/question-feedback.js'
import authChangeKey from '../api-handlers/auth/change-key.js'
import { sendJson } from '../server/http.js'

type ApiHandler = (request: IncomingMessage, response: ServerResponse) => Promise<void>

const handlers = new Map<string, ApiHandler>([
  ['admin/identities', adminIdentities],
  ['admin/tenants', adminTenants],
  ['answer', answer],
  ['attempts/abandon', attemptAbandon],
  ['attempts/history', attemptHistory],
  ['attempts/start', attemptStart],
  ['attempts/submit', attemptSubmit],
  ['auth/login', authLogin],
  ['auth/logout', authLogout],
  ['auth/session', authSession],
  ['auth/tenant', authTenant],
  ['catalog', catalog],
  ['editor/export', editorExport],
  ['editor/import', editorImport],
  ['editor/publish', editorPublish],
  ['editor/test', editorTest],
  ['editor/tests', editorTests],
  ['health', health],
  ['learning/start', learningStart],
  ['gamification/profile', gamificationProfile],
  ['admin/cohorts', adminCohorts],
  ['admin/assignments', adminAssignments],
  ['question-feedback', questionFeedback],
  ['auth/change-key', authChangeKey],
])

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const route = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/g, '')
  const routeHandler = route ? handlers.get(route) : undefined

  if (!routeHandler) {
    sendJson(response, 404, { status: 'not_found' })
    return
  }

  await routeHandler(request, response)
}
