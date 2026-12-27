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
import type { TestDocument, TestVersionDocument } from '../../server/legacy-tests.js'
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
    if (!['json', 'csv', 'print-catalog', 'print-source'].includes(format)) {
      sendJson(response, 400, { status: 'invalid_export_format' })
      return
    }

    const filter: Record<string, unknown> = {
      testBankId: identity.testBankId,
      tenantId: identity.tenantId,
    }

    if (format === 'print-catalog') {
      const tests = await database.collection<TestDocument>('tests').find({
        ...filter,
        status: 'published',
        activeVersionId: { $type: 'string' },
      }).sort({ subject: 1, title: 1 }).toArray()
      const versionIds = tests
        .map((test) => test.activeVersionId)
        .filter((versionId): versionId is string => typeof versionId === 'string')
      const versions = versionIds.length === 0
        ? []
        : await database.collection<TestVersionDocument>('testVersions').find(
            {
              _id: { $in: versionIds },
              testId: { $in: tests.map((test) => test._id) },
              testBankId: identity.testBankId,
              tenantId: identity.tenantId,
            },
            { projection: { _id: 1, testId: 1, version: 1 } }
          ).toArray()
      const versionById = new Map(versions.map((version) => [version._id, version]))
      if (tests.some((test) => !test.activeVersionId || !versionById.has(test.activeVersionId))) {
        throw new Error('Published test is missing its active version.')
      }

      sendJson(response, 200, {
        status: 'ok',
        tests: tests.map((test) => {
          if (!test.activeVersionId) {
            throw new Error('Published test is missing its active version.')
          }
          const version = versionById.get(test.activeVersionId)
          if (!version) throw new Error('Published test is missing its active version.')
          return {
            id: test._id,
            subject: test.subject,
            title: test.title,
            questionCount: test.questionCount,
            version: version.version,
          }
        }),
      })
      return
    }

    if (format === 'print-source') {
      const subject = url.searchParams.get('subject')?.trim()
      const testIds = [...new Set(url.searchParams.getAll('testId'))]
      if (
        !subject ||
        subject.length > 120 ||
        testIds.length === 0 ||
        testIds.length > 100 ||
        testIds.some((id) => !id || id.length > 100)
      ) {
        sendJson(response, 400, { status: 'invalid_print_request' })
        return
      }

      const tests = await database.collection<TestDocument>('tests').find({
        ...filter,
        _id: { $in: testIds },
        subject,
        status: 'published',
        activeVersionId: { $type: 'string' },
      }).toArray()
      if (tests.length !== testIds.length) {
        sendJson(response, 404, { status: 'print_test_unavailable' })
        return
      }

      const versionIds = tests
        .map((test) => test.activeVersionId)
        .filter((versionId): versionId is string => typeof versionId === 'string')
      const versions = await database.collection<TestVersionDocument>('testVersions').find({
        _id: { $in: versionIds },
        testId: { $in: testIds },
        testBankId: identity.testBankId,
        tenantId: identity.tenantId,
      }).toArray()
      const versionById = new Map(versions.map((version) => [version._id, version]))
      if (tests.some((test) => !test.activeVersionId || !versionById.has(test.activeVersionId))) {
        throw new Error('Published test is missing its active version.')
      }

      const testById = new Map(tests.map((test) => [test._id, test]))
      const orderedTests = testIds.map((id) => {
        const test = testById.get(id)
        if (!test?.activeVersionId) throw new Error('Selected published test disappeared.')
        const version = versionById.get(test.activeVersionId)
        if (!version) throw new Error('Published test is missing its active version.')
        if (version.questions.length === 0) {
          throw new Error('Published test has no questions.')
        }
        return {
          id: test._id,
          subject: test.subject,
          title: test.title,
          version: version.version,
          questions: version.questions,
        }
      })

      await recordAuditEvent(
        database,
        request,
        'editor.print_source_exported',
        'success',
        identity,
        undefined,
        {
          subject,
          testIds,
          testCount: orderedTests.length,
          questionCount: orderedTests.reduce((total, test) => total + test.questions.length, 0),
        }
      )
      sendJson(response, 200, { status: 'ok', tests: orderedTests })
      return
    }

    const selectedSubjectsForExport = [...new Set(
      url.searchParams
        .getAll('subject')
        .map((subject) => subject.trim())
        .filter(Boolean)
    )]
    const selectedTestIdsForExport = [...new Set(url.searchParams.getAll('testId'))]
    const isFilteredExport =
      (format === 'json' || format === 'csv') &&
      (selectedSubjectsForExport.length > 0 || selectedTestIdsForExport.length > 0)

    if (testId && !isFilteredExport) filter._id = testId

    let tests = await database
      .collection<TestDocument>('tests')
      .find(filter)
      .sort({ subject: 1, title: 1 })
      .toArray()

    if (isFilteredExport) {
        const candidateIds = tests.map((test) => test._id)
        const drafts = await database.collection<EditorDraftDocument>('testDrafts').find({
          _id: { $in: candidateIds },
          testBankId: identity.testBankId,
          tenantId: identity.tenantId,
        }, { projection: { _id: 1, subject: 1 } }).toArray()
        const draftSubjectById = new Map(drafts.map((draft) => [draft._id, draft.subject]))
        tests = tests.filter((test) =>
          selectedTestIdsForExport.includes(test._id) ||
          selectedSubjectsForExport.includes(draftSubjectById.get(test._id) ?? test.subject)
        )
    }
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
    const filename = testId && !isFilteredExport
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
