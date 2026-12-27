import * as pdfMake from 'pdfmake/build/pdfmake'
import vfsFonts from 'pdfmake/build/vfs_fonts'
import type { Content, CustomTableLayout } from 'pdfmake'
import type { TableCell, TDocumentDefinitions } from 'pdfmake/interfaces'
import type {
  PrintQuestion,
  PrintVariant,
  QuestionSelectionMode,
} from './test-variants'

const POINTS_PER_MM = 72 / 25.4
const PAGE_MARGIN = 10 * POINTS_PER_MM
export const TEST_PDF_PAGE_MARGINS = [
  PAGE_MARGIN,
  PAGE_MARGIN,
  PAGE_MARGIN,
  PAGE_MARGIN,
] as const
const LANDSCAPE_A4_HEIGHT = 595.28
const PAGE_QUESTION_AREA = LANDSCAPE_A4_HEIGHT -
  TEST_PDF_PAGE_MARGINS[1] -
  TEST_PDF_PAGE_MARGINS[3] -
  47
const QUESTION_COLUMN_WIDTH =
  (841.89 - TEST_PDF_PAGE_MARGINS[0] - TEST_PDF_PAGE_MARGINS[2] - 12) / 2
const MIN_QUESTION_FONT_SIZE = 5.5
const MAX_QUESTION_FONT_SIZE = 14
const DEFAULT_QUESTIONS_PER_PAGE = 10
const ESTIMATE_SAFETY_FACTOR = 1.05

export interface NumberedQuestion {
  question: PrintQuestion
  number: number
}

export interface PageQuestions {
  left: NumberedQuestion[]
  right: NumberedQuestion[]
  questionFontSize: number
}

function lineCount(value: string, charactersPerLine: number): number {
  return value.split('\n').reduce(
    (total, line) => total + Math.max(1, Math.ceil(Array.from(line).length / charactersPerLine)),
    0
  )
}

function estimateQuestionHeight(question: PrintQuestion, fontSize: number): number {
  const promptCharactersPerLine = Math.max(
    24,
    Math.floor((QUESTION_COLUMN_WIDTH - 28) / (fontSize * 0.52))
  )
  const optionFontSize = fontSize * 0.95
  const optionCharactersPerLine = Math.max(
    24,
    Math.floor((QUESTION_COLUMN_WIDTH - 28) / (optionFontSize * 0.52))
  )
  const promptHeight =
    lineCount(question.question, promptCharactersPerLine) * fontSize * 1.15
  const instructionHeight = fontSize * 1.6
  const optionsHeight = question.options.reduce(
    (total, option) =>
      total +
      lineCount(`${option.label}. ${option.text}`, optionCharactersPerLine) *
        optionFontSize *
        1.2 +
      2,
    0
  )
  return (20 + promptHeight + instructionHeight + optionsHeight) *
    ESTIMATE_SAFETY_FACTOR
}

function splitQuestionColumns(
  questions: PrintQuestion[],
  fontSize: number
): { left: PrintQuestion[]; right: PrintQuestion[]; height: number } {
  if (questions.length === 1) {
    return {
      left: questions,
      right: [],
      height: estimateQuestionHeight(questions[0], fontSize),
    }
  }

  if (questions.length <= 6) {
    const allLeftHeight = questions.reduce(
      (total, question) => total + estimateQuestionHeight(question, fontSize),
      0
    )
    if (allLeftHeight <= PAGE_QUESTION_AREA) {
      return { left: questions, right: [], height: allLeftHeight }
    }
  }

  let bestSplit = 1
  let bestHeight = Number.POSITIVE_INFINITY
  for (let split = 1; split < questions.length; split += 1) {
    const leftHeight = questions
      .slice(0, split)
      .reduce((total, question) => total + estimateQuestionHeight(question, fontSize), 0)
    const rightHeight = questions
      .slice(split)
      .reduce((total, question) => total + estimateQuestionHeight(question, fontSize), 0)
    const height = Math.max(leftHeight, rightHeight)
    if (height < bestHeight) {
      bestSplit = split
      bestHeight = height
    }
  }

  return {
    left: questions.slice(0, bestSplit),
    right: questions.slice(bestSplit),
    height: bestHeight,
  }
}

