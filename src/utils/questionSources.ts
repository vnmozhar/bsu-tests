import type { QuestionSource, QuestionSourceOption } from '../types'

export function getQuestionSourceOptions(
  sources: QuestionSource[]
): QuestionSourceOption[] {
  const subjects = sources.filter((source) => source.subjectId && !source.testId)
  const testsBySubject = new Map<string, QuestionSource[]>()

  for (const source of sources) {
    if (!source.subjectId || !source.testId) continue
    const tests = testsBySubject.get(source.subjectId) ?? []
    tests.push(source)
    testsBySubject.set(source.subjectId, tests)
  }

  return [
    ...sources
      .filter((source) => source.key === 'all')
      .map((source) => ({
        value: source.key,
        title: `${source.label} (${source.count})`,
      })),
    ...subjects.map((subject) => ({
      value: subject.key,
      title: `${subject.label} — все темы (${subject.count})`,
      children: (testsBySubject.get(subject.subjectId ?? '') ?? []).map((test) => ({
        value: test.key,
        title: `${test.label} (${test.count})`,
      })),
    })),
  ]
}
