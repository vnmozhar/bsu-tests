import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ClientSession, Db, ObjectId } from 'mongodb'
import type { ActiveAccessIdentity } from './auth.js'
import { getRequestIdentity } from './request-identity.js'
import { sendJson } from './http.js'
import type { EditorTestDefinition } from './editor-format.js'
import type { TestDocument, TestVersionDocument } from './legacy-tests.js'

export interface EditorDraftDocument {
  _id: string
  testBankId: string
  tenantId: string
  author: string
  subject: string
  title: string
  questions: TestVersionDocument['questions']
  updatedAt: Date
  updatedBy: ObjectId
}

interface EditorSubjectDocument {
  _id: string
  testBankId: string
  tenantId: string
  name: string
  sourceType: string
  createdAt: Date
}

export interface EditorTestListItem {
  id: string
  tenantId: string
  author: string
  subject: string
  title: string
  status: TestDocument['status']
  archivedFromStatus?: TestDocument['archivedFromStatus']
  questionCount: number
  hasDraft: boolean
  hasAttempts: boolean
  version: number | null
  updatedAt: Date
}

export function getRestoredTestStatus(
  test: Pick<TestDocument, 'archivedFromStatus' | 'activeVersionId'>
): 'draft' | 'published' {
  return test.archivedFromStatus ?? (test.activeVersionId ? 'published' : 'draft')
}

export function hasTestAttempts(
  test: Pick<TestDocument, '_id' | 'attemptCount'>,
  attemptTestIds: ReadonlySet<string>
): boolean {
  return (test.attemptCount ?? 0) > 0 || attemptTestIds.has(test._id)
}

export async function getEditorIdentity(
  database: Db,
  request: IncomingMessage,
  response: ServerResponse
): Promise<ActiveAccessIdentity | null> {
  const identity = await getRequestIdentity(database, request, response)
  if (!identity) return null

  if (
    identity.systemRole !== 'superadmin' &&
    identity.role !== 'admin' &&
    identity.role !== 'editor'
  ) {
    sendJson(response, 403, { status: 'editor_access_required' })
    return null
  }
  return identity
}

export async function ensureEditorSubject(
  database: Db,
  testBankId: string,
  tenantId: string,
  subjectName: string,
  session?: ClientSession
): Promise<string> {
  const existing = await database.collection<EditorSubjectDocument>('subjects').findOne(
    { testBankId, tenantId, name: subjectName },
    { session, projection: { _id: 1 } }
  )
  if (typeof existing?._id === 'string') return existing._id

  const subjectId = `editor-subject-${createHash('sha256')
    .update(`${testBankId}\0${tenantId}\0${subjectName.trim().toLocaleLowerCase()}`, 'utf8')
    .digest('hex')
    .slice(0, 24)}`
  await database.collection<EditorSubjectDocument>('subjects').updateOne(
    { _id: subjectId },
    {
      $setOnInsert: {
        testBankId,
        tenantId,
        name: subjectName,
        sourceType: 'portal-editor',
        createdAt: new Date(),
      },
    },
    { upsert: true, session }
  )
  return subjectId
}

export async function saveEditorDraft(
  database: Db,
  identity: ActiveAccessIdentity,
  test: TestDocument,
  definition: EditorTestDefinition,
  session?: ClientSession
): Promise<void> {
  const subjectId = await ensureEditorSubject(
    database,
    identity.testBankId,
    identity.tenantId,
    definition.subject,
    session
  )
  const now = new Date()
  const testFields: Partial<TestDocument> = test.activeVersionId
    ? { updatedAt: now }
    : {
        subjectId,
        subject: definition.subject,
        title: definition.title,
        sourceFile: 'portal-editor',
        sourceType: 'portal-editor',
        questionCount: definition.questions.length,
        updatedAt: now,
        status: 'draft' as const,
      }
  await database.collection<EditorDraftDocument>('testDrafts').updateOne(
    {
      _id: test._id,
      testBankId: identity.testBankId,
      tenantId: identity.tenantId,
    },
    {
      $set: {
        subject: definition.subject,
        title: definition.title,
        questions: definition.questions,
        updatedAt: now,
        updatedBy: identity._id,
      },
      $setOnInsert: {
        _id: test._id,
        testBankId: identity.testBankId,
        tenantId: identity.tenantId,
        author: test.author,
      },
    },
    { upsert: true, session }
  )
  await database.collection<TestDocument>('tests').updateOne(
    {
      _id: test._id,
      testBankId: identity.testBankId,
      tenantId: identity.tenantId,
    },
    {
      $set: testFields,
      $setOnInsert: {
        _id: test._id,
        testBankId: identity.testBankId,
        tenantId: identity.tenantId,
        author: identity.identifier,
        createdAt: now,
      },
    },
    { upsert: true, session }
  )
}

export function toEditorTestDefinition(
  test: TestDocument,
  questions: TestVersionDocument['questions']
): EditorTestDefinition {
  return {
    testId: test._id,
    subject: test.subject,
    title: test.title,
    questions,
  }
}

export async function getEditorTestQuestions(
  database: Db,
  test: TestDocument,
  session?: ClientSession
): Promise<{ questions: TestVersionDocument['questions']; hasDraft: boolean }> {
  const draft = await database.collection<EditorDraftDocument>('testDrafts').findOne(
    {
      _id: test._id,
      testBankId: test.testBankId,
      tenantId: test.tenantId,
    },
    { session }
  )
  if (draft) return { questions: draft.questions, hasDraft: true }

  if (!test.activeVersionId) return { questions: [], hasDraft: false }
  const version = await database.collection<TestVersionDocument>('testVersions').findOne(
    {
      _id: test.activeVersionId,
      testId: test._id,
      testBankId: test.testBankId,
      tenantId: test.tenantId,
    },
    { session }
  )
  if (!version) throw new Error('Published test is missing its active version.')
  return { questions: version.questions, hasDraft: false }
}
