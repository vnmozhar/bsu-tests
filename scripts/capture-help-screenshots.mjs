import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const portalUrl = process.env.HELP_PORTAL_URL ?? 'http://127.0.0.1:5173/'
const storageStateFile = process.env.HELP_STORAGE_STATE_FILE
const url = new URL(portalUrl)
if (
  !['localhost', '127.0.0.1'].includes(url.hostname) ||
  !['http:', 'https:'].includes(url.protocol)
) {
  console.error('Снимки справки можно создавать только с локального портала.')
  process.exit(1)
}

const screenshotDirectory = 'public/help/screenshots'
const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 900 },
]

const demoQuestion = {
  testId: 'demo-test',
  id: 1,
  question: 'Какой пример показывает безопасную работу с паролем?',
  selection: 'single',
  options: {
    A: 'Использовать уникальный длинный пароль',
    B: 'Передавать пароль в общем чате',
    C: 'Повторно использовать пароль везде',
  },
  type: 'multiple_choice',
}
const demoReview = {
  ...demoQuestion,
  answer: ['A'],
  correctAnswer: ['A'],
  isCorrect: true,
  explanation: 'Для каждого сервиса используйте отдельный надежный пароль.',
}
const demoEditorQuestion = {
  ...demoQuestion,
  correct_answer: ['A'],
  explanation: 'Для каждого сервиса используйте отдельный надежный пароль.',
}
const demoTest = {
  id: 'demo-test',
  tenantId: 'demo-org',
  author: 'Демо-редактор',
  subject: 'Демонстрационный предмет',
  title: 'Демонстрационный тест',
  status: 'published',
  questionCount: 2,
  hasDraft: true,
  hasAttempts: true,
  version: 2,
  updatedAt: '2026-01-15T12:00:00.000Z',
  questions: [
    demoEditorQuestion,
    {
      id: 2,
      question: 'Выберите верное продолжение.',
      selection: 'single',
      options: { A: 'Первый пример', B: 'Второй пример' },
      correct_answer: ['B'],
      explanation: 'Пример пояснения к ответу.',
    },
  ],
}

await mkdir(screenshotDirectory, { recursive: true })

const browser = await chromium.launch({ headless: Boolean(storageStateFile) })
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: 1,
  ...(storageStateFile ? { storageState: storageStateFile } : {}),
})
const page = await context.newPage()
const fulfillJson = (route, body) => route.fulfill({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
})

