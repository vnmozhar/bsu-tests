import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { recordAuditEvent } from '../../server/auth.js'
import {
  getEditorIdentity,
  getEditorTestQuestions,
  getRestoredTestStatus,
  hasTestAttempts,
  saveEditorDraft,
  type EditorDraftDocument,
  type EditorTestListItem,
} from '../../server/editor.js'
import {
  getDatabaseErrorSummary,
  getDatabase,
  getMongoClient,
} from '../../server/mongodb.js'
import { ensureAttemptIndexes, type AttemptDocument } from '../../server/attempts.js'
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

    const filter = {
      testBankId: identity.testBankId,
      tenantId: identity.tenantId,
    }

    if (request.method === 'GET') {
      const url = new URL(request.url ?? '/', 'http://localhost')
      if (url.searchParams.get('subjects') === '1') {
        const [testMetadata, drafts] = await Promise.all([
          database.collection<TestDocument>('tests').find(filter, {
            projection: { _id: 1, subject: 1 },
          }).toArray(),
          database.collection<EditorDraftDocument>('testDrafts').find(filter, {
            projection: { _id: 1, subject: 1 },
          }).toArray(),
        ])
        const draftById = new Map(drafts.map((draft) => [draft._id, draft.subject]))
        const subjects = [...new Set(testMetadata
          .map((test) => draftById.get(test._id) ?? test.subject)
          .filter((subject) => typeof subject === 'string'))].sort((a, b) => a.localeCompare(b))
        sendJson(response, 200, {
          status: 'ok',
          subjects,
        })
        return
      }

      const subject = url.searchParams.get('subject')?.trim()
      if (!subject || subject.length > 120) {
        sendJson(response, 400, { status: 'subject_required' })
        return
      }
      await ensureAttemptIndexes(database)
      const requestedStatus = url.searchParams.get('status') ?? 'active'
      if (requestedStatus !== 'active' && requestedStatus !== 'archived') {
        sendJson(response, 400, { status: 'invalid_test_status' })
        return
      }
      const draftsForSubject = await database.collection<EditorDraftDocument>('testDrafts').find({
        ...filter,
        subject,
      }, { projection: { _id: 1 } }).toArray()
      const candidateTests = await database
        .collection<TestDocument>('tests')
        .find({
          ...filter,
          $or: [
            { subject },
            { _id: { $in: draftsForSubject.map((draft) => draft._id) } },
          ],
        })
        .sort({ subject: 1, title: 1 })
        .toArray()
      const candidateIds = candidateTests.map((test) => test._id)
      const candidateDrafts = await database.collection<EditorDraftDocument>('testDrafts').find({
        _id: { $in: candidateIds },
        ...filter,
      }).toArray()
      const candidateDraftById = new Map(
        candidateDrafts.map((draft) => [draft._id, draft])
      )
      const testsForSubject = candidateTests.filter(
        (test) => (candidateDraftById.get(test._id)?.subject ?? test.subject) === subject
      )
      const counts = {
        active: testsForSubject.filter((test) => test.status !== 'archived').length,
        archived: testsForSubject.filter((test) => test.status === 'archived').length,
      }
      const tests = testsForSubject.filter((test) =>
        requestedStatus === 'archived'
          ? test.status === 'archived'
          : test.status !== 'archived'
      )
      const testIds = tests.map((test) => test._id)
      const [versions, attemptedTestIds] = await Promise.all([
        database.collection<TestVersionDocument>('testVersions').find({
          testId: { $in: tests.map((test) => test._id) },
          testBankId: identity.testBankId,
          tenantId: identity.tenantId,
        }, { projection: { _id: 1, testId: 1, version: 1 } }).toArray(),
        testIds.length === 0
          ? Promise.resolve([])
          : database.collection<AttemptDocument>('attempts').distinct(
              'questions.testId',
              {
                testBankId: identity.testBankId,
                tenantId: identity.tenantId,
                'questions.testId': { $in: testIds },
              }
            ),
      ])
      const draftById = candidateDraftById
      const versionById = new Map(versions.map((version) => [version._id, version.version]))
      const testsWithAttempts = new Set(attemptedTestIds)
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
          archivedFromStatus: test.archivedFromStatus,
          questionCount: draft?.questions.length ?? test.questionCount,
          hasDraft: Boolean(draft),
          hasAttempts: hasTestAttempts(test, testsWithAttempts),
          version: currentVersion,
          updatedAt: draft?.updatedAt ?? test.updatedAt ?? test.createdAt ?? new Date(0),
        }
      })
      sendJson(response, 200, { status: 'ok', tests: items, counts })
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

    const supportedActions = ['duplicate', 'archive', 'restore', 'delete']
    if (
      body.action !== undefined &&
      (typeof body.action !== 'string' || !supportedActions.includes(body.action))
    ) {
      sendJson(response, 400, { status: 'invalid_test_metadata' })
      return
    }

    if (
      body.action === 'archive' ||
      body.action === 'restore' ||
      body.action === 'delete'
    ) {
      if (typeof body.testId !== 'string' || !body.testId || body.testId.length > 100) {
        sendJson(response, 400, { status: 'invalid_test_id' })
        return
      }

      const testId = body.testId
      const client = await getMongoClient()
      const session = client.startSession()
      let testFound = false
      let testHasAttempts = false
      try {
        await session.withTransaction(async () => {
          const test = await database.collection<TestDocument>('tests').findOne({
            _id: testId,
            testBankId: identity.testBankId,
            tenantId: identity.tenantId,
          }, { session })
          if (!test) return
          testFound = true

          if (body.action === 'delete') {
            if ((test.attemptCount ?? 0) > 0) {
              testHasAttempts = true
              return
            }
            const attempt = await database.collection<AttemptDocument>('attempts').findOne(
              {
                testBankId: identity.testBankId,
                tenantId: identity.tenantId,
                'questions.testId': test._id,
              },
              { session, projection: { _id: 1 } }
            )
            if (attempt) {
              testHasAttempts = true
              return
            }

            await database.collection<EditorDraftDocument>('testDrafts').deleteOne(
              {
                _id: test._id,
                testBankId: identity.testBankId,
                tenantId: identity.tenantId,
              },
              { session }
            )
            await database.collection<TestVersionDocument>('testVersions').deleteMany(
              {
                testId: test._id,
                testBankId: identity.testBankId,
                tenantId: identity.tenantId,
              },
              { session }
            )
            await database.collection<TestDocument>('tests').deleteOne(
              {
                _id: test._id,
                testBankId: identity.testBankId,
                tenantId: identity.tenantId,
              },
              { session }
            )
            await recordAuditEvent(
              database,
              request,
              'editor.test_deleted',
              'success',
              identity,
              session,
              { testId: test._id, subject: test.subject, title: test.title }
            )
            return
          }

          if (body.action === 'archive' && test.status !== 'archived') {
            await database.collection<TestDocument>('tests').updateOne(
              {
                _id: test._id,
                testBankId: identity.testBankId,
                tenantId: identity.tenantId,
              },
              {
                $set: {
                  status: 'archived',
                  archivedFromStatus: test.status,
                  archivedAt: new Date(),
                  updatedAt: new Date(),
                },
              },
              { session }
            )
            await recordAuditEvent(
              database,
              request,
              'editor.test_archived',
              'success',
              identity,
              session,
              { testId: test._id, subject: test.subject, title: test.title }
            )
            return
          }

          if (body.action === 'restore' && test.status === 'archived') {
            const restoredStatus = getRestoredTestStatus(test)
            await database.collection<TestDocument>('tests').updateOne(
              {
                _id: test._id,
                testBankId: identity.testBankId,
                tenantId: identity.tenantId,
              },
              {
                $set: { status: restoredStatus, updatedAt: new Date() },
                $unset: { archivedFromStatus: '', archivedAt: '' },
              },
              { session }
            )
            await recordAuditEvent(
              database,
              request,
              'editor.test_restored',
              'success',
              identity,
              session,
              { testId: test._id, subject: test.subject, title: test.title }
            )
          }
        })
      } finally {
        await session.endSession()
      }

      if (!testFound) {
        sendJson(response, 404, { status: 'test_not_found' })
        return
      }
      if (testHasAttempts) {
        sendJson(response, 409, { status: 'test_has_attempts' })
        return
      }

      sendJson(response, 200, { status: 'ok' })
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
      let sourceArchived = false
      try {
        duplicate = await session.withTransaction(async () => {
          const source = await database.collection<TestDocument>('tests').findOne({
            _id: sourceTestId,
            testBankId: identity.testBankId,
            tenantId: identity.tenantId,
          }, { session })
          if (!source) return null
          if (source.status === 'archived') {
            sourceArchived = true
            return null
          }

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

      if (sourceArchived) {
        sendJson(response, 409, { status: 'test_archived' })
        return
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
    console.error(`Editor tests request failed (${getDatabaseErrorSummary(error)}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