function getFittingFontSize(
  questions: PrintQuestion[],
  questionsPerPage: number
): { fontSize: number; left: PrintQuestion[]; right: PrintQuestion[] } | null {
  const preferredFontSize = Math.min(
    MAX_QUESTION_FONT_SIZE,
    Math.max(
      MIN_QUESTION_FONT_SIZE,
      9.5 * Math.sqrt(DEFAULT_QUESTIONS_PER_PAGE / questionsPerPage)
    )
  )
  const preferredLayout = splitQuestionColumns(questions, preferredFontSize)
  if (preferredLayout.height <= PAGE_QUESTION_AREA) {
    return { fontSize: preferredFontSize, ...preferredLayout }
  }

  const minimumLayout = splitQuestionColumns(questions, MIN_QUESTION_FONT_SIZE)
  if (minimumLayout.height > PAGE_QUESTION_AREA) return null

  let lower = MIN_QUESTION_FONT_SIZE
  let upper = preferredFontSize
  for (let iteration = 0; iteration < 16; iteration += 1) {
    const midpoint = (lower + upper) / 2
    if (splitQuestionColumns(questions, midpoint).height <= PAGE_QUESTION_AREA) {
      lower = midpoint
    } else {
      upper = midpoint
    }
  }
  return {
    fontSize: lower,
    ...splitQuestionColumns(questions, lower),
  }
}

export function groupQuestionsIntoPages(
  questions: PrintQuestion[],
  questionsPerPage = DEFAULT_QUESTIONS_PER_PAGE
): PageQuestions[] {
  if (!Number.isInteger(questionsPerPage) || questionsPerPage < 1 || questionsPerPage > 30) {
    throw new Error('Количество вопросов на сторону листа должно быть от 1 до 30.')
  }
  const pages: PageQuestions[] = []
  let nextQuestionIndex = 0

  while (nextQuestionIndex < questions.length) {
    const maxCount = Math.min(
      questionsPerPage,
      questions.length - nextQuestionIndex
    )
    let pageCount = maxCount
    let pageQuestions = questions.slice(nextQuestionIndex, nextQuestionIndex + pageCount)
    let layout = getFittingFontSize(pageQuestions, questionsPerPage)
    while (!layout && pageCount > 1) {
      pageCount -= 1
      pageQuestions = questions.slice(nextQuestionIndex, nextQuestionIndex + pageCount)
      layout = getFittingFontSize(pageQuestions, questionsPerPage)
    }
    if (!layout) {
      throw new Error(
        `Вопрос ${nextQuestionIndex + 1} слишком длинный для одной стороны листа A4. Сократите текст или варианты ответа.`
      )
    }

    pages.push({
      left: layout.left.map((question) => ({
        question,
        number: nextQuestionIndex + pageQuestions.indexOf(question) + 1,
      })),
      right: layout.right.map((question) => ({
        question,
        number: nextQuestionIndex + pageQuestions.indexOf(question) + 1,
      })),
      questionFontSize: layout.fontSize,
    })
    nextQuestionIndex += pageCount
  }

  return pages
}

function questionCell(
  question: PrintQuestion,
  questionNumber: number,
  variantCode: string,
  questionFontSize: number
): TableCell {
  const optionFontSize = questionFontSize * 0.95
  const options: Content[] = question.options.map((option) => ({
    text: [
      { text: `${option.label}. `, bold: true },
      { text: option.text },
    ],
    style: 'option',
    fontSize: optionFontSize,
  }))

  return {
    stack: [
      {
        text: [
          { text: `${variantCode} · ${questionNumber}. `, bold: true },
          { text: question.question },
        ],
        style: 'question',
        fontSize: questionFontSize,
      },
      {
        text: question.selection === 'single'
          ? 'Выберите один правильный ответ.'
          : 'Выберите все правильные ответы.',
        style: 'instruction',
        fontSize: questionFontSize * 0.84,
      },
      ...options,
    ],
    margin: [7, 6, 7, 0],
    verticalAlignment: 'top',
  }
}

