import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
        {
          id: 2,
          question: 'Choose values for both fields.',
          selection: 'single',
          options: { A: 'First', B: 'Second', C: 'Third' },
          correct_answer: ['A', 'B'],
          explanation: 'Dropdown answers follow the field order.',
          type: 'dropdown_group',
          dropdowns: [
            { id: 'field_1', prompt: 'First field', optionKeys: ['A', 'B'] },
            { id: 'field_2', prompt: 'Second field', optionKeys: ['B', 'C'] },
          ],
        },
        {
          id: 3,
          question: 'Complete the expression.',
          selection: 'single',
          options: { A: '4', B: '5' },
          correct_answer: ['A'],
          explanation: 'Two plus two equals four.',
          type: 'cloze',
          cloze: {
            text: '2 + 2 = 4',
            blanks: [{ id: 'blank_1', start: 8, end: 9, optionKeys: ['A', 'B'] }],
          },
        },
      ],
    },
  ],
}

const validated = validateEditorTestPackage(sourcePackage)
const csv = editorPackageToCsv(validated)
const roundTripped = parseEditorCsv(csv)
assert.deepEqual(roundTripped, validated)

const legacyCsv = [
  'testBankId,testId,subject,title,questionId,question,selection,options_json,correct_answer_json,explanation',
  'school,legacy-test,History,Legacy test,1,Question,single,"{""A"":""Yes"",""B"":""No""}","[""A""]",',
].join('\r\n')
assert.deepEqual(
  parseEditorCsv(legacyCsv).tests[0]?.questions[0],
  {
    id: 1,
    question: 'Question',
    selection: 'single',
    options: { A: 'Yes', B: 'No' },
    correct_answer: ['A'],
    explanation: '',
    type: 'multiple_choice',
  }
)
assert.equal(
  parseEditorCsv(
    readFileSync(new URL('../public/templates/test-import.v1.csv', import.meta.url), 'utf8')
  ).tests.length,
  1
)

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
