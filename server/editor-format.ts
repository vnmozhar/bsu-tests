import type { LegacyQuestion } from './legacy-tests.js'

export interface EditorTestDefinition {
  testId?: string
  subject: string
  title: string
  questions: LegacyQuestion[]
}

export interface EditorTestPackage {
  format: 'quiz-portal-tests'
  schemaVersion: 1
  testBankId?: string
  tests: EditorTestDefinition[]
}

const MAX_TESTS_PER_IMPORT = 100
const MAX_QUESTIONS_PER_TEST = 500
const MAX_TOTAL_QUESTIONS = 5_000
const LEGACY_CSV_HEADERS = [
  'testBankId',
  'testId',
  'subject',
  'title',
  'questionId',
  'question',
  'selection',
  'options_json',
  'correct_answer_json',
  'explanation',
]
const CSV_HEADERS = [
  ...LEGACY_CSV_HEADERS,
  'question_type',
  'dropdowns_json',
  'cloze_json',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateQuestions(
  value: unknown,
  path: string,
  allowEmpty: boolean
): LegacyQuestion[] {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) {
    throw new Error(`${path}: expected ${allowEmpty ? 'an array' : 'a non-empty array'} of questions.`)
  }
  if (value.length > MAX_QUESTIONS_PER_TEST) {
    throw new Error(`${path}: a test cannot contain more than ${MAX_QUESTIONS_PER_TEST} questions.`)
  }

  const ids = new Set<number>()
  return value.map((item, index) => {
    const location = `${path}[${index}]`
    if (
      !isRecord(item) ||
      !Number.isSafeInteger(item.id) ||
      (item.id as number) < 1 ||
      typeof item.question !== 'string' ||
      !item.question.trim() ||
      item.question.length > 10_000 ||
      !['single', 'multiple'].includes(String(item.selection)) ||
      !isRecord(item.options) ||
      !Array.isArray(item.correct_answer) ||
      typeof item.explanation !== 'string' ||
      item.explanation.length > 10_000
    ) {
      throw new Error(`${location}: unsupported question structure.`)
    }

    const id = item.id as number
    if (ids.has(id)) throw new Error(`${location}: duplicate question ID ${id}.`)
    ids.add(id)

    const optionEntries = Object.entries(item.options)
    if (
      optionEntries.length < 2 ||
      optionEntries.length > 26 ||
      optionEntries.some(
        ([key, text]) =>
          !/^[A-Za-z0-9_-]{1,20}$/.test(key) ||
          typeof text !== 'string' ||
          !text.trim() ||
          text.length > 5_000
      )
    ) {
      throw new Error(`${location}: expected 2-26 valid options with short keys.`)
    }

    const type = item.type === undefined ? 'multiple_choice' : item.type
    if (type !== 'multiple_choice' && type !== 'dropdown_group' && type !== 'cloze') {
      throw new Error(`${location}: unsupported question type.`)
    }

    let dropdowns: LegacyQuestion['dropdowns']
    let cloze: LegacyQuestion['cloze']
    if (type === 'dropdown_group') {
      if (!Array.isArray(item.dropdowns) || item.dropdowns.length < 2 || item.dropdowns.length > 26) {
        throw new Error(`${location}: dropdown_group needs 2-26 subquestions.`)
      }
      const dropdownIds = new Set<string>()
      dropdowns = item.dropdowns.map((dropdown, dropdownIndex) => {
        if (!isRecord(dropdown)) {
          throw new Error(`${location}: dropdown subquestion ${dropdownIndex + 1} must be an object.`)
        }
        if (typeof dropdown.id !== 'string' || !dropdown.id) {
          throw new Error(`${location}: dropdown subquestion ${dropdownIndex + 1} has no valid id.`)
        }
        if (typeof dropdown.prompt !== 'string' || !dropdown.prompt.trim()) {
          throw new Error(`${location}: dropdown subquestion ${dropdownIndex + 1} has no prompt.`)
        }
        if (!Array.isArray(dropdown.optionKeys) || dropdown.optionKeys.length < 1) {
          throw new Error(`${location}: dropdown subquestion ${dropdownIndex + 1} needs at least 1 option.`)
        }
        if (
          dropdown.optionKeys.some(
            (key) => typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(item.options, key)
          )
        ) {
          throw new Error(`${location}: dropdown subquestion ${dropdownIndex + 1} references an unknown option.`)
        }
        if (dropdownIds.has(dropdown.id)) {
          throw new Error(`${location}: dropdown subquestion IDs must be unique.`)
        }
        dropdownIds.add(dropdown.id)
        return {
          id: dropdown.id,
          prompt: dropdown.prompt,
          optionKeys: dropdown.optionKeys as string[],
        }
      })
      if (
        item.correct_answer.length !== dropdowns.length ||
        item.correct_answer.some((answer) => typeof answer !== 'string' || !Object.prototype.hasOwnProperty.call(item.options, answer))
      ) {
        throw new Error(`${location}: dropdown correct answers must match subquestions and option keys.`)
      }
      if (
        dropdowns.some(
          (dropdown, dropdownIndex) =>
            !dropdown.optionKeys.includes((item.correct_answer as unknown[])[dropdownIndex] as string)
        )
      ) {
        throw new Error(`${location}: dropdown correct answers must belong to their subquestion options.`)
      }
    } else if (type === 'cloze') {
      const clozeInput = item.cloze
      if (!isRecord(clozeInput)) {
        throw new Error(`${location}: cloze needs source text.`)
      }
      const clozeText = clozeInput.text
      if (typeof clozeText !== 'string' || !clozeText.trim()) {
        throw new Error(`${location}: cloze needs source text.`)
      }
      if (!Array.isArray(clozeInput.blanks) || clozeInput.blanks.length < 1 || clozeInput.blanks.length > 26) {
        throw new Error(`${location}: cloze needs 1-26 blanks.`)
      }
      const blankIds = new Set<string>()
      const sortedBlanks = [...clozeInput.blanks].sort((a, b) => (
        isRecord(a) && isRecord(b) && typeof a.start === 'number' && typeof b.start === 'number'
          ? a.start - b.start
          : 0
      ))
      let previousEnd = -1
      cloze = {
        text: clozeText,
        blanks: sortedBlanks.map((blank, blankIndex) => {
          if (
            !isRecord(blank) ||
            typeof blank.id !== 'string' ||
            !blank.id ||
            typeof blank.start !== 'number' ||
            typeof blank.end !== 'number' ||
            blank.start < 0 ||
            blank.end <= blank.start ||
            blank.end > clozeText.length ||
            blank.start < previousEnd ||
            !Array.isArray(blank.optionKeys) ||
            blank.optionKeys.length < 1 ||
            blank.optionKeys.some((key) => typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(item.options, key))
          ) {
            throw new Error(`${location}: invalid cloze blank ${blankIndex + 1}.`)
          }
          if (blankIds.has(blank.id)) throw new Error(`${location}: cloze blank IDs must be unique.`)
          blankIds.add(blank.id)
          previousEnd = blank.end
          return {
            id: blank.id,
            start: blank.start,
            end: blank.end,
            optionKeys: blank.optionKeys as string[],
          }
        }),
      }
      if (
        item.correct_answer.length !== cloze.blanks.length ||
        cloze.blanks.some((blank, blankIndex) =>
          typeof (item.correct_answer as unknown[])[blankIndex] !== 'string' ||
          !blank.optionKeys.includes((item.correct_answer as string[])[blankIndex])
        )
      ) {
        throw new Error(`${location}: cloze correct answers must match blanks and their options.`)
      }
    } else {
      if (item.selection === 'single' && item.correct_answer.length > 1) {
        throw new Error(`${location}: a single-select question has multiple correct answers.`)
      }
      if (
        new Set(item.correct_answer).size !== item.correct_answer.length ||
        item.correct_answer.some(
          (answer) =>
            typeof answer !== 'string' ||
            !Object.prototype.hasOwnProperty.call(item.options, answer)
        )
      ) {
        throw new Error(`${location}: answer keys must reference unique option keys.`)
      }
    }

    return {
      id,
      question: item.question,
      selection: item.selection as LegacyQuestion['selection'],
      options: Object.fromEntries(optionEntries) as Record<string, string>,
      correct_answer: item.correct_answer as string[],
      explanation: item.explanation,
      type: type as LegacyQuestion['type'],
      ...(dropdowns ? { dropdowns } : {}),
      ...(cloze ? { cloze } : {}),
    }
  })
}