function borderedQuestion(question: TableCell): Content {
  return {
    table: {
      widths: ['*'],
      body: [[question]],
      dontBreakRows: true,
    },
    layout: questionTableLayout,
  }
}

const questionTableLayout: CustomTableLayout = {
  hLineWidth: (index) => index === 0 ? 0 : 0.35,
  vLineWidth: () => 0.35,
  hLineColor: () => '#cbd5e1',
  vLineColor: () => '#cbd5e1',
  paddingLeft: () => 2,
  paddingRight: () => 2,
  paddingTop: () => 1,
  paddingBottom: () => 1,
}

function makeDocument(
  subject: string,
  content: Content[],
  title: string
): TDocumentDefinitions {
  return {
    info: { title, subject },
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [...TEST_PDF_PAGE_MARGINS],
    content,
    footer: (currentPage, pageCount) => ({
      text: `Страница ${currentPage} из ${pageCount}`,
      alignment: 'right',
      margin: [TEST_PDF_PAGE_MARGINS[0], 0, TEST_PDF_PAGE_MARGINS[2], 0],
      fontSize: 8,
      color: '#64748b',
    }),
    defaultStyle: {
      font: 'Roboto',
      fontSize: 9,
      color: '#111827',
    },
    styles: {
      pageHeading: { fontSize: 15, bold: true },
      variantCode: { fontSize: 14, bold: true, alignment: 'right' },
      compactPageHeading: { fontSize: 8.5, bold: true, noWrap: true },
      compactVariantCode: { fontSize: 8.5, bold: true, alignment: 'right', noWrap: true },
      compactIdentityLine: { fontSize: 6.5, noWrap: true },
      identityLine: { fontSize: 7, margin: [0, 0, 0, 8], noWrap: true },
      question: { fontSize: 9.5, lineHeight: 1.15 },
      instruction: { fontSize: 8, color: '#475569', margin: [0, 2, 0, 3] },
      option: { fontSize: 9, margin: [0, 1, 0, 1] },
      keyHeading: { fontSize: 12, bold: true },
      keyEntry: { fontSize: 7.5, lineHeight: 1, margin: [2, 2, 2, 2] },
      sectionHeading: { fontSize: 13, bold: true, margin: [0, 10, 0, 6] },
      statGroupHeading: { fontSize: 9, bold: true, margin: [3, 3, 3, 3] },
      stat: { fontSize: 9 },
    },
  }
}

function compactSheetHeader(
  subject: string,
  variantCode: string,
  includeIdentity: boolean,
  pageBreak = false
): Content {
  return {
    columns: includeIdentity
      ? [
          { text: subject, style: 'compactPageHeading', width: '*' },
          {
            text: 'ФИО: ____________________________________    Группа: ______________    Дата: ______________',
            style: 'compactIdentityLine',
            width: 330,
          },
          { text: `Вариант ${variantCode}`, style: 'compactVariantCode', width: 72 },
        ]
      : [
          { text: subject, style: 'compactPageHeading', width: '*' },
          { text: `Вариант ${variantCode}`, style: 'compactVariantCode', width: 72 },
        ],
    columnGap: 8,
    margin: [0, 0, 0, 8],
    ...(pageBreak ? { pageBreak: 'before' as const } : {}),
  } as Content
}

