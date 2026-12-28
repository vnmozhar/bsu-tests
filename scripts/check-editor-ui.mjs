import assert from 'node:assert/strict'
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

  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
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
  assert.equal(
    await page.getByRole('button', { name: /Печатные варианты PDF/ }).isVisible(),
    true
  )

  await dataToolsButton.click()
  const importMenuItem = page.getByRole('menuitem', { name: /Импортировать тесты/ })
  await importMenuItem.click()
  await importMenuItem.waitFor({ state: 'detached' })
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

  console.log('Editor import/export UI: OK (1280px, 390px, 320px)')
} finally {
  if (browser) await browser.close()
  await server.close()
}
