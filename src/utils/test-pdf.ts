import * as pdfMake from 'pdfmake/build/pdfmake'
import vfsFonts from 'pdfmake/build/vfs_fonts'
import type { Content, CustomTableLayout } from 'pdfmake'
import type { TableCell, TDocumentDefinitions } from 'pdfmake/interfaces'
import type { PrintQuestion, PrintVariant } from './test-variants'

const PAGE_BODY_HEIGHT = 440

interface PageQuestions {
  questions: PrintQuestion[]
  firstQuestionNumber: number
}

function lineCount(value: string, charactersPerLine: number): number {
  return value.split('\n').reduce(
    (total, line) => total + Math.max(1, Math.ceil(Array.from(line).length / charactersPerLine)),
    0
  )
}

function estimateQuestionHeight(question: PrintQuestion): number {
  const promptHeight = lineCount(question.question, 70) * 12
  const optionsHeight = question.options.reduce(
    (total, option) => total + lineCount(`${option.label}. ${option.text}`, 64) * 11,
    0
  )
  return 36 + promptHeight + optionsHeight
}

function groupQuestionsIntoPages(questions: PrintQuestion[]): PageQuestions[] {
  const pages: PageQuestions[] = []
  let pageQuestions: PrintQuestion[] = []
  let pageHeight = 0
  let firstQuestionNumber = 1

  for (let index = 0; index < questions.length; index += 2) {
    const rowQuestions = questions.slice(index, index + 2)
    const rowHeight = Math.max(...rowQuestions.map(estimateQuestionHeight)) + 12
    if (rowHeight > PAGE_BODY_HEIGHT) {
      throw new Error(
        `Вопрос ${index + 1} слишком длинный для одной колонки A4. Сократите текст или варианты ответа.`
      )
    }
    if (pageQuestions.length > 0 && pageHeight + rowHeight > PAGE_BODY_HEIGHT) {
      pages.push({ questions: pageQuestions, firstQuestionNumber })
      pageQuestions = []
      pageHeight = 0
      firstQuestionNumber = index + 1
    }
    pageQuestions.push(...rowQuestions)
    pageHeight += rowHeight
  }

  if (pageQuestions.length > 0) pages.push({ questions: pageQuestions, firstQuestionNumber })
  return pages
}

function questionCell(
  question: PrintQuestion,
  questionNumber: number,
  variantCode: string
): TableCell {
  const options: Content[] = question.options.map((option) => ({
    text: [
      { text: `${option.label}. `, bold: true },
      { text: option.text },
    ],
    style: 'option',
  }))

  return {
    stack: [
      {
        text: [
          { text: `${variantCode} · ${questionNumber}. `, bold: true },
          { text: question.question },
        ],
        style: 'question',
      },
      {
        text: question.selection === 'single'
          ? 'Выберите один правильный ответ.'
          : 'Выберите все правильные ответы.',
        style: 'instruction',
      },
      ...options,
    ],
    margin: [7, 6, 7, 6],
    verticalAlignment: 'top',
  }
}

function answerCell(question: PrintQuestion, questionNumber: number): TableCell {
  return {
    stack: [
      {
        text: [
          { text: `${questionNumber}. `, bold: true },
          { text: question.correctAnswers.join(', ') || 'Нет ключа' },
        ],
        style: 'answer',
      },
    ],
    margin: [7, 6, 7, 6],
    verticalAlignment: 'top',
  }
}

function questionRows(
  questions: PrintQuestion[],
  render: (question: PrintQuestion, number: number) => TableCell,
  firstQuestionNumber = 1
): TableCell[][] {
  const rows: TableCell[][] = []
  for (let index = 0; index < questions.length; index += 2) {
    const left = questions[index]
    const right = questions[index + 1]
    if (!left) continue
    rows.push([
      render(left, firstQuestionNumber + index),
      right ? render(right, firstQuestionNumber + index + 1) : '',
    ])
  }
  return rows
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
    pageMargins: [28, 38, 28, 34],
    content,
    footer: (currentPage, pageCount) => ({
      text: `Страница ${currentPage} из ${pageCount}`,
      alignment: 'right',
      margin: [28, 0, 28, 10],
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
      identityLine: { fontSize: 9, margin: [0, 0, 0, 8] },
      question: { fontSize: 9.5, lineHeight: 1.15 },
      instruction: { fontSize: 8, color: '#475569', margin: [0, 2, 0, 3] },
      option: { fontSize: 9, margin: [0, 1, 0, 1] },
      answer: { fontSize: 10 },
      sectionHeading: { fontSize: 13, bold: true, margin: [0, 10, 0, 6] },
      stat: { fontSize: 9 },
    },
  }
}

