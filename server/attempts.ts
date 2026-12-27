import type { ObjectId, Db } from 'mongodb'

export type FeedbackMode = 'live' | 'end'

export interface AttemptQuestionReference {
  testId: string
  questionId: number
  versionId: string
}

export interface AttemptDocument {
  _id: string
  tenantId: string
  accessIdentityId: ObjectId
  testBankId: string
  sourceKey: string
  feedbackMode: FeedbackMode
  secondsPerQuestion: number
  questions: AttemptQuestionReference[]
  startedAt: Date
  expiresAt: Date
  status: 'in_progress' | 'submitted' | 'abandoned'
  submittedAt?: Date
  durationSeconds?: number
  answers?: Array<{ key: string; answer: string[] }>
  result?: { correct: number; total: number; percent: number }
}

let attemptIndexesPromise: Promise<void> | undefined

export async function ensureAttemptIndexes(database: Db): Promise<void> {
  if (!attemptIndexesPromise) {
    attemptIndexesPromise = Promise.all([
      database.collection<AttemptDocument>('attempts').createIndex({
        tenantId: 1,
        accessIdentityId: 1,
        startedAt: -1,
      }),
      database.collection<AttemptDocument>('attempts').createIndex({
        tenantId: 1,
        testBankId: 1,
        'questions.testId': 1,
      }),
      database.collection<AttemptDocument>('attempts').createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 }
      ),
    ])
      .then(() => undefined)
      .catch((error: unknown) => {
        attemptIndexesPromise = undefined
        throw error
      })
  }

  await attemptIndexesPromise
}
