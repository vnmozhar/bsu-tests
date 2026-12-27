import assert from 'node:assert/strict'
import { getQuestionReferences } from '../server/legacy-tests.ts'

const ownedTest = {
  _id: 'test-a',
  testBankId: 'shared-bank',
  tenantId: 'tenant-a',
  author: 'editor-a',
  subjectId: 'subject-a',
  subject: 'Subject',
  title: 'Tenant A test',
  sourceFile: 'test.json',
  sourceType: 'portal-editor',
  questionCount: 1,
  activeVersionId: 'version-a',
  status: 'published',
  createdAt: new Date(),
}
const version = {
  _id: 'version-a',
  testId: 'test-a',
  testBankId: 'shared-bank',
  tenantId: 'tenant-a',
  author: 'editor-a',
  version: 1,
  checksum: 'checksum',
  schemaVersion: 1,
  format: 'legacy-multiple-choice',
  questions: [{
    id: 1,
    question: 'Question',
    selection: 'single',
    options: { A: 'First', B: 'Second' },
    correct_answer: ['A'],
    explanation: '',
  }],
  publishedAt: new Date(),
}
const testFilters = []
const versionFilters = []

const database = {
  collection(name) {
    if (name === 'tests') {
      return {
        find(filter) {
          testFilters.push(filter)
          return {
            sort() {
              return this
            },
            async toArray() {
              return filter.tenantId === ownedTest.tenantId ? [ownedTest] : []
            },
          }
        },
      }
    }
    if (name === 'testVersions') {
      return {
        async findOne(filter) {
          versionFilters.push(filter)
          return version
        },
      }
    }
    throw new Error(`Unexpected collection: ${name}`)
  },
}

const tenantAReferences = await getQuestionReferences(
  database,
  'shared-bank',
  'tenant-a',
  'all'
)
assert.equal(tenantAReferences?.length, 1)
assert.equal(testFilters[0].tenantId, 'tenant-a')
assert.equal(versionFilters[0].tenantId, 'tenant-a')

const tenantBReferences = await getQuestionReferences(
  database,
  'shared-bank',
  'tenant-b',
  'all'
)
assert.equal(tenantBReferences, null)
assert.equal(testFilters[1].tenantId, 'tenant-b')

console.log('Shared-bank tests are isolated by tenant: OK')
