import type { Db } from 'mongodb'

export type LegacySelection = 'single' | 'multiple'
export type LegacyQuestionType = 'multiple_choice' | 'dropdown_group' | 'cloze'

export interface DropdownSubquestion {
  id: string
  prompt: string
  optionKeys: string[]
}

export interface ClozeBlank {
  id: string
  start: number
  end: number
  optionKeys: string[]
}

export interface ClozeData {
  text: string
  blanks: ClozeBlank[]
}

export interface LegacyQuestion {
  id: number
  question: string
  selection: LegacySelection
  options: Record<string, string>
  correct_answer: string[]
  explanation: string
  type?: LegacyQuestionType
  dropdowns?: DropdownSubquestion[]
  cloze?: ClozeData
}

export interface TestDocument {
  _id: string
  testBankId: string
  tenantId: string
  author: string
  subjectId: string
  subject: string
  title: string
  sourceFile: string
  sourceType: 'legacy-json' | 'portal-editor'
  questionCount: number
  activeVersionId?: string
  status: 'draft' | 'published' | 'archived'
  attemptCount?: number
  archivedFromStatus?: 'draft' | 'published'
  archivedAt?: Date
  createdAt?: Date
  updatedAt?: Date
}

export interface PublishedTestDocument extends TestDocument {
  activeVersionId: string
  status: 'published'
}

export interface TestVersionDocument {
  _id: string
  testId: string
  testBankId: string
  tenantId: string
  author: string
  version: number
  checksum: string
  schemaVersion: 1
  format: 'legacy-multiple-choice'
  questions: LegacyQuestion[]
  publishedAt: Date
}

export interface QuestionReference {
  testId: string
  questionId: number
  versionId: string
  question: LegacyQuestion
}

export interface PublicQuestion {
  testId: string
  id: number
  question: string
  selection: LegacySelection
  options: Record<string, string>
  type?: LegacyQuestionType
  dropdowns?: DropdownSubquestion[]
  cloze?: ClozeData
}

export interface AnswerReview extends PublicQuestion {
  answer: string[]
  correctAnswer: string[]
  isCorrect: boolean
  explanation: string
}

export interface QuestionSource {
  key: string
  label: string
  count: number
  subjectId?: string
  testId?: string
}

export function getPublicQuestion(reference: QuestionReference): PublicQuestion {
  const { testId, question } = reference
  return {
    testId,
    id: question.id,
    question: question.question,
    selection: question.selection,
    options: question.options,
    type: question.type ?? 'multiple_choice',
    dropdowns: question.type === 'dropdown_group' ? question.dropdowns : undefined,
    cloze: question.type === 'cloze' ? question.cloze : undefined,
  }
}

export function reviewAnswer(
  reference: QuestionReference,
  answer: string[]
): AnswerReview {
  const question = reference.question
  const correctAnswer = question.type === 'dropdown_group'
    ? (question.dropdowns ?? []).map((_dropdown, index) => question.correct_answer[index] ?? '')
    : question.correct_answer
  const orderedAnswer = question.type === 'dropdown_group' || question.type === 'cloze'
  const normalizedAnswer = orderedAnswer ? answer : [...answer].sort()
  const normalizedCorrect = orderedAnswer ? correctAnswer : [...correctAnswer].sort()

  return {
    ...getPublicQuestion(reference),
    answer,
    correctAnswer,
    isCorrect:
      correctAnswer.length > 0 &&
      normalizedAnswer.length === normalizedCorrect.length &&
      normalizedAnswer.every((key, index) => key === normalizedCorrect[index]),
    explanation: reference.question.explanation,
  }
}

export async function getPublishedTests(
  database: Db,
  testBankId: string,
  tenantId: string
): Promise<PublishedTestDocument[]> {
  return database
    .collection<PublishedTestDocument>('tests')
    .find({
      testBankId,
      tenantId,
      status: 'published',
      activeVersionId: { $type: 'string' },
    })
    .sort({ subject: 1, title: 1 })
    .toArray()
}

export async function getQuestionReferences(
  database: Db,
  testBankId: string,
  tenantId: string,
  sourceKey: string
): Promise<QuestionReference[] | null> {
  const tests = await getPublishedTests(database, testBankId, tenantId)
  let selectedTests: TestDocument[]

  if (sourceKey === 'all') {
    selectedTests = tests
  } else if (sourceKey.startsWith('subject:')) {
    const subjectId = sourceKey.slice('subject:'.length)
    selectedTests = tests.filter((test) => test.subjectId === subjectId)
  } else if (sourceKey.startsWith('test:')) {
    const testId = sourceKey.slice('test:'.length)
    selectedTests = tests.filter((test) => test._id === testId)
  } else {
    return null
  }

  if (selectedTests.length === 0) return null

  const versions = await Promise.all(
    selectedTests.map((test) =>
      database
        .collection<TestVersionDocument>('testVersions')
        .findOne({
          _id: test.activeVersionId,
          testId: test._id,
          testBankId,
          tenantId,
        })
    )
  )
  const references: QuestionReference[] = []
  for (let index = 0; index < selectedTests.length; index += 1) {
    const test = selectedTests[index]
    const version = versions[index]
    if (!version) throw new Error('A published test is missing its active version.')

    references.push(
      ...version.questions.map((question) => ({
        testId: test._id,
        questionId: question.id,
        versionId: version._id,
        question,
      }))
    )
  }
  return references
}
