import assert from 'node:assert/strict'
import {
  allocateQuestions,
  generatePrintVariants,
} from '../src/utils/test-variants.ts'

const tests = [
  {
    id: 'test-a',
    subject: 'Demo',
    title: 'Test A',
    version: 1,
    questions: Array.from({ length: 10 }, (_, index) => ({
      id: index + 1,
      question: `Вопрос A${index + 1}`,
      selection: 'single',
      options: { A: `A${index + 1}`, B: `B${index + 1}`, C: `C${index + 1}` },
      correct_answer: ['A', 'C'],
    })),
  },
  {
    id: 'test-b',
    subject: 'Demo',
    title: 'Test B',
    version: 2,
    questions: Array.from({ length: 2 }, (_, index) => ({
      id: index + 1,
      question: `Вопрос B${index + 1}`,
      selection: 'multiple',
      options: { A: `A${index + 1}`, B: `B${index + 1}` },
      correct_answer: ['B'],
    })),
  },
]

assert.deepEqual(
  [...allocateQuestions(
    tests.map(({ id, title, questions }) => ({ id, title, questionCount: questions.length })),
    5,
    'proportional',
    {}
  ).values()],
  [4, 1]
)
assert.deepEqual(
  [...allocateQuestions(
    tests.map(({ id, title, questions }) => ({ id, title, questionCount: questions.length })),
    5,
    'equal',
    {}
  ).values()],
  [3, 2]
)
assert.deepEqual(
  [...allocateQuestions(
    tests.map(({ id, title, questions }) => ({ id, title, questionCount: questions.length })),
    4,
    'manual',
    { 'test-a': 50, 'test-b': 100 }
  ).values()],
  [3, 1]
)

const settings = {
  questionCount: 6,
  variantCount: 3,
  allocationMode: 'proportional',
  manualPercentages: {},
  questionSelection: 'shared',
  questionOrder: 'shuffle',
  answerOrder: 'shuffle',
}
let seed = 7
const random = () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}
const variants = generatePrintVariants(tests, settings, random)
assert.equal(variants.length, 3)
assert.deepEqual(variants.map((variant) => variant.code), ['V01', 'V02', 'V03'])
assert.ok(variants.every((variant) => variant.questions.length === 6))
assert.deepEqual(
  variants[0].questions.map((question) => [question.sourceTestId, question.sourceQuestionId]).sort(),
  variants[1].questions.map((question) => [question.sourceTestId, question.sourceQuestionId]).sort()
)
assert.ok(variants.every((variant) =>
  variant.sourceStats.reduce((total, stat) => total + stat.selectedCount, 0) === 6
))
assert.equal(variants[0].sourceStats.find((stat) => stat.testId === 'test-b')?.coveragePercent, 50)

const correctOptionTexts = variants[0].questions
  .filter((question) => question.sourceTestId === 'test-a')
  .map((question) =>
    question.options
      .filter((option) => question.correctAnswers.includes(option.label))
      .map((option) => option.text)
      .sort()
  )
assert.ok(correctOptionTexts.every((answers) => answers.length === 2))
assert.ok(correctOptionTexts.every((answers) => answers.some((answer) => answer.startsWith('A'))))
assert.ok(correctOptionTexts.every((answers) => answers.some((answer) => answer.startsWith('C'))))

assert.throws(
  () => allocateQuestions(
    tests.map(({ id, title, questions }) => ({ id, title, questionCount: questions.length })),
    13,
    'proportional',
    {}
  ),
  /Количество вопросов/
)
assert.throws(
  () => allocateQuestions(
    tests.map(({ id, title, questions }) => ({ id, title, questionCount: questions.length })),
    1,
    'manual',
    { 'test-a': 0, 'test-b': 0 }
  ),
  /процент больше 0/
)

console.log('Test allocation, variant generation, and answer remapping: OK')