export function createStudentDocument(
  subject: string,
  variants: PrintVariant[],
  questionsPerPage: number
): TDocumentDefinitions {
  const content: Content[] = []
  let pageNumber = 0

  for (const variant of variants) {
    const pages = groupQuestionsIntoPages(variant.questions, questionsPerPage)
    for (const page of pages) {
      content.push(
        compactSheetHeader(subject, variant.code, pageNumber % 2 === 0, pageNumber > 0)
      )
      content.push({
        columns: [
          {
            stack: page.left.map(({ question, number }) =>
              borderedQuestion(
                questionCell(question, number, variant.code, page.questionFontSize)
              )
            ),
          },
          {
            stack: page.right.map(({ question, number }) =>
              borderedQuestion(
                questionCell(question, number, variant.code, page.questionFontSize)
              )
            ),
          },
        ],
        columnGap: 12,
      })
      pageNumber += 1
    }
  }

  return makeDocument(subject, content, `Варианты теста: ${subject}`)
}

export function balanceQuestionCounts(questionCount: number, sideCount: number): number[] {
  if (!Number.isInteger(questionCount) || questionCount < 0) {
    throw new Error('Количество вопросов должно быть неотрицательным целым числом.')
  }
  if (!Number.isInteger(sideCount) || sideCount < 1) {
    throw new Error('Количество сторон должно быть положительным целым числом.')
  }
  const baseCount = Math.floor(questionCount / sideCount)
  const remainder = questionCount % sideCount
  return Array.from({ length: sideCount }, (_, index) => baseCount + (index < remainder ? 1 : 0))
}

export function createStudentDocumentForSheets(
  subject: string,
  variants: PrintVariant[],
  sheetCount: number
): TDocumentDefinitions {
  if (!Number.isInteger(sheetCount) || sheetCount < 1 || sheetCount > 100) {
    throw new Error('Количество листов должно быть от 1 до 100.')
  }
  const content: Content[] = []
  let pageNumber = 0
  const sideCount = sheetCount * 2

  for (const variant of variants) {
    const counts = balanceQuestionCounts(variant.questions.length, sideCount)
    let questionIndex = 0
    for (const count of counts) {
      const pageQuestions = variant.questions.slice(questionIndex, questionIndex + count)
      questionIndex += count
      const density = Math.ceil(variant.questions.length / sideCount)
      const layout = pageQuestions.length === 0
        ? { fontSize: 9.5, left: [], right: [] }
        : getFittingFontSize(pageQuestions, density)
      if (!layout) {
        throw new Error(
          `Вариант ${variant.code}: вопросы не помещаются на стороне листа при ${sheetCount} двусторонних листах. Увеличьте число листов или сократите текст/варианты.`
        )
      }
      content.push(
        compactSheetHeader(subject, variant.code, pageNumber % 2 === 0, pageNumber > 0)
      )
      content.push({
        columns: [
          {
            stack: layout.left.map((question) =>
              borderedQuestion(
                questionCell(question, questionIndex - pageQuestions.length + pageQuestions.indexOf(question) + 1, variant.code, layout.fontSize)
              )
            ),
          },
          {
            stack: layout.right.map((question) =>
              borderedQuestion(
                questionCell(question, questionIndex - pageQuestions.length + pageQuestions.indexOf(question) + 1, variant.code, layout.fontSize)
              )
            ),
          },
        ],
        columnGap: 12,
      })
      pageNumber += 1
    }
  }

  return makeDocument(subject, content, `Варианты теста: ${subject}`)
}

function sourceStatsTable(title: string, stats: PrintVariant['sourceStats']): Content {
  return {
    table: {
      widths: ['*', 70, 70, 70],
      body: [
        [
          { text: title, colSpan: 4, style: 'statGroupHeading', fillColor: '#eaf2ff' },
          '',
          '',
          '',
        ],
        [
          { text: 'Исходный тест', bold: true },
          { text: 'Взято', bold: true },
          { text: 'Всего', bold: true },
          { text: 'Доля', bold: true },
        ],
        ...stats.map((stat) => [
          { text: stat.title, style: 'stat' },
          { text: String(stat.selectedCount), style: 'stat' },
          { text: String(stat.availableCount), style: 'stat' },
          { text: `${stat.coveragePercent.toFixed(1)}%`, style: 'stat' },
        ]),
      ],
      dontBreakRows: true,
    },
    layout: 'lightHorizontalLines',
    margin: [0, 0, 0, 8],
  }
}

