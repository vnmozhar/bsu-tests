import assert from 'node:assert/strict'
import {
  editorPackageToCsv,
  parseEditorCsv,
  validateEditorTestPackage,
} from '../server/editor-format.ts'

const sourcePackage = {
  format: 'quiz-portal-tests',
  schemaVersion: 1,
  testBankId: 'school-east-tests',
  tests: [
    {
      testId: 'test-1',
      subject: 'Civics, "Intro"',
      title: 'Quoted "title"',
      questions: [
        {
          id: 1,
          question: 'Question with a comma, a quote " and\nline break.',
          selection: 'multiple',
          options: { A: 'First, option', B: 'Second "option"', C: 'Third option' },
          correct_answer: ['A', 'C'],
          explanation: 'A quoted explanation.',
        },
      ],
    },
  ],
}

const validated = validateEditorTestPackage(sourcePackage)
const csv = editorPackageToCsv(validated)
const roundTripped = parseEditorCsv(csv)
assert.deepEqual(roundTripped, validated)

assert.throws(
  () =>
    validateEditorTestPackage({
      ...sourcePackage,
      tests: [
        ...sourcePackage.tests,
        { ...sourcePackage.tests[0], testId: 'test-1' },
      ],
    }),
  /duplicate testId/
)

assert.throws(
  () =>
    validateEditorTestPackage({
      ...sourcePackage,
      tests: [{
        ...sourcePackage.tests[0],
        questions: [{
          ...sourcePackage.tests[0].questions[0],
          correct_answer: ['missing-option'],
        }],
      }],
    }),
  /answer keys/
)

assert.throws(
  () => parseEditorCsv('subject,title,questionId\nExample,Test,1'),
  /CSV header must be/
)

console.log('Editor JSON validation and CSV round-trip: OK')
