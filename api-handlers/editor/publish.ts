import { createHash, randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { recordAuditEvent } from '../../server/auth.js'
import {
  ensureEditorSubject,
  getEditorIdentity,
  type EditorDraftDocument,
} from '../../server/editor.js'
import { validateEditorTestPackage } from '../../server/editor-format.js'
import { getDatabase, getMongoClient } from '../../server/mongodb.js'
import type { TestDocument, TestVersionDocument } from '../../server/legacy-tests.js'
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
  if (!isRecord(body) || typeof body.testId !== 'string' || body.testId.length > 100) {
    sendJson(response, 400, { status: 'invalid_test_id' })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getEditorIdentity(database, request, response)
    if (!identity) return

    const test = await database.collection<TestDocument>('tests').findOne({
      _id: body.testId,
      testBankId: identity.testBankId,
      tenantId: identity.tenantId,
    })
    const draft = await database.collection<EditorDraftDocument>('testDrafts').findOne({
      _id: body.testId,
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
    if (!draft) {
      sendJson(response, 409, { status: 'draft_not_found' })
      return
    }

    let definition
    try {
      definition = validateEditorTestPackage({
        format: 'quiz-portal-tests',
        schemaVersion: 1,
        tests: [{
          testId: test._id,
          subject: draft.subject,
          title: draft.title,
          questions: draft.questions,
        }],
      }).tests[0]
    } catch (error) {
      sendJson(response, 400, {
        status: 'draft_invalid',
        message: error instanceof Error ? error.message : 'Draft validation failed.',
      })
      return
    }
    if (!definition) {
      sendJson(response, 400, { status: 'draft_invalid' })
      return
    }

    const versions = database.collection<TestVersionDocument>('testVersions')
    await versions.createIndex({ testId: 1, checksum: 1 }, { unique: true })
    const client = await getMongoClient()
    const session = client.startSession()
    let publishedVersion: { id: string; version: number } | null = null
    try {
      await session.withTransaction(async () => {
        const checksum = createHash('sha256')
          .update(JSON.stringify({ schemaVersion: 1, questions: definition.questions }), 'utf8')
          .digest('hex')
        let version = await versions.findOne(
          {
            testId: test._id,
            checksum,
            testBankId: identity.testBankId,
            tenantId: identity.tenantId,
          },
          { session }
        )
        if (!version) {
          const latestVersion = await versions.findOne(
            {
              testId: test._id,
              testBankId: identity.testBankId,
              tenantId: identity.tenantId,
            },
            { session, sort: { version: -1 }, projection: { version: 1 } }
          )
          const nextVersion = (latestVersion?.version ?? 0) + 1
          version = {
            _id: randomUUID(),
            testId: test._id,
            testBankId: identity.testBankId,
            tenantId: identity.tenantId,
            author: test.author,
            version: nextVersion,
            checksum,
            schemaVersion: 1,
            format: 'legacy-multiple-choice',
            questions: definition.questions,
            publishedAt: new Date(),
          }
          await versions.insertOne(version, { session })
        }

        const subjectId = await ensureEditorSubject(
          database,
          identity.testBankId,
          identity.tenantId,
          definition.subject,
          session
        )
        const publishedAt = new Date()
        await database.collection<TestDocument>('tests').updateOne(
          {
            _id: test._id,
            testBankId: identity.testBankId,
            tenantId: identity.tenantId,
          },
          {
            $set: {
              subjectId,
              subject: definition.subject,
              title: definition.title,
              sourceFile: 'portal-editor',
              sourceType: 'portal-editor',
              questionCount: definition.questions.length,
              activeVersionId: version._id,
              status: 'published',
              updatedAt: publishedAt,
            },
          },
          { session }
        )
        await database.collection<EditorDraftDocument>('testDrafts').deleteOne(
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
          'editor.test_published',
          'success',
          identity,
          session,
          {
            testId: test._id,
            testVersionId: version._id,
            version: version.version,
            questionCount: definition.questions.length,
          }
        )
        publishedVersion = { id: version._id, version: version.version }
      })
    } finally {
      await session.endSession()
    }

    sendJson(response, 200, { status: 'ok', version: publishedVersion })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Test publish failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