function studentDocument(subject: string, variants: PrintVariant[]): TDocumentDefinitions {
  const content: Content[] = []
  let pageNumber = 0

  for (const variant of variants) {
    const pages = groupQuestionsIntoPages(variant.questions)
    for (const page of pages) {
      content.push({
        columns: [
          { text: subject, style: 'pageHeading' },
          { text: `Вариант ${variant.code}`, style: 'variantCode' },
        ],
        margin: [0, 0, 0, 8],
        ...(pageNumber > 0 ? { pageBreak: 'before' as const } : {}),
      })
      if (pageNumber === 0) {
        content.push({
          text: 'ФИО: ____________________________________    Группа: ______________    Дата: ______________',
          style: 'identityLine',
        })
      }
      content.push({
        table: {
          widths: ['*', '*'],
          body: questionRows(
            page.questions,
            (question, number) => questionCell(question, number, variant.code),
            page.firstQuestionNumber
          ),
          dontBreakRows: true,
        },
        layout: questionTableLayout,
      })
      pageNumber += 1
    }
  }

  return makeDocument(subject, content, `Варианты теста: ${subject}`)
}

function answerKeyDocument(subject: string, variants: PrintVariant[]): TDocumentDefinitions {
  const content: Content[] = []
  let pageNumber = 0

  for (const variant of variants) {
    const pages = groupQuestionsIntoPages(variant.questions)
    for (const page of pages) {
      content.push({
        columns: [
          { text: `Ключ ответов · ${subject}`, style: 'pageHeading' },
          { text: `Вариант ${variant.code}`, style: 'variantCode' },
        ],
        margin: [0, 0, 0, 10],
        ...(pageNumber > 0 ? { pageBreak: 'before' as const } : {}),
      })
      content.push({
        table: {
          widths: ['*', '*'],
          body: questionRows(page.questions, answerCell, page.firstQuestionNumber),
          dontBreakRows: true,
        },
        layout: questionTableLayout,
      })
      pageNumber += 1
    }
  }

  content.push({
    text: 'Статистика по источникам',
    style: 'sectionHeading',
    pageBreak: 'before',
  })
  content.push({
    table: {
      headerRows: 1,
      widths: [56, '*', 70, 70, 70],
      body: [
        [
          { text: 'Вариант', bold: true },
          { text: 'Исходный тест', bold: true },
          { text: 'Взято', bold: true },
          { text: 'Всего', bold: true },
          { text: 'Доля', bold: true },
        ],
        ...variants.flatMap((variant) =>
          variant.sourceStats.map((stat) => [
            { text: variant.code, style: 'stat' },
            { text: stat.title, style: 'stat' },
            { text: String(stat.selectedCount), style: 'stat' },
            { text: String(stat.availableCount), style: 'stat' },
            { text: `${stat.coveragePercent.toFixed(1)}%`, style: 'stat' },
          ])
        ),
      ],
      dontBreakRows: true,
    },
    layout: 'lightHorizontalLines',
  })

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
  variants: PrintVariant[]
): Promise<TestPdfFiles> {
  if (variants.length === 0) throw new Error('Нет вариантов для создания PDF.')
  pdfMake.addVirtualFileSystem(vfsFonts)
  pdfMake.addFonts({
    Roboto: {
      normal: 'Roboto-Regular.ttf',
      bold: 'Roboto-Medium.ttf',
      italics: 'Roboto-Italic.ttf',
      bolditalics: 'Roboto-MediumItalic.ttf',
    },
  })

  const student = await createPdfBlob(studentDocument(subject, variants))
  const answerKey = await createPdfBlob(answerKeyDocument(subject, variants))
  const safeSubject = filenamePart(subject)

  return {
    student,
    answerKey,
    studentFileName: `test-variants-${safeSubject}.pdf`,
    answerKeyFileName: `test-answer-key-${safeSubject}.pdf`,
  }
}
