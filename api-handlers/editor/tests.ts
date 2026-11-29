import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { recordAuditEvent } from '../../server/auth.js'
import {
  getEditorIdentity,
  getEditorTestQuestions,
  saveEditorDraft,
  type EditorDraftDocument,
  type EditorTestListItem,
} from '../../server/editor.js'
import {
  getDatabase,
  getMongoClient,
} from '../../server/mongodb.js'
import type { TestDocument, TestVersionDocument } from '../../server/legacy-tests.js'
import { HttpInputError, readJsonBody, sendJson } from '../../server/http.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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
      const tests = await database
        .collection<TestDocument>('tests')
        .find({
          testBankId: identity.testBankId,
          tenantId: identity.tenantId,
        })
        .sort({ subject: 1, title: 1 })
        .toArray()
      const testIds = tests.map((test) => test._id)
      const [drafts, versions] = await Promise.all([
        database.collection<EditorDraftDocument>('testDrafts').find({
          _id: { $in: testIds },
          testBankId: identity.testBankId,
          tenantId: identity.tenantId,
        }).toArray(),
        database.collection<TestVersionDocument>('testVersions').find({
          testId: { $in: tests.map((test) => test._id) },
          testBankId: identity.testBankId,
          tenantId: identity.tenantId,
        }, { projection: { _id: 1, testId: 1, version: 1 } }).toArray(),
      ])
      const draftById = new Map(drafts.map((draft) => [draft._id, draft]))
      const versionById = new Map(versions.map((version) => [version._id, version.version]))
      const items: EditorTestListItem[] = tests.map((test) => {
        const draft = draftById.get(test._id)
        const currentVersion = test.activeVersionId
          ? versionById.get(test.activeVersionId) ?? null
          : null
        return {
          id: test._id,
          tenantId: test.tenantId,
          author: test.author,
          subject: draft?.subject ?? test.subject,
          title: draft?.title ?? test.title,
          status: test.status,
          questionCount: draft?.questions.length ?? test.questionCount,
          hasDraft: Boolean(draft),
          version: currentVersion,
          updatedAt: draft?.updatedAt ?? test.updatedAt ?? test.createdAt ?? new Date(0),
        }
      })
      sendJson(response, 200, { status: 'ok', tests: items })
      return
    }

    if (request.method !== 'POST') {
      response.setHeader('Allow', 'GET, POST')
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

    if (!isRecord(body)) {
      sendJson(response, 400, { status: 'invalid_test_metadata' })
      return
    }

    if (body.action !== undefined && body.action !== 'duplicate') {
      sendJson(response, 400, { status: 'invalid_test_metadata' })
      return
    }

    if (body.action === 'duplicate') {
      if (typeof body.testId !== 'string' || !body.testId || body.testId.length > 100) {
        sendJson(response, 400, { status: 'invalid_test_id' })
        return
      }

      const sourceTestId = body.testId
      const client = await getMongoClient()
      const session = client.startSession()
      let duplicate: TestDocument | null
      try {
        duplicate = await session.withTransaction(async () => {
          const source = await database.collection<TestDocument>('tests').findOne({
            _id: sourceTestId,
            testBankId: identity.testBankId,
            tenantId: identity.tenantId,
          }, { session })
          if (!source) return null

          const sourceDraft = await database.collection<EditorDraftDocument>('testDrafts').findOne({
            _id: source._id,
            testBankId: identity.testBankId,
            tenantId: identity.tenantId,
          }, { session })
          const questions = sourceDraft?.questions
            ?? (await getEditorTestQuestions(database, source, session)).questions
          const subject = sourceDraft?.subject ?? source.subject
          const title = `Копия: ${sourceDraft?.title ?? source.title}`.slice(0, 160)
          const testId = randomUUID()
          const now = new Date()
          const newTest: TestDocument = {
            _id: testId,
            testBankId: identity.testBankId,
            tenantId: identity.tenantId,
            author: identity.identifier,
            subjectId: '',
            subject,
            title,
            sourceFile: 'portal-editor-duplicate',
            sourceType: 'portal-editor',
            questionCount: questions.length,
            status: 'draft',
            createdAt: now,
            updatedAt: now,
          }
          await saveEditorDraft(
            database,
            identity,
            newTest,
            { subject, title, questions },
            session
          )
          await recordAuditEvent(
            database,
            request,
            'editor.test_duplicated',
            'success',
            identity,
            session,
            {
              sourceTestId: source._id,
              testId,
              questionCount: questions.length,
            }
          )
          return newTest
        })
      } finally {
        await session.endSession()
      }

      if (!duplicate) {
        sendJson(response, 404, { status: 'test_not_found' })
        return
      }

      sendJson(response, 201, {
        status: 'ok',
        test: {
          id: duplicate._id,
          subject: duplicate.subject,
          title: duplicate.title,
          status: 'draft',
        },
      })
      return
    }

    if (
      typeof body.subject !== 'string' ||
      !body.subject.trim() ||
      body.subject.trim().length > 120 ||
      typeof body.title !== 'string' ||
      !body.title.trim() ||
      body.title.trim().length > 160
    ) {
      sendJson(response, 400, { status: 'invalid_test_metadata' })
      return
    }

    const testId = randomUUID()
    const now = new Date()
    const test: TestDocument = {
      _id: testId,
      testBankId: identity.testBankId,
      tenantId: identity.tenantId,
      author: identity.identifier,
      subjectId: '',
      subject: body.subject.trim(),
      title: body.title.trim(),
      sourceFile: 'portal-editor',
      sourceType: 'portal-editor',
      questionCount: 0,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
    }
    const client = await getMongoClient()
    const session = client.startSession()
    try {
      await session.withTransaction(async () => {
        await saveEditorDraft(
          database,
          identity,
          test,
          { subject: test.subject, title: test.title, questions: [] },
          session
        )
        await recordAuditEvent(
          database,
          request,
          'editor.test_created',
          'success',
          identity,
          session,
          { testId, subject: test.subject, title: test.title }
        )
      })
    } finally {
      await session.endSession()
    }

    sendJson(response, 201, {
      status: 'ok',
      test: { id: testId, subject: test.subject, title: test.title, status: 'draft' },
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Editor tests request failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
