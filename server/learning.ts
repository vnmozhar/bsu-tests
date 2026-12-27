import type { ObjectId, Db } from 'mongodb'
import type { QuestionReference } from './legacy-tests.js'

export interface LearningSessionDocument {
  _id: string
  accessIdentityId: ObjectId
  tenantId: string
  testBankId: string
  questions: Array<{
    testId: string
    questionId: number
    versionId: string
  }>
  createdAt: Date
  expiresAt: Date
}

let learningIndexesPromise: Promise<void> | undefined

export async function ensureLearningIndexes(database: Db): Promise<void> {
  if (!learningIndexesPromise) {
    learningIndexesPromise = Promise.all([
      database.collection<LearningSessionDocument>('learningSessions').createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 }
      ),
    ])
      .then(() => undefined)
      .catch((error: unknown) => {
        learningIndexesPromise = undefined
        throw error
      })
  }

  await learningIndexesPromise
}

export function getLearningQuestionRefs(
  questions: QuestionReference[]
): LearningSessionDocument['questions'] {
  return questions.map(({ testId, questionId, versionId }) => ({
    testId,
    questionId,
    versionId,
  }))
}
