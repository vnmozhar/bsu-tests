export type QuestionSelectionMode = 'shared' | 'independent'
export type QuestionOrderMode = 'source' | 'shuffle'
export type AnswerOrderMode = 'source' | 'shuffle'
export type QuestionAllocationMode = 'proportional' | 'equal' | 'manual'

export interface PrintSourceQuestion {
  id: number
  question: string
  selection: 'single' | 'multiple'
  options: Record<string, string>
  correct_answer: string[]
}

export interface PrintSourceTest {
  id: string
  subject: string
  title: string
  version: number
  questions: PrintSourceQuestion[]
}

export interface QuestionSourcePool {
  id: string
  title: string
  questionCount: number
}

export interface PrintGenerationSettings {
  questionCount: number
  variantCount: number
  allocationMode: QuestionAllocationMode
  manualPercentages: Record<string, number>
  questionSelection: QuestionSelectionMode
  questionOrder: QuestionOrderMode
  answerOrder: AnswerOrderMode
}

export interface PrintQuestion {
  sourceTestId: string
  sourceTestTitle: string
  sourceQuestionId: number
  question: string
  selection: 'single' | 'multiple'
  options: Array<{ label: string; text: string }>
  correctAnswers: string[]
}

export interface PrintSourceStats {
  testId: string
  title: string
  selectedCount: number
  availableCount: number
  coveragePercent: number
}

export interface PrintVariant {
  code: string
  questions: PrintQuestion[]
  sourceStats: PrintSourceStats[]
}

interface SourceQuestionReference {
  testIndex: number
  questionIndex: number
  test: PrintSourceTest
  question: PrintSourceQuestion
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const shuffled = [...items]
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1))
    ;[shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]]
  }
  return shuffled
}

export function allocateQuestions(
  tests: QuestionSourcePool[],
  questionCount: number,
  allocationMode: QuestionAllocationMode,
  manualPercentages: Record<string, number>,
  random: () => number = Math.random
): Map<string, number> {
  const capacities = tests.map((test) => test.questionCount)
  const availableCount = capacities.reduce((total, count) => total + count, 0)
  if (!Number.isInteger(questionCount) || questionCount < 1 || questionCount > availableCount) {
    throw new Error(`Количество вопросов должно быть от 1 до ${availableCount}.`)
  }

  const weights = tests.map((test, index) => {
    if (allocationMode === 'equal') return 1
    if (allocationMode === 'manual') {
      const percentage = manualPercentages[test.id] ?? 100
      if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
        throw new Error(`Процент для теста «${test.title}» должен быть от 0 до 100.`)
      }
      return capacities[index] * percentage
    }
    return capacities[index]
  })

  if (allocationMode === 'manual' && weights.every((weight) => weight === 0)) {
    throw new Error('Укажите процент больше 0 хотя бы для одного теста.')
  }

  const counts = tests.map(() => 0)
  let remaining = questionCount

  while (remaining > 0) {
    const availableIndexes = tests
      .map((_, index) => index)
      .filter((index) => counts[index] < capacities[index])
    if (availableIndexes.length === 0) {
      throw new Error('Не удалось распределить вопросы между выбранными тестами.')
    }

    const weightedIndexes = availableIndexes.filter((index) => weights[index] > 0)
    const activeIndexes = weightedIndexes.length > 0 ? weightedIndexes : availableIndexes
    const totalWeight = activeIndexes.reduce(
      (total, index) => total + (weightedIndexes.length > 0 ? weights[index] : 1),
      0
    )
    const quotas = activeIndexes.map((index) => {
      const weight = weightedIndexes.length > 0 ? weights[index] : 1
      const exactCount = remaining * weight / totalWeight
      const capacity = capacities[index] - counts[index]
      const baseCount = Math.min(capacity, Math.floor(exactCount))
      counts[index] += baseCount
      return { index, remainder: exactCount - Math.floor(exactCount) }
    })
    remaining = questionCount - counts.reduce((total, count) => total + count, 0)
    if (remaining === 0) break

    const tieBreakOrder = shuffle(quotas, random)
    tieBreakOrder.sort((left, right) => right.remainder - left.remainder)
    for (const quota of tieBreakOrder) {
      if (remaining === 0) break
      if (counts[quota.index] >= capacities[quota.index]) continue
      counts[quota.index] += 1
      remaining -= 1
    }
  }

  return new Map(tests.map((test, index) => [test.id, counts[index]]))
}