export function validateEditorTestPackage(
  value: unknown,
  allowEmptyQuestions = false
): EditorTestPackage {
  if (
    !isRecord(value) ||
    value.format !== 'quiz-portal-tests' ||
    value.schemaVersion !== 1 ||
    !Array.isArray(value.tests) ||
    value.tests.length === 0 ||
    value.tests.length > MAX_TESTS_PER_IMPORT
  ) {
    throw new Error('Expected quiz-portal-tests package with schemaVersion 1 and 1-100 tests.')
  }

  const totalQuestions = value.tests.reduce(
    (total, test) =>
      total +
      (isRecord(test) && Array.isArray(test.questions) ? test.questions.length : 0),
    0
  )
  if (totalQuestions > MAX_TOTAL_QUESTIONS) {
    throw new Error(`An import cannot contain more than ${MAX_TOTAL_QUESTIONS} questions.`)
  }

  const tests = value.tests.map((item, index): EditorTestDefinition => {
    const location = `tests[${index}]`
    if (
      !isRecord(item) ||
      typeof item.subject !== 'string' ||
      !item.subject.trim() ||
      item.subject.trim().length > 120 ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      item.title.trim().length > 160 ||
      (item.testId !== undefined &&
        (typeof item.testId !== 'string' || item.testId.length > 100))
    ) {
      throw new Error(`${location}: subject/title are required and testId must be a short string.`)
    }
    return {
      ...(typeof item.testId === 'string' ? { testId: item.testId } : {}),
      subject: item.subject.trim(),
      title: item.title.trim(),
      questions: validateQuestions(item.questions, `${location}.questions`, allowEmptyQuestions),
    }
  })

  const ids = tests.flatMap((test) => (test.testId ? [test.testId] : []))
  if (new Set(ids).size !== ids.length) {
    throw new Error('A package cannot contain duplicate testId values.')
  }

  if (value.testBankId !== undefined && typeof value.testBankId !== 'string') {
    throw new Error('testBankId must be a string when provided.')
  }

  return {
    format: 'quiz-portal-tests',
    schemaVersion: 1,
    ...(typeof value.testBankId === 'string' ? { testBankId: value.testBankId } : {}),
    tests,
  }
}

