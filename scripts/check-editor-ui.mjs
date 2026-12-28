import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer as createTcpServer } from 'node:net'
import { chromium } from 'playwright'
import { createServer } from 'vite'

async function getAvailablePort() {
  const probe = createTcpServer()
  await new Promise((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', resolve)
  })
  const address = probe.address()
  assert.ok(address && typeof address !== 'string')
  await new Promise((resolve, reject) => {
    probe.close((error) => error ? reject(error) : resolve())
  })
  return address.port
}

const server = await createServer({
  configFile: './vite.config.ts',
  server: {
    host: '127.0.0.1',
    port: await getAvailablePort(),
    strictPort: true,
  },
})

let browser

try {
  await server.listen()
  const address = server.httpServer.address()
  assert.ok(address && typeof address === 'object')
  const appUrl = `http://127.0.0.1:${address.port}/`
  const {
    editorPackageToCsv,
    parseEditorCsv,
    validateEditorTestPackage,
  } = await server.ssrLoadModule('/server/editor-format.ts')
  const { buildImportPlan } = await server.ssrLoadModule('/api-handlers/editor/import.ts')
  const exportPackage = validateEditorTestPackage({
    format: 'quiz-portal-tests',
    schemaVersion: 1,
    testBankId: 'school-bank',
    tests: [{
      testId: 'test-draft',
      subject: 'Математика',
      title: 'Проверка переноса данных',
      questions: [
        {
          id: 1,
          question: 'Выберите ответы для обоих полей.',
          selection: 'single',
          options: { A: 'Первый', B: 'Второй', C: 'Третий' },
          correct_answer: ['A', 'B'],
          explanation: 'Проверка dropdown_group.',
          type: 'dropdown_group',
          dropdowns: [
            { id: 'field_1', prompt: 'Поле 1', optionKeys: ['A', 'B'] },
            { id: 'field_2', prompt: 'Поле 2', optionKeys: ['B', 'C'] },
          ],
        },
        {
          id: 2,
          question: 'Заполните пропуск.',
          selection: 'single',
          options: { A: '4', B: '5' },
          correct_answer: ['A'],
          explanation: 'Проверка cloze.',
          type: 'cloze',
          cloze: {
            text: '2 + 2 = 4',
            blanks: [{ id: 'blank_1', start: 8, end: 9, optionKeys: ['A', 'B'] }],
          },
        },
      ],
    }],
  })
  const foreignBankPackage = validateEditorTestPackage({
    ...exportPackage,
    testBankId: 'foreign-bank',
  })

  browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true,
  })
  const page = await context.newPage()
  const fulfillJson = (route, body) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    })

  await page.route('**/api/auth/session', (route) =>
    fulfillJson(route, {
      status: 'ok',
      identity: {
        identifier: 'editor-check',
        systemRole: null,
        memberships: [{ tenantId: 'tenant-1', role: 'admin' }],
        activeTenantId: 'tenant-1',
      },
      tenants: [{ id: 'tenant-1', name: 'Школа' }],
    })
  )
  await page.route('**/api/catalog', (route) =>
    fulfillJson(route, { status: 'ok', sources: [] })
  )
  await page.route('**/api/question-feedback', (route) =>
    fulfillJson(route, { status: 'ok', activeCount: 0 })
  )
  await page.route('**/api/editor/tests**', async (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.has('subjects')) {
      await fulfillJson(route, { status: 'ok', subjects: ['Математика'] })
      return
    }

    const tests = url.searchParams.get('status') === 'archived'
      ? [{
          id: 'test-archived',
          tenantId: 'tenant-1',
          author: 'Editor',
          subject: 'Математика',
          title: 'Архивный тест',
          status: 'archived',
          archivedFromStatus: 'published',
          questionCount: 1,
          hasDraft: false,
          hasAttempts: false,
          version: 2,
          updatedAt: '2026-12-27T12:00:00.000Z',
        }]
      : [{
          id: 'test-draft',
          tenantId: 'tenant-1',
          author: 'Editor',
          subject: 'Математика',
          title: 'Тест с черновиком',
          status: 'published',
          questionCount: 2,
          hasDraft: true,
          hasAttempts: false,
          version: 3,
          updatedAt: '2026-12-28T12:00:00.000Z',
        }]
    await fulfillJson(route, {
      status: 'ok',
      tests,
      counts: { active: 1, archived: 1 },
    })
  })
  await page.route(/\/api\/editor\/test\?testId=/, (route) =>
    fulfillJson(route, {
      status: 'ok',
      test: {
        id: 'test-draft',
        tenantId: 'tenant-1',
        author: 'Editor',
        subject: 'Математика',
        title: 'Тест с черновиком',
        status: 'published',
        questionCount: 2,
        hasDraft: true,
        hasAttempts: false,
        version: 3,
        updatedAt: '2026-12-28T12:00:00.000Z',
        questions: [
          {
            id: 1,
            question: 'Первый вопрос теста',
            selection: 'single',
            options: { A: 'Первый', B: 'Второй' },
            correct_answer: ['A'],
            explanation: '',
          },
          {
            id: 2,
            question: 'Второй вопрос теста',
            selection: 'single',
            options: { A: 'Да', B: 'Нет' },
            correct_answer: ['B'],
            explanation: '',
          },
        ],
      },
    })
  )
  const existingTest = {
    _id: 'test-draft',
    testBankId: 'school-bank',
    tenantId: 'tenant-1',
    status: 'published',
  }
  const importDatabase = {
    collection(name) {
      assert.equal(name, 'tests')
      return {
        find(filter) {
          return {
            toArray: async () => (
              filter._id.$in.includes(existingTest._id) &&
              filter.testBankId === existingTest.testBankId &&
              filter.tenantId === existingTest.tenantId
                ? [existingTest]
                : []
            ),
          }
        },
      }
    },
  }
  const importIdentity = { testBankId: 'school-bank', tenantId: 'tenant-1' }
  const exportRequests = []
  const importRequests = []
  const appliedImports = []
  await page.route('**/api/editor/export**', async (route) => {
    const url = new URL(route.request().url())
    const format = url.searchParams.get('format')
    exportRequests.push(format)
    await fulfillJson(route, {
      status: 'ok',
      format,
      filename: `test-bank-school-bank.${format}`,
      content: format === 'csv'
        ? editorPackageToCsv(exportPackage)
        : JSON.stringify(exportPackage, null, 2),
    })
  })
  await page.route('**/api/editor/import', async (route) => {
    const body = route.request().postDataJSON()
    const importedPackage = body.format === 'csv'
      ? parseEditorCsv(body.content)
      : validateEditorTestPackage(JSON.parse(body.content))
    assert.deepEqual(
      importedPackage,
      importedPackage.testBankId === 'foreign-bank' ? foreignBankPackage : exportPackage
    )
    const plan = await buildImportPlan(importDatabase, importIdentity, importedPackage)
    const actions = plan.map(({ existing }) => (
      existing ? 'update_draft' : 'create_draft'
    ))
    importRequests.push({ action: body.action, format: body.format, actions })

    if (body.action === 'preview') {
      await fulfillJson(route, {
        status: 'ok',
        testBankId: importIdentity.testBankId,
        tests: plan.map(({ definition, existing }) => ({
          testId: existing?._id ?? null,
          action: existing ? 'update_draft' : 'create_draft',
          subject: definition.subject,
          title: definition.title,
          questionCount: definition.questions.length,
        })),
        totalQuestions: plan.reduce(
          (sum, { definition }) => sum + definition.questions.length,
          0
        ),
      })
      return
    }

    assert.equal(body.action, 'apply')
    appliedImports.push({ format: body.format, actions })
    await fulfillJson(route, {
      status: 'ok',
      importedTests: plan.map(({ definition, existing }) => ({
        id: existing?._id ?? `new-${definition.testId}`,
        action: existing ? 'updated_draft' : 'created_draft',
      })),
      message: 'Импортированные тесты сохранены как черновики. Опубликуйте каждый после проверки.',
    })
  })
  let publishRequests = 0
  await page.route('**/api/editor/publish', async (route) => {
    publishRequests += 1
    await fulfillJson(route, { status: 'ok' })
  })

  const assertDialogFitsViewport = async (dialog, width) => {
    const bounds = await dialog.boundingBox()
    assert.ok(bounds, 'Expected the dialog to be visible.')
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth)
    const dialogWidths = await dialog.evaluate((element) => {
      const dialogBounds = element.getBoundingClientRect()
      const overflowItems = [element, ...element.querySelectorAll('*')]
        .map((child) => {
          const childBounds = child.getBoundingClientRect()
          return {
            element: child.tagName.toLowerCase(),
            className: typeof child.className === 'string' ? child.className : '',
            client: child.clientWidth,
            scroll: child.scrollWidth,
            right: childBounds.right,
            dialogRight: dialogBounds.right,
            text: child.textContent?.trim().slice(0, 40),
          }
        })
        .filter((child) => child.scroll > child.client + 1 || child.right > child.dialogRight + 1)
        .slice(0, 8)
      return {
        client: element.clientWidth,
        scroll: element.scrollWidth,
        overflowItems,
      }
    })
    assert.ok(
      pageWidth <= width,
      `Page overflows ${width}px viewport: ${pageWidth}px.`
    )
    assert.ok(
      dialogWidths.scroll <= dialogWidths.client + 1,
      `Dialog content overflows: ${JSON.stringify(dialogWidths)}.`
    )
    assert.ok(bounds.x >= 0, `Dialog starts outside the viewport: ${bounds.x}px.`)
    assert.ok(
      bounds.x + bounds.width <= width + 1,
      `Dialog exceeds ${width}px viewport: ${bounds.x + bounds.width}px.`
    )
  }

  await page.goto(appUrl)
  await page.getByRole('button', { name: 'Редактор тестов' }).click()
  const dataToolsButton = page.getByRole('button', { name: /Импорт \/ экспорт/ })
  await dataToolsButton.waitFor({ state: 'visible' })
  const openDataTool = async (label) => {
    await dataToolsButton.click()
    const item = page.getByRole('menuitem', { name: label })
    await item.click()
    await item.waitFor({ state: 'detached' })
  }
  const importFileAndApply = async (format, content, expectedAction) => {
    await openDataTool(/Импортировать тесты/)
    const dialog = page.getByRole('dialog', { name: 'Импорт тестов' })
    await dialog.getByLabel('Файл импорта JSON или CSV').setInputFiles({
      name: `roundtrip.${format}`,
      mimeType: format === 'csv' ? 'text/csv' : 'application/json',
      buffer: Buffer.from(content, 'utf8'),
    })
    await dialog.getByRole('button', { name: 'Проверить и показать' }).click()
    await dialog.getByText(expectedAction, { exact: true }).waitFor({ state: 'visible' })
    await dialog.getByRole('button', { name: 'Импортировать черновики' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByText(/Импортированные тесты сохранены как черновики/).waitFor({
      state: 'visible',
    })
  }
  const downloadExport = async (dialog, format) => {
    await dialog.getByRole('checkbox').first().check()
    const downloadPromise = page.waitForEvent('download')
    await dialog.getByRole('button', {
      name: `Экспортировать ${format.toUpperCase()}`,
    }).click()
    const download = await downloadPromise
    assert.equal(await download.failure(), null)
    assert.equal(download.suggestedFilename(), `test-bank-school-bank.${format}`)
    const path = await download.path()
    assert.ok(path, 'Expected the export download to be available.')
    const content = await readFile(path, 'utf8')
    const parsed = format === 'csv'
      ? parseEditorCsv(content)
      : validateEditorTestPackage(JSON.parse(content))
    assert.deepEqual(parsed, exportPackage)
    return content
  }

  assert.equal(
    await page.getByRole('button', { name: /Печатные варианты PDF/ }).isVisible(),
    true
  )

  await openDataTool(/Импортировать тесты/)
  const importDialog = page.getByRole('dialog', { name: 'Импорт тестов' })
  await page.getByRole('link', { name: 'Скачать шаблон JSON' }).waitFor({ state: 'visible' })
  await page.getByRole('link', { name: 'Скачать шаблон CSV' }).waitFor({ state: 'visible' })
  assert.equal(
    await importDialog.getByText(/Совпавший ID обновит черновик/).isVisible(),
    true
  )
  assert.equal(
    await importDialog.getByText(/импорт создаёт черновики/).isVisible(),
    true
  )

  await assertDialogFitsViewport(importDialog, 1280)
  await page.setViewportSize({ width: 390, height: 844 })
  await assertDialogFitsViewport(importDialog, 390)
  await page.setViewportSize({ width: 320, height: 740 })
  await assertDialogFitsViewport(importDialog, 320)
  await importDialog.getByRole('button', { name: 'Отмена' }).click()

  const mobileTestPickerButton = page.getByRole('button', {
    name: 'Выбрать тест из списка',
  })
  await mobileTestPickerButton.click()
  const testPickerDrawer = page.getByRole('dialog', { name: 'Выбор теста' })
  await testPickerDrawer.waitFor({ state: 'visible' })
  await testPickerDrawer.getByText(
    'Выберите предмет, чтобы загрузить его тесты.',
    { exact: true }
  ).waitFor({ state: 'visible' })
  await testPickerDrawer.getByRole('combobox', {
    name: 'Выбрать предмет для редактирования',
  }).click()
  const subjectOption = page.getByRole('option', { name: 'Математика' })
  await subjectOption.waitFor({ state: 'visible' })
  await subjectOption.click()
  const listedTest = testPickerDrawer.locator('.portal-editor-test-select')
    .filter({ hasText: 'Тест с черновиком' })
  await listedTest.waitFor({ state: 'visible' })
  await assertDialogFitsViewport(testPickerDrawer, 320)
  await listedTest.click()
  await testPickerDrawer.waitFor({ state: 'hidden' })
  await page.getByRole('heading', { name: 'Тест с черновиком', level: 3 }).waitFor({
    state: 'visible',
  })
  const firstQuestionInput = page.locator('[aria-label="Текст вопроса 1"]')
  const secondQuestionInput = page.locator('[aria-label="Текст вопроса 2"]')
  const secondQuestionCard = page.locator('.portal-editor-question').nth(1)
  await firstQuestionInput.waitFor({ state: 'visible' })
  assert.equal(await secondQuestionInput.isVisible(), false)
  const collapsedQuestionBounds = await secondQuestionCard.boundingBox()
  assert.ok(collapsedQuestionBounds)
  await page.getByRole('button', { name: 'Развернуть вопрос 2' }).click()
  await secondQuestionInput.waitFor({ state: 'visible' })
  assert.equal(await firstQuestionInput.isVisible(), true)
  const expandedQuestionBounds = await secondQuestionCard.boundingBox()
  assert.ok(expandedQuestionBounds)
  assert.ok(
    expandedQuestionBounds.height > collapsedQuestionBounds.height + 100,
    'Expected the collapsed question card to use substantially less vertical space.'
  )
  await page.getByRole('button', { name: 'Свернуть вопрос 2' }).click()
  assert.equal(await secondQuestionInput.isVisible(), false)
  const selectedTestButton = page.getByRole('button', {
    name: 'Выбран тест Тест с черновиком. Открыть список тестов',
  })
  await selectedTestButton.waitFor({ state: 'visible' })
  const pageWidthAt320 = await page.evaluate(() => document.documentElement.scrollWidth)
  assert.ok(pageWidthAt320 <= 320, `Page overflows 320px viewport: ${pageWidthAt320}px.`)

  await page.setViewportSize({ width: 390, height: 844 })
  await selectedTestButton.waitFor({ state: 'visible' })
  await selectedTestButton.click()
  await testPickerDrawer.waitFor({ state: 'visible' })
  await assertDialogFitsViewport(testPickerDrawer, 390)

  await page.setViewportSize({ width: 768, height: 900 })
  await testPickerDrawer.waitFor({ state: 'visible' })
  await assertDialogFitsViewport(testPickerDrawer, 768)
  await page.keyboard.press('Escape')
  await testPickerDrawer.waitFor({ state: 'hidden' })
  await selectedTestButton.waitFor({ state: 'visible' })
  const pickerBoundsAt768 = await selectedTestButton.boundingBox()
  const workspaceBoundsAt768 = await page.locator('.portal-editor-workspace').boundingBox()
  assert.ok(pickerBoundsAt768 && workspaceBoundsAt768)
  assert.ok(
    workspaceBoundsAt768.y >= pickerBoundsAt768.y + pickerBoundsAt768.height,
    'Expected the mobile picker to stack above the workspace at 768px.'
  )
  const pageWidthAt768 = await page.evaluate(() => document.documentElement.scrollWidth)
  assert.ok(pageWidthAt768 <= 768, `Page overflows 768px viewport: ${pageWidthAt768}px.`)

  await page.setViewportSize({ width: 1280, height: 900 })
  await testPickerDrawer.waitFor({ state: 'hidden' })
  await page.locator('.portal-editor-test-list').waitFor({ state: 'visible' })
  assert.equal(await selectedTestButton.isVisible(), false)
  assert.equal(await firstQuestionInput.isVisible(), true)
  assert.equal(await secondQuestionInput.isVisible(), true)
  assert.equal(await page.getByRole('button', { name: 'Развернуть вопрос 2' }).count(), 0)

  await page.setViewportSize({ width: 320, height: 740 })
  await selectedTestButton.waitFor({ state: 'visible' })
  assert.equal(await secondQuestionInput.isVisible(), false)
  const narrowPageWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  assert.ok(narrowPageWidth <= 320, `Page overflows 320px viewport: ${narrowPageWidth}px.`)

  await dataToolsButton.click()
  const exportMenuItem = page.getByRole('menuitem', { name: /Экспортировать тесты/ })
  const menuBounds = await exportMenuItem.boundingBox()
  assert.ok(menuBounds, 'Expected the export menu item to be visible.')
  assert.ok(menuBounds.x >= 0 && menuBounds.x + menuBounds.width <= 320)
  await exportMenuItem.click()
  await exportMenuItem.waitFor({ state: 'detached' })

  const exportDialog = page.getByRole('dialog', { name: 'Экспорт тестов' })
  await page.getByText('Выгрузка включает тесты из архива.').waitFor({ state: 'visible' })
  await page.getByText('Источник: черновик').waitFor({ state: 'visible' })
  await page.getByText('Источник: опубликованная версия').waitFor({ state: 'visible' })
  const csvRadio = page.getByRole('radio', { name: 'CSV' })
  await page.locator('.ant-radio-button-wrapper').filter({ hasText: 'CSV' }).click()
  assert.equal(await csvRadio.isChecked(), true)
  assert.equal(
    await exportDialog.getByRole('button', { name: 'Экспортировать CSV' }).isVisible(),
    true
  )

  await assertDialogFitsViewport(exportDialog, 320)
  await page.setViewportSize({ width: 390, height: 844 })
  await assertDialogFitsViewport(exportDialog, 390)
  await page.setViewportSize({ width: 1280, height: 900 })
  await assertDialogFitsViewport(exportDialog, 1280)

  const csvContent = await downloadExport(exportDialog, 'csv')
  await importFileAndApply('csv', csvContent, 'Обновить черновик')

  await openDataTool(/Экспортировать тесты/)
  const jsonDialog = page.getByRole('dialog', { name: 'Экспорт тестов' })
  await jsonDialog.getByRole('checkbox').first().waitFor({ state: 'visible' })
  await assertDialogFitsViewport(jsonDialog, 1280)
  const jsonContent = await downloadExport(jsonDialog, 'json')
  await importFileAndApply('json', jsonContent, 'Обновить черновик')

  await importFileAndApply(
    'json',
    JSON.stringify(foreignBankPackage, null, 2),
    'Новый черновик'
  )

  assert.deepEqual(exportRequests, ['csv', 'json'])
  assert.deepEqual(importRequests, [
    { action: 'preview', format: 'csv', actions: ['update_draft'] },
    { action: 'apply', format: 'csv', actions: ['update_draft'] },
    { action: 'preview', format: 'json', actions: ['update_draft'] },
    { action: 'apply', format: 'json', actions: ['update_draft'] },
    { action: 'preview', format: 'json', actions: ['create_draft'] },
    { action: 'apply', format: 'json', actions: ['create_draft'] },
  ])
  assert.deepEqual(appliedImports, [
    { format: 'csv', actions: ['update_draft'] },
    { format: 'json', actions: ['update_draft'] },
    { format: 'json', actions: ['create_draft'] },
  ])
  assert.equal(publishRequests, 0, 'Import must not publish tests.')

  console.log('Editor data transfer: OK (JSON/CSV round-trip and draft matching)')
  console.log('Editor responsive UI: OK (1280px, 390px, 320px)')
} finally {
  if (browser) await browser.close()
  await server.close()
}