function answerKeyDocument(
  subject: string,
  variants: PrintVariant[],
  questionSelection: QuestionSelectionMode
): TDocumentDefinitions {
  const content: Content[] = []
  content.push({
    text: `Ключ ответов · ${subject}`,
    style: 'keyHeading',
    margin: [0, 0, 0, 6],
  })
  content.push({
    table: {
      widths: [42, '*'],
      body: [
        [
          { text: 'Вариант', bold: true },
          { text: 'Ответы по номерам вопросов', bold: true },
        ],
        ...variants.map((variant) => [
          { text: variant.code, style: 'keyEntry' },
          {
            text: variant.questions
              .map((question, index) => `${index + 1}. ${question.correctAnswers.join(', ') || '—'}`)
              .join('   '),
            style: 'keyEntry',
          },
        ]),
      ],
      dontBreakRows: true,
    },
    layout: 'lightHorizontalLines',
  })

  content.push({
    text: 'Статистика по источникам',
    style: 'sectionHeading',
    pageBreak: 'before',
  })
  if (questionSelection === 'shared') {
    const firstCode = variants[0].code
    const lastCode = variants[variants.length - 1].code
    const variantRange = firstCode === lastCode ? firstCode : `${firstCode}–${lastCode}`
    content.push(sourceStatsTable(
      `Общая статистика · варианты ${variantRange}`,
      variants[0].sourceStats
    ))
  } else {
    for (const variant of variants) {
      content.push(sourceStatsTable(`Статистика · вариант ${variant.code}`, variant.sourceStats))
    }
  }

  return makeDocument(subject, content, `Ключ ответов: ${subject}`)
}

function filenamePart(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .replace(/[^\p{L}\p{N}-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'subject'
}

export interface TestPdfFiles {
  student: Blob
  answerKey: Blob
  studentFileName: string
  answerKeyFileName: string
}

interface CallbackPdfDocument {
  getBlob(callback: (blob: Blob) => void): void
}

function createPdfBlob(document: TDocumentDefinitions): Promise<Blob> {
  const pdf = pdfMake.createPdf(document) as unknown as CallbackPdfDocument
  return new Promise((resolve, reject) => {
    try {
      pdf.getBlob(resolve)
    } catch (error) {
      reject(error)
    }
  })
}

export async function createTestPdfFiles(
  subject: string,
  variants: PrintVariant[],
  questionSelection: QuestionSelectionMode,
  questionsPerPageOrSheets = DEFAULT_QUESTIONS_PER_PAGE,
  layoutMode: 'density' | 'sheets' = 'density'
): Promise<TestPdfFiles> {
  if (variants.length === 0) throw new Error('Нет вариантов для создания PDF.')
  if (
    layoutMode === 'density' &&
    (!Number.isInteger(questionsPerPageOrSheets) ||
      questionsPerPageOrSheets < 1 ||
      questionsPerPageOrSheets > 30)
  ) {
    throw new Error('Количество вопросов на сторону листа должно быть от 1 до 30.')
  }
  pdfMake.addVirtualFileSystem(vfsFonts)
  pdfMake.addFonts({
    Roboto: {
      normal: 'Roboto-Regular.ttf',
      bold: 'Roboto-Medium.ttf',
      italics: 'Roboto-Italic.ttf',
      bolditalics: 'Roboto-MediumItalic.ttf',
    },
  })

  const student = await createPdfBlob(
    layoutMode === 'sheets'
      ? createStudentDocumentForSheets(subject, variants, questionsPerPageOrSheets)
      : createStudentDocument(subject, variants, questionsPerPageOrSheets)
  )
  const answerKey = await createPdfBlob(
    answerKeyDocument(subject, variants, questionSelection)
  )
  const safeSubject = filenamePart(subject)

  return {
    student,
    answerKey,
    studentFileName: `test-variants-${safeSubject}.pdf`,
    answerKeyFileName: `test-answer-key-${safeSubject}.pdf`,
  }
}
