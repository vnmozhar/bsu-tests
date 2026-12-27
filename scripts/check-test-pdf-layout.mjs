import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)
const pdfMake = require('pdfmake/build/pdfmake.js')
pdfMake.addVirtualFileSystem(require('pdfmake/build/vfs_fonts.js'))
pdfMake.addFonts({
  Roboto: {
    normal: 'Roboto-Regular.ttf',
    bold: 'Roboto-Medium.ttf',
    italics: 'Roboto-Italic.ttf',
    bolditalics: 'Roboto-MediumItalic.ttf',
  },
})

const server = await createServer({
  configFile: './vite.config.ts',
  server: { middlewareMode: true },
  appType: 'custom',
})

try {
  const {
    balanceQuestionCounts,
    createStudentDocument,
    createStudentDocumentForSheets,
    groupQuestionsIntoPages,
    TEST_PDF_PAGE_MARGINS,
  } =
    await server.ssrLoadModule('/src/utils/test-pdf.ts')

  assert.deepEqual(balanceQuestionCounts(22, 4), [6, 6, 5, 5])
  assert.deepEqual(balanceQuestionCounts(3, 4), [1, 1, 1, 0])
  assert.throws(() => balanceQuestionCounts(22, 0), /положительным/)

  const questions = Array.from({ length: 20 }, (_, index) => ({
    sourceTestId: 'test',
    sourceTestTitle: 'Test',
    sourceQuestionId: index + 1,
    question: `Вопрос ${index + 1}`,
    selection: 'single',
    options: [
      { label: 'A', text: 'Короткий ответ A' },
      { label: 'B', text: 'Короткий ответ B' },
    ],
    correctAnswers: ['A'],
  }))

  assert.ok(TEST_PDF_PAGE_MARGINS.every(
    (margin) => Math.abs(margin - (10 * 72 / 25.4)) < 0.000001
  ))

  const defaultDensity = groupQuestionsIntoPages(questions)
  assert.equal(defaultDensity.length, 2)
  assert.deepEqual(defaultDensity.map((page) => page.left.length + page.right.length), [10, 10])
  assert.deepEqual(
    defaultDensity.flatMap((page) => [...page.left, ...page.right].map(({ number }) => number)),
    Array.from({ length: 20 }, (_, index) => index + 1)
  )

  const denserPages = groupQuestionsIntoPages(questions, 5)
  assert.equal(denserPages.length, 4)
  assert.ok(denserPages.every((page) => page.questionFontSize > defaultDensity[0].questionFontSize))
  assert.throws(() => groupQuestionsIntoPages(questions, 0), /от 1 до 30/)
  assert.throws(() => groupQuestionsIntoPages(questions, 31), /от 1 до 30/)

  const renderPageCount = async (pdfDocument) => {
    const pdf = await new Promise((resolve) =>
      pdfMake.createPdf(pdfDocument).getBuffer(resolve)
    )
    return (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length
  }
  const shortVariant = { code: 'V01', questions, sourceStats: [] }
  const defaultDocument = createStudentDocument('Demo', [shortVariant], 10)
  assert.deepEqual(defaultDocument.pageMargins, TEST_PDF_PAGE_MARGINS)
  assert.equal(await renderPageCount(defaultDocument), 2)
  assert.equal(
    await renderPageCount(createStudentDocument('Demo', [shortVariant], 5)),
    4
  )
  assert.equal(
    await renderPageCount(createStudentDocumentForSheets('Demo', [shortVariant], 1)),
    2
  )

  const longQuestions = questions.slice(0, 12).map((question) => ({
    ...question,
    question: `${question.question} ${'длинный текст '.repeat(90)}`,
  }))
  const adaptedPages = groupQuestionsIntoPages(longQuestions, 10)
  assert.ok(adaptedPages.every((page) => page.left.length + page.right.length <= 10))
  assert.ok(adaptedPages.length >= 2)
  assert.ok(adaptedPages.some(
    (page) => page.questionFontSize < defaultDensity[0].questionFontSize
  ))
  assert.equal(
    await renderPageCount(createStudentDocument(
      'Demo',
      [{ code: 'V01', questions: longQuestions, sourceStats: [] }],
      10
    )),
    adaptedPages.length
  )

  assert.throws(
    () => groupQuestionsIntoPages([{ ...questions[0], question: 'длинный текст '.repeat(3000) }]),
    /слишком длинный/
  )

  console.log('PDF margins, question density, and font-fitting layout: OK')
} finally {
  await server.close()
}
