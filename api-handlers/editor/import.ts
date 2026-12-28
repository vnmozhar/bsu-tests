import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { recordAuditEvent } from '../../server/auth.js'
import {
  getEditorIdentity,
  saveEditorDraft,
} from '../../server/editor.js'
import {
  parseEditorCsv,
  validateEditorTestPackage,
  type EditorTestDefinition,
  type EditorTestPackage,
} from '../../server/editor-format.js'
import { getDatabase, getMongoClient } from '../../server/mongodb.js'
import type { TestDocument } from '../../server/legacy-tests.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'

interface ImportTestPlan {
  definition: EditorTestDefinition
  existing: TestDocument | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parsePackage(format: unknown, content: unknown): EditorTestPackage {
  if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > 2_000_000) {
    throw new Error('Import file must be text no larger than 2 MB.')
  }
  if (format === 'json') {
    let parsed: unknown
    try {
      parsed = JSON.parse(content)
    } catch {
      throw new Error('Import file is not valid JSON.')
    }
    return validateEditorTestPackage(parsed)
  }
  if (format === 'csv') return parseEditorCsv(content)
  throw new Error('Choose a JSON or CSV import file.')
}

export async function buildImportPlan(
  database: Awaited<ReturnType<typeof getDatabase>>,
  identity: NonNullable<Awaited<ReturnType<typeof getEditorIdentity>>>,
  testPackage: EditorTestPackage
): Promise<ImportTestPlan[]> {
  const canMatchIds = testPackage.testBankId === identity.testBankId
  const ids = canMatchIds
    ? testPackage.tests.flatMap((test) => (test.testId ? [test.testId] : []))
    : []
  const existingTests = ids.length
    ? await database.collection<TestDocument>('tests').find({
        _id: { $in: ids },
        testBankId: identity.testBankId,
        tenantId: identity.tenantId,
      }).toArray()
    : []
  const existingById = new Map(existingTests.map((test) => [test._id, test]))
  return testPackage.tests.map((definition) => ({
    definition,
    existing: canMatchIds && definition.testId
      ? existingById.get(definition.testId) ?? null
      : null,
  }))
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
    body = await readJsonBody(request, 2_100_000)
  } catch (error) {
    if (error instanceof HttpInputError) {
      sendJson(response, error.statusCode, { status: 'invalid_request' })
      return
    }
    throw error
  }
  if (
    !isRecord(body) ||
    !['preview', 'apply'].includes(String(body.action)) ||
    typeof body.format !== 'string' ||
    typeof body.content !== 'string'
  ) {
    sendJson(response, 400, { status: 'invalid_import_request' })
    return
  }

  let testPackage: EditorTestPackage
  try {
    testPackage = parsePackage(body.format, body.content)
  } catch (error) {
    sendJson(response, 400, {
      status: 'invalid_import',
      message: error instanceof Error ? error.message : 'Import validation failed.',
    })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getEditorIdentity(database, request, response)
    if (!identity) return
    const plan = await buildImportPlan(database, identity, testPackage)
    if (body.action === 'apply' && plan.some(({ existing }) => existing?.status === 'archived')) {
      sendJson(response, 409, { status: 'test_archived' })
      return
    }
    const preview = plan.map(({ definition, existing }) => ({
      testId: existing?._id ?? null,
      action: existing ? 'update_draft' : 'create_draft',
      subject: definition.subject,
      title: definition.title,
      questionCount: definition.questions.length,
    }))

    if (body.action === 'preview') {
      sendJson(response, 200, {
        status: 'ok',
        testBankId: identity.testBankId,
        tests: preview,
        totalQuestions: preview.reduce((sum, item) => sum + item.questionCount, 0),
      })
      return
    }

    const client = await getMongoClient()
    const session = client.startSession()
    const importedTests: Array<{ id: string; action: string }> = []
    try {
      await session.withTransaction(async () => {
        importedTests.length = 0
        for (const { definition, existing } of plan) {
          const testId = existing?._id ?? randomUUID()
          const test: TestDocument = existing ?? {
            _id: testId,
            testBankId: identity.testBankId,
            tenantId: identity.tenantId,
            author: identity.identifier,
            subjectId: '',
            subject: definition.subject,
            title: definition.title,
            sourceFile: 'portal-editor-import',
            sourceType: 'portal-editor',
            questionCount: definition.questions.length,
            status: 'draft',
            createdAt: new Date(),
            updatedAt: new Date(),
          }
          await saveEditorDraft(database, identity, test, definition, session)
          importedTests.push({
            id: testId,
            action: existing ? 'updated_draft' : 'created_draft',
          })
        }
        await recordAuditEvent(
          database,
          request,
          'editor.tests_imported',
          'success',
          identity,
          session,
          {
            format: body.format,
            testCount: plan.length,
            questionCount: testPackage.tests.reduce(
              (sum, test) => sum + test.questions.length,
              0
            ),
          }
        )
      })
    } finally {
      await session.endSession()
    }

    sendJson(response, 200, {
      status: 'ok',
      importedTests,
      message: 'Импортированные тесты сохранены как черновики. Опубликуйте каждый после проверки.',
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Editor import failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