function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index]
    if (quoted) {
      if (character === '"') {
        if (csv[index + 1] === '"') {
          cell += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        cell += character
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true
    } else if (character === ',') {
      row.push(cell)
      cell = ''
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && csv[index + 1] === '\n') index += 1
      row.push(cell)
      if (row.some((value) => value.length > 0)) rows.push(row)
      row = []
      cell = ''
    } else {
      cell += character
    }
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field.')
  row.push(cell)
  if (row.some((value) => value.length > 0)) rows.push(row)
  return rows
}

export function parseEditorCsv(csv: string): EditorTestPackage {
  const rows = parseCsvRows(csv.replace(/^\uFEFF/, ''))
  const header = rows.shift()
  const headers = header?.length === CSV_HEADERS.length &&
    header.every((value, index) => value === CSV_HEADERS[index])
    ? CSV_HEADERS
    : header?.length === LEGACY_CSV_HEADERS.length &&
        header.every((value, index) => value === LEGACY_CSV_HEADERS[index])
      ? LEGACY_CSV_HEADERS
      : null
  if (!header || !headers) {
    throw new Error(
      `CSV header must be: ${CSV_HEADERS.join(',')} (or the previous header without question_type, dropdowns_json, and cloze_json).`
    )
  }
  const hasQuestionTypeFields = headers === CSV_HEADERS

  const grouped = new Map<string, {
    testId?: string
    subject: string
    title: string
    questions: Array<Record<string, unknown>>
  }>()
  let testBankId: string | undefined
  for (const [index, row] of rows.entries()) {
    if (row.length !== headers.length) {
      throw new Error(`CSV row ${index + 2} has ${row.length} columns; expected ${headers.length}.`)
    }
    const [
      rowTestBankId,
      testId,
      subject,
      title,
      questionId,
      question,
      selection,
      optionsJson,
      answersJson,
      explanation,
      questionType,
      dropdownsJson,
      clozeJson,
    ] = row
    if (rowTestBankId?.trim()) {
      if (testBankId && testBankId !== rowTestBankId.trim()) {
        throw new Error('CSV cannot contain tests from different test banks.')
      }
      testBankId = rowTestBankId.trim()
    }
    if (!subject?.trim() || !title?.trim()) {
      throw new Error(`CSV row ${index + 2} must include subject and title.`)
    }

    const key = testId?.trim() || `${subject.trim()}\0${title.trim()}`
    let test = grouped.get(key)
    if (!test) {
      test = {
        ...(testId?.trim() ? { testId: testId.trim() } : {}),
        subject: subject.trim(),
        title: title.trim(),
        questions: [],
      }
      grouped.set(key, test)
    } else if (test.subject !== subject.trim() || test.title !== title.trim()) {
      throw new Error(`CSV row ${index + 2} changes the subject/title for a testId.`)
    }

    let options: unknown
    let correctAnswer: unknown
    try {
      options = JSON.parse(optionsJson ?? '')
      correctAnswer = JSON.parse(answersJson ?? '')
    } catch {
      throw new Error(`CSV row ${index + 2} has invalid options_json or correct_answer_json.`)
    }
    let dropdowns: unknown
    let cloze: unknown
    if (hasQuestionTypeFields) {
      try {
        if (dropdownsJson?.trim()) dropdowns = JSON.parse(dropdownsJson)
        if (clozeJson?.trim()) cloze = JSON.parse(clozeJson)
      } catch {
        throw new Error(`CSV row ${index + 2} has invalid dropdowns_json or cloze_json.`)
      }
    }
    const parsedId = Number(questionId)
    if (!Number.isSafeInteger(parsedId)) {
      throw new Error(`CSV row ${index + 2} questionId must be an integer.`)
    }
    test.questions.push({
      id: parsedId,
      question: question ?? '',
      selection,
      options,
      correct_answer: correctAnswer,
      explanation: explanation ?? '',
      ...(questionType?.trim() ? { type: questionType.trim() } : {}),
      ...(dropdowns !== undefined ? { dropdowns } : {}),
      ...(cloze !== undefined ? { cloze } : {}),
    })
  }

  return validateEditorTestPackage({
    format: 'quiz-portal-tests',
    schemaVersion: 1,
    ...(testBankId ? { testBankId } : {}),
    tests: [...grouped.values()],
  })
}

function quoteCsvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`
}

export function editorPackageToCsv(testPackage: EditorTestPackage): string {
  const rows = [CSV_HEADERS.join(',')]
  for (const test of testPackage.tests) {
    for (const question of test.questions) {
      rows.push(
        [
          testPackage.testBankId ?? '',
          test.testId ?? '',
          test.subject,
          test.title,
          String(question.id),
          question.question,
          question.selection,
          JSON.stringify(question.options),
          JSON.stringify(question.correct_answer),
          question.explanation,
          question.type ?? 'multiple_choice',
          question.dropdowns ? JSON.stringify(question.dropdowns) : '',
          question.cloze ? JSON.stringify(question.cloze) : '',
        ]
          .map(quoteCsvCell)
          .join(',')
      )
    }
  }
  return `${rows.join('\r\n')}\r\n`
}