function compareSourceOrder(
  left: SourceQuestionReference,
  right: SourceQuestionReference
): number {
  return left.testIndex - right.testIndex || left.questionIndex - right.questionIndex
}

function sampleQuestions(
  tests: PrintSourceTest[],
  allocation: Map<string, number>,
  random: () => number
): SourceQuestionReference[] {
  return tests.flatMap((test, testIndex) => {
    const count = allocation.get(test.id) ?? 0
    const sourceQuestions = test.questions.map((question, questionIndex) => ({
      testIndex,
      questionIndex,
      test,
      question,
    }))
    return shuffle(sourceQuestions, random)
      .slice(0, count)
      .sort((left, right) => left.questionIndex - right.questionIndex)
  })
}

function prepareQuestion(
  reference: SourceQuestionReference,
  answerOrder: AnswerOrderMode,
  random: () => number
): PrintQuestion {
  const sourceOptions = Object.entries(reference.question.options)
  const orderedOptions = answerOrder === 'shuffle'
    ? shuffle(sourceOptions, random)
    : sourceOptions
  const options = orderedOptions.map(([sourceKey, text], index) => ({
    sourceKey,
    label: answerOrder === 'shuffle' ? String.fromCharCode(65 + index) : sourceKey,
    text,
  }))

  return {
    sourceTestId: reference.test.id,
    sourceTestTitle: reference.test.title,
    sourceQuestionId: reference.question.id,
    question: reference.question.question,
    selection: reference.question.selection,
    options: options.map(({ label, text }) => ({ label, text })),
    correctAnswers: options
      .filter(({ sourceKey }) => reference.question.correct_answer.includes(sourceKey))
      .map(({ label }) => label),
  }
}

export function generatePrintVariants(
  tests: PrintSourceTest[],
  settings: PrintGenerationSettings,
  random: () => number = Math.random
): PrintVariant[] {
  if (tests.length === 0) throw new Error('Выберите хотя бы один тест.')
  if (tests.some((test) => test.questions.length === 0)) {
    throw new Error('В выбранном опубликованном тесте нет вопросов.')
  }
  for (const test of tests) {
    for (const question of test.questions) {
      if (
        question.correct_answer.length === 0 ||
        question.correct_answer.some((answer) =>
          !Object.prototype.hasOwnProperty.call(question.options, answer)
        )
      ) {
        throw new Error(`Вопрос ${question.id} теста «${test.title}» не имеет корректного ключа ответа.`)
      }
    }
  }
  if (new Set(tests.map((test) => test.id)).size !== tests.length) {
    throw new Error('В списке источников есть повторяющиеся тесты.')
  }
  if (!Number.isInteger(settings.variantCount) || settings.variantCount < 1 || settings.variantCount > 100) {
    throw new Error('Количество вариантов должно быть от 1 до 100.')
  }

  const allocation = allocateQuestions(
    tests.map((test) => ({
      id: test.id,
      title: test.title,
      questionCount: test.questions.length,
    })),
    settings.questionCount,
    settings.allocationMode,
    settings.manualPercentages,
    random
  )
  const sharedQuestions = settings.questionSelection === 'shared'
    ? sampleQuestions(tests, allocation, random)
    : null
  const variantNumberWidth = Math.max(2, String(settings.variantCount).length)

  return Array.from({ length: settings.variantCount }, (_, index) => {
    const selectedQuestions = sharedQuestions
      ? [...sharedQuestions]
      : sampleQuestions(tests, allocation, random)
    const orderedQuestions = settings.questionOrder === 'shuffle'
      ? shuffle(selectedQuestions, random)
      : selectedQuestions.sort(compareSourceOrder)

    return {
      code: `V${String(index + 1).padStart(variantNumberWidth, '0')}`,
      questions: orderedQuestions.map((reference) =>
        prepareQuestion(reference, settings.answerOrder, random)
      ),
      sourceStats: tests.map((test) => {
        const selectedCount = allocation.get(test.id) ?? 0
        return {
          testId: test.id,
          title: test.title,
          selectedCount,
          availableCount: test.questions.length,
          coveragePercent: test.questions.length === 0
            ? 0
            : selectedCount / test.questions.length * 100,
        }
      }),
    }
  })
}
