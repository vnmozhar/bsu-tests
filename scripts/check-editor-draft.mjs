import assert from 'node:assert/strict'
import { ObjectId } from 'mongodb'
import { createServer } from 'vite'

const server = await createServer({
  configFile: './vite.config.ts',
  server: { middlewareMode: true },
  appType: 'custom',
})

try {
  const { hasTestAttempts, getRestoredTestStatus, saveEditorDraft } =
    await server.ssrLoadModule('/server/editor.ts')
  const updates = []
  const collections = new Map()
  const database = {
    collection(name) {
      if (!collections.has(name)) {
        collections.set(name, {
          findOne: async () => null,
          updateOne: async (filter, update, options) => {
            updates.push({ name, filter, update, options })
          },
        })
      }
      return collections.get(name)
    },
  }

  const identity = {
    _id: new ObjectId(),
    identifier: 'test-editor',
    testBankId: 'test-bank',
    tenantId: 'tenant-a',
  }
  const test = {
    _id: 'test-id',
    testBankId: identity.testBankId,
    tenantId: identity.tenantId,
    author: identity.identifier,
    subject: 'Mathematics',
    title: 'New test',
    sourceFile: 'portal-editor',
    sourceType: 'portal-editor',
    questionCount: 0,
    status: 'draft',
    createdAt: new Date(),
    updatedAt: new Date(),
  }

  await saveEditorDraft(
    database,
    identity,
    test,
    { subject: test.subject, title: test.title, questions: [] }
  )

  assert.equal(updates.length, 3)
  for (const { update } of updates) {
    const setPaths = Object.keys(update.$set ?? {})
    const insertPaths = Object.keys(update.$setOnInsert ?? {})
    assert.deepEqual(
      setPaths.filter((path) => insertPaths.includes(path)),
      [],
      'MongoDB update operators must not set the same path.'
    )
  }

  const draftUpdate = updates.find(({ name }) => name === 'testDrafts')
  assert.equal(draftUpdate.update.$setOnInsert.tenantId, identity.tenantId)
  assert.equal(draftUpdate.update.$setOnInsert.author, test.author)
  assert.equal(draftUpdate.update.$set.subject, test.subject)
  assert.equal(draftUpdate.update.$set.title, test.title)

  assert.equal(getRestoredTestStatus({ archivedFromStatus: 'published' }), 'published')
  assert.equal(getRestoredTestStatus({ archivedFromStatus: 'draft' }), 'draft')
  assert.equal(getRestoredTestStatus({ activeVersionId: 'version-id' }), 'published')
  assert.equal(getRestoredTestStatus({}), 'draft')
  assert.equal(hasTestAttempts({ _id: 'test-id', attemptCount: 1 }, new Set()), true)
  assert.equal(hasTestAttempts({ _id: 'test-id', attemptCount: 0 }, new Set(['test-id'])), true)
  assert.equal(hasTestAttempts({ _id: 'test-id' }, new Set()), false)

  console.log('Editor draft and test lifecycle invariants: OK')
} finally {
  await server.close()
}