await context.route('**/api/catalog', (route) => fulfillJson(route, {
  status: 'ok',
  sources: [
    { key: 'all', label: 'Все вопросы', count: 2 },
    {
      key: 'demo-subject',
      label: 'Демонстрационный предмет',
      count: 2,
      subjectId: 'demo-subject',
    },
    {
      key: 'demo-test',
      label: 'Демонстрационный тест',
      count: 2,
      subjectId: 'demo-subject',
      testId: 'demo-test',
    },
  ],
}))
await context.route('**/api/learning/start', (route) => fulfillJson(route, {
  status: 'ok',
  sessionId: 'demo-learning-session',
  questions: [demoQuestion],
}))
await context.route('**/api/answer', (route) => fulfillJson(route, {
  status: 'ok',
  review: demoReview,
}))
await context.route('**/api/attempts/start', (route) => fulfillJson(route, {
  status: 'ok',
  attemptId: 'demo-attempt',
  questions: [demoQuestion],
}))
await context.route('**/api/attempts/submit', (route) => fulfillJson(route, {
  status: 'ok',
  result: { correct: 1, total: 1, percent: 100 },
  questions: [demoReview],
}))
await context.route('**/api/attempts/abandon', (route) => fulfillJson(route, { status: 'ok' }))
await context.route('**/api/question-feedback', (route) => fulfillJson(route, {
  status: 'ok',
  activeCount: 1,
  feedback: [{
    _id: 'demo-feedback',
    subject: 'Демонстрационный предмет',
    testTitle: 'Демонстрационный тест',
    testId: 'demo-test',
    questionId: 1,
    question: demoQuestion.question,
    options: demoQuestion.options,
    correctAnswer: ['A'],
    selectedAnswer: ['B'],
    explanation: demoReview.explanation,
    comment: 'Пожалуйста, проверьте формулировку вопроса.',
    status: 'new',
    createdAt: '2026-01-15T12:00:00.000Z',
  }],
}))
await context.route('**/api/attempts/history', (route) => fulfillJson(route, {
  status: 'ok',
  attempts: [
    {
      id: 'demo-submitted',
      sourceKey: 'all',
      startedAt: '2026-01-15T12:00:00.000Z',
      durationSeconds: 75,
      feedbackMode: 'end',
      questionCount: 1,
      result: { correct: 1, total: 1, percent: 100 },
      status: 'submitted',
    },
    {
      id: 'demo-abandoned',
      sourceKey: 'demo-subject',
      startedAt: '2026-01-14T12:00:00.000Z',
      durationSeconds: 30,
      feedbackMode: 'live',
      questionCount: 2,
      result: null,
      status: 'abandoned',
    },
  ],
}))
await context.route('**/api/admin/**', (route) => {
  const pathname = new URL(route.request().url()).pathname
  const responses = {
    '/api/admin/tenants': {
      status: 'ok',
      tenants: [{ id: 'demo-org', name: 'Учебная организация', testBankId: 'demo-bank' }],
      testBanks: [{ id: 'demo-bank', name: 'Демонстрационный банк' }],
    },
    '/api/admin/identities': {
      status: 'ok',
      identities: [
        {
          identifier: 'demo-learner',
          systemRole: null,
          issuedFor: 'Обучающийся',
          memberships: [{ tenantId: 'demo-org', role: 'learner' }],
          status: 'active',
          createdAt: '2026-01-10T12:00:00.000Z',
        },
        {
          identifier: 'demo-editor',
          systemRole: null,
          issuedFor: 'Редактор',
          memberships: [{ tenantId: 'demo-org', role: 'editor' }],
          status: 'active',
          createdAt: '2026-01-11T12:00:00.000Z',
        },
      ],
    },
    '/api/admin/cohorts': {
      status: 'ok',
      cohorts: [{
        _id: 'demo-group',
        tenantId: 'demo-org',
        name: 'Демонстрационная группа',
        identityIdentifiers: ['demo-learner', 'demo-editor'],
      }],
    },
    '/api/admin/assignments': {
      status: 'ok',
      tests: [{
        _id: 'demo-test',
        tenantId: 'demo-org',
        title: 'Демонстрационный тест',
        subject: 'Демонстрационный предмет',
      }],
    },
  }
  const response = responses[pathname]
  return response ? fulfillJson(route, response) : route.continue()
})
await context.route('**/api/editor/tests**', (route) => {
  const requestUrl = new URL(route.request().url())
  if (requestUrl.searchParams.has('subjects')) {
    return fulfillJson(route, { status: 'ok', subjects: ['Демонстрационный предмет'] })
  }
  return fulfillJson(route, {
    status: 'ok',
    tests: [demoTest],
    counts: { active: 1, archived: 0 },
  })
})
await context.route(/\/api\/editor\/test\?testId=/, (route) => fulfillJson(route, {
  status: 'ok',
  test: demoTest,
}))
await context.route('**/api/editor/export**', (route) => {
  const requestUrl = new URL(route.request().url())
  if (requestUrl.searchParams.get('format') === 'print-catalog') {
    return fulfillJson(route, {
      status: 'ok',
      tests: [{
        id: 'demo-test',
        subject: 'Демонстрационный предмет',
        title: 'Демонстрационный тест',
        questionCount: 2,
        version: 2,
      }],
    })
  }
  return fulfillJson(route, { status: 'ok', tests: [] })
})

async function capture(name, targetPage = page) {
  const originalViewport = targetPage.viewportSize() ?? { width: 1280, height: 900 }
  for (const viewport of viewports) {
    await targetPage.setViewportSize({ width: viewport.width, height: viewport.height })
    await targetPage.evaluate(() => document.fonts.ready.then(() => true))
    await targetPage.waitForTimeout(350)
    const suffix = viewport.name === 'desktop' ? '' : `.${viewport.name}`
    const path = `${screenshotDirectory}/${name}${suffix}.png`
    await targetPage.screenshot({ path, fullPage: true })
    console.log(`Сохранено: ${path}`)
  }
  await targetPage.setViewportSize(originalViewport)
}

async function goHome() {
  await page.getByRole('button', { name: 'На главную' }).first().click()
  await page.getByRole('heading', { name: 'Портал тестирования', level: 1 }).waitFor({ state: 'visible' })
}

await page.goto(portalUrl, { waitUntil: 'domcontentloaded' })
console.log(`Локальный портал открыт: ${portalUrl}`)

const homeVisible = page.getByRole('heading', { name: 'Портал тестирования', level: 1 })
if (!storageStateFile) {
  console.log('Войдите в локальный портал в открытом Chromium и выберите организацию.')
  await homeVisible.waitFor({ state: 'visible', timeout: 15 * 60 * 1000 })
} else {
  const tenantPicker = page.getByRole('combobox', { name: 'Выберите тенант' })
  if (await tenantPicker.isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Продолжить' }).click()
  }
  await homeVisible.waitFor({ state: 'visible', timeout: 30_000 })
}

await page.evaluate(() => {
  const tenant = document.querySelector(
    '[aria-label="Активный тенант"] .ant-select-selection-item'
  )
  if (tenant) tenant.textContent = 'Учебная организация'
  const identity = document.querySelector('.portal-home-identity')
  if (identity) identity.textContent = 'демо-пользователь'
})
await capture('home')

