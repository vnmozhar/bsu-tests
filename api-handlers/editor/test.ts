import type { IncomingMessage, ServerResponse } from 'node:http'
import { recordAuditEvent } from '../../server/auth.js'
import {
  getEditorIdentity,
  getEditorTestQuestions,
  saveEditorDraft,
  type EditorDraftDocument,
} from '../../server/editor.js'
import { validateEditorTestPackage } from '../../server/editor-format.js'
import { getDatabase, getMongoClient } from '../../server/mongodb.js'
import type { TestDocument, TestVersionDocument } from '../../server/legacy-tests.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getTestId(request: IncomingMessage): string | null {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const value = url.searchParams.get('testId')
  return value && value.length <= 100 ? value : null
}

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  try {
    const database = await getDatabase()
    const identity = await getEditorIdentity(database, request, response)
    if (!identity) return

    if (request.method === 'GET') {
      const url = new URL(request.url ?? '/', 'http://localhost')
      const testId = getTestId(request)
      if (!testId) {
        sendJson(response, 400, { status: 'invalid_test_id' })
        return
      }
      const test = await database.collection<TestDocument>('tests').findOne({
        _id: testId,
        testBankId: identity.testBankId,
        tenantId: identity.tenantId,
      })
      if (!test) {
        sendJson(response, 404, { status: 'test_not_found' })
        return
      }

      if (url.searchParams.get('history') === '1') {
        const versions = await database.collection<TestVersionDocument>('testVersions').find({
          testId: test._id,
          testBankId: identity.testBankId,
          tenantId: identity.tenantId,
        }, {
          projection: { _id: 1, version: 1, author: 1, publishedAt: 1 },
        }).sort({ version: -1 }).toArray()
        sendJson(response, 200, {
          status: 'ok',
          versions: versions.map((version) => ({
            id: version._id,
            version: version.version,
            author: version.author,
            publishedAt: version.publishedAt,
          })),
        })
        return
      }

      const requestedVersionId = url.searchParams.get('versionId')
      if (requestedVersionId && requestedVersionId.length > 100) {
        sendJson(response, 400, { status: 'invalid_version_id' })
        return
      }
      if (requestedVersionId) {
        const version = await database.collection<TestVersionDocument>('testVersions').findOne({
          _id: requestedVersionId,
          testId: test._id,
          testBankId: identity.testBankId,
          tenantId: identity.tenantId,
        })
        if (!version) {
          sendJson(response, 404, { status: 'test_version_not_found' })
          return
        }
        sendJson(response, 200, {
          status: 'ok',
          version: {
            id: version._id,
            version: version.version,
            author: version.author,
            publishedAt: version.publishedAt,
            questions: version.questions,
          },
        })
        return
      }

      const { questions, hasDraft } = await getEditorTestQuestions(database, test)
      const draft = hasDraft
        ? await database.collection<EditorDraftDocument>('testDrafts').findOne({
            _id: test._id,
            testBankId: identity.testBankId,
            tenantId: identity.tenantId,
          })
        : null
      sendJson(response, 200, {
        status: 'ok',
        test: {
          id: test._id,
          tenantId: test.tenantId,
          author: test.author,
          subject: draft?.subject ?? test.subject,
          title: draft?.title ?? test.title,
          status: test.status,
          version: test.activeVersionId
            ? (await database.collection<TestVersionDocument>('testVersions').findOne(
                {
                  _id: test.activeVersionId,
                  testId: test._id,
                  testBankId: identity.testBankId,
                  tenantId: identity.tenantId,
                },
                { projection: { version: 1 } }
              ))?.version ?? null
            : null,
          hasDraft,
          questions,
        },
      })
      return
    }

    if (request.method !== 'PUT') {
      response.setHeader('Allow', 'GET, PUT')
      sendJson(response, 405, { status: 'method_not_allowed' })
      return
    }

    let body: unknown
    try {
      body = await readJsonBody(request, 1_000_000)
    } catch (error) {
      if (error instanceof HttpInputError) {
        sendJson(response, error.statusCode, { status: 'invalid_request' })
        return
      }
      throw error
    }
    if (
      !isRecord(body) ||
      typeof body.testId !== 'string' ||
      body.testId.length > 100 ||
      typeof body.subject !== 'string' ||
      typeof body.title !== 'string' ||
      !Array.isArray(body.questions)
    ) {
      sendJson(response, 400, { status: 'invalid_test' })
      return
    }

    let definition
    try {
      definition = validateEditorTestPackage(
        {
          format: 'quiz-portal-tests',
          schemaVersion: 1,
          tests: [{
            testId: body.testId,
            subject: body.subject,
            title: body.title,
            questions: body.questions,
          }],
        },
        true
      ).tests[0]
    } catch (error) {
      sendJson(response, 400, {
        status: 'invalid_test',
        message: error instanceof Error ? error.message : 'Test validation failed.',
      })
      return
    }
    if (!definition) {
      sendJson(response, 400, { status: 'invalid_test' })
      return
    }

    const test = await database.collection<TestDocument>('tests').findOne({
      _id: definition.testId,
      testBankId: identity.testBankId,
      tenantId: identity.tenantId,
    })
    if (!test) {
      sendJson(response, 404, { status: 'test_not_found' })
      return
    }
    if (test.status === 'archived') {
      sendJson(response, 409, { status: 'test_archived' })
      return
    }

    const client = await getMongoClient()
    const session = client.startSession()
    try {
      await session.withTransaction(async () => {
        await saveEditorDraft(database, identity, test, definition, session)
        await recordAuditEvent(
          database,
          request,
          'editor.test_draft_saved',
          'success',
          identity,
          session,
          {
            testId: test._id,
            questionCount: definition.questions.length,
          }
        )
      })
    } finally {
      await session.endSession()
    }
    sendJson(response, 200, { status: 'ok' })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Editor test request failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
