import type { IncomingMessage, ServerResponse } from 'node:http'
import { recordAuditEvent } from '../../server/auth.js'
import {
  getEditorIdentity,
  getEditorTestQuestions,
  type EditorDraftDocument,
} from '../../server/editor.js'
import {
  editorPackageToCsv,
  type EditorTestPackage,
} from '../../server/editor-format.js'
import { getDatabase } from '../../server/mongodb.js'
import type { TestDocument } from '../../server/legacy-tests.js'
import { sendJson } from '../../server/http.js'

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET')
    sendJson(response, 405, { status: 'method_not_allowed' })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getEditorIdentity(database, request, response)
    if (!identity) return

    const url = new URL(request.url ?? '/', 'http://localhost')
    const format = url.searchParams.get('format') ?? 'json'
    const testId = url.searchParams.get('testId')
    if (format !== 'json' && format !== 'csv') {
      sendJson(response, 400, { status: 'invalid_export_format' })
      return
    }

    const filter: Record<string, unknown> = {
      testBankId: identity.testBankId,
      tenantId: identity.tenantId,
    }
    if (testId) filter._id = testId
    const tests = await database
      .collection<TestDocument>('tests')
      .find(filter)
      .sort({ subject: 1, title: 1 })
      .toArray()
    if (testId && tests.length === 0) {
      sendJson(response, 404, { status: 'test_not_found' })
      return
    }

    const definitions = []
    for (const test of tests) {
      const { questions } = await getEditorTestQuestions(database, test)
      if (questions.length === 0) continue
      const draft = await database.collection<EditorDraftDocument>('testDrafts').findOne({
        _id: test._id,
        testBankId: identity.testBankId,
        tenantId: identity.tenantId,
      })
      definitions.push({
        testId: test._id,
        subject: draft?.subject ?? test.subject,
        title: draft?.title ?? test.title,
        questions,
      })
    }

    if (definitions.length === 0) {
      sendJson(response, 409, { status: 'nothing_to_export' })
      return
    }

    const testPackage: EditorTestPackage = {
      format: 'quiz-portal-tests',
      schemaVersion: 1,
      testBankId: identity.testBankId,
      tests: definitions,
    }
    const content = format === 'json'
      ? JSON.stringify(testPackage, null, 2)
      : editorPackageToCsv(testPackage)
    const filename = testId
      ? `test-${testId}.${format}`
      : `test-bank-${identity.testBankId}.${format}`

    await recordAuditEvent(
      database,
      request,
      'editor.tests_exported',
      'success',
      identity,
      undefined,
      { format, testCount: definitions.length }
    )
    sendJson(response, 200, { status: 'ok', format, filename, content })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Editor export failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
