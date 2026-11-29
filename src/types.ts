export type FeedbackMode = 'live' | 'end'
export type QuestionSelection = 'single' | 'multiple'

export interface Question {
  testId: string
  id: number
  question: string
  selection: QuestionSelection
  options: Record<string, string>
}

export interface AnswerReview extends Question {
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

export interface QuestionSourceOption {
  value: string
  title: string
  children?: QuestionSourceOption[]
}

export interface QuizResult {
  correct: number
  total: number
  percent: number
}