const previewContext = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: 1,
})
const loginPage = await previewContext.newPage()
await loginPage.route('**/api/auth/session', (route) => route.fulfill({
  status: 401,
  contentType: 'application/json',
  body: JSON.stringify({ status: 'unauthenticated' }),
}))
await loginPage.goto(portalUrl, { waitUntil: 'domcontentloaded' })
await loginPage.getByRole('textbox', { name: 'Ваш идентификатор' }).waitFor({ state: 'visible' })
await capture('login', loginPage)

const tenantPage = await previewContext.newPage()
await tenantPage.route('**/api/auth/session', (route) => fulfillJson(route, {
  status: 'ok',
  identity: {
    identifier: 'demo-superadmin',
    systemRole: 'superadmin',
    memberships: [],
    activeTenantId: null,
  },
  tenants: [{ id: 'demo-org', name: 'Учебная организация' }],
}))
await tenantPage.goto(portalUrl, { waitUntil: 'domcontentloaded' })
await tenantPage.getByRole('button', { name: 'Продолжить' }).waitFor({ state: 'visible' })
await capture('tenant-select', tenantPage)
await previewContext.close()

await page.getByText('Режим обучения', { exact: true }).click()
await page.getByRole('heading', { name: 'Изучение вопросов' }).waitFor({ state: 'visible' })
await page.getByText('Показать ответ', { exact: true }).waitFor({ state: 'visible' })
await capture('learn')
await goHome()

await page.getByText('Режим тестирования', { exact: true }).click()
await page.getByRole('button', { name: 'Начать тест' }).waitFor({ state: 'visible' })
await capture('test-start')
await page.locator('.ant-input-number input').first().fill('1')
await page.getByRole('button', { name: 'Начать тест' }).click()
await page.locator('.portal-quiz-question').waitFor({ state: 'visible' })
await capture('quiz')
await page.locator('.portal-quiz-options .ant-radio-wrapper').first().click()
await page.getByRole('button', { name: 'Завершить попытку' }).click()
await page.getByText('Обзор ответов').waitFor({ state: 'visible' })
await capture('results')
await goHome()

await page.getByRole('button', { name: 'Комментарии к вопросам' }).click()
await page.getByRole('heading', { name: 'Комментарии к вопросам' }).waitFor({ state: 'visible' })
await page.getByText('Пожалуйста, проверьте формулировку вопроса.').waitFor({ state: 'visible' })
await capture('feedback')
await goHome()

await page.getByRole('button', { name: 'История попыток' }).click()
await page.getByText('История попыток', { exact: true }).waitFor({ state: 'visible' })
await page.getByText('Прервано', { exact: true }).waitFor({ state: 'visible' })
await capture('history')
await page.keyboard.press('Escape')
await homeVisible.waitFor({ state: 'visible' })

await page.getByRole('button', { name: 'Редактор тестов' }).click()
await page.getByRole('heading', { name: 'Редактор тестов', level: 2 }).waitFor({ state: 'visible' })
const subjectPicker = page.getByRole('combobox', { name: 'Выбрать предмет для редактирования' })
await subjectPicker.click()
await page.getByText('Демонстрационный предмет', { exact: true }).last().click()
await page.locator('.portal-editor-test-select').first().click()
await page.getByRole('heading', { name: 'Демонстрационный тест', level: 3 }).waitFor({ state: 'visible' })
await capture('editor')

await page.getByRole('button', { name: 'Печатные варианты PDF' }).click()
await page.getByRole('heading', { name: 'Печатные варианты теста', level: 2 }).waitFor({ state: 'visible' })
const printSubjectPicker = page.getByRole('combobox', { name: 'Предмет для печатного теста' })
await printSubjectPicker.click()
await page.getByText('Демонстрационный предмет', { exact: true }).last().click()
await page.locator('.portal-print-test-option').first().click()
await page.waitForFunction(() => {
  const input = document.querySelector('[aria-label="Количество вопросов в варианте"]')
  return input instanceof HTMLInputElement && !input.disabled
})
await capture('print')
await page.getByRole('button', { name: 'К редактору' }).click()
await page.getByRole('heading', { name: 'Редактор тестов', level: 2 }).waitFor({ state: 'visible' })
await goHome()

await page.getByRole('button', { name: 'Управление доступом' }).click()
await page.getByRole('tab', { name: 'Пользователи' }).waitFor({ state: 'visible' })
await capture('admin')
await page.getByRole('tab', { name: 'Группы' }).click()
await capture('admin-groups')
await page.getByRole('tab', { name: 'Организации' }).click()
await capture('admin-organizations')

await context.close()
await browser.close()
