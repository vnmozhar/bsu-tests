import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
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

const screenshotNames = [
  'login',
  'tenant-select',
  'home',
  'learn',
  'test-start',
  'quiz',
  'results',
  'history',
  'feedback',
  'editor',
  'print',
  'admin',
  'admin-groups',
  'admin-organizations',
]
for (const name of screenshotNames) {
  for (const device of ['mobile', 'tablet']) {
    await access(new URL(`../public/help/screenshots/${name}.${device}.png`, import.meta.url))
  }
  await access(new URL(`../public/help/screenshots/${name}.png`, import.meta.url))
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
  const fulfillJson = (route, body) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })

  await page.route('**/api/auth/session', (route) =>
    fulfillJson(route, {
      status: 'ok',
      identity: {
        identifier: 'help-check',
        systemRole: null,
        memberships: [{ tenantId: 'tenant-1', role: 'learner' }],
        activeTenantId: 'tenant-1',
      },
      tenants: [{ id: 'tenant-1', name: 'Учебная организация' }],
    })
  )
  await page.route('**/api/catalog', (route) =>
    fulfillJson(route, { status: 'ok', sources: [] })
  )
  await page.route('**/api/question-feedback', (route) =>
    fulfillJson(route, { status: 'ok', activeCount: 0, feedback: [] })
  )
  await page.route('**/api/gamification/profile', (route) =>
    fulfillJson(route, {
      status: 'ok',
      profile: {
        xp: 0,
        level: 1,
        dailyGoal: 3,
        dailyActions: 0,
        dailyXp: 0,
        streak: 0,
        longestStreak: 0,
        badges: [],
      },
      badges: [],
    })
  )

  await page.goto(appUrl, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Справка' }).click()
  await page.getByRole('heading', { name: 'Полное руководство по порталу' }).waitFor()

  const expectedSections = [
    '1. Вход, организации и роли',
    '2. Главная страница и аккаунт',
    '3. Режим обучения',
    '4. Настройка теста',
    '5. Прохождение теста',
    '6. Результаты и разбор ответов',
    '7. История попыток',
    '8. Комментарии к вопросам',
    '9. Редактор тестов',
    '10. Импорт, экспорт и шаблоны',
    '11. Печатные варианты PDF',
    '12. Управление доступом: пользователи',
    '13. Управление доступом: группы и назначения',
    '14. Управление доступом: организации',
    '15. Справка, устройства и частые проблемы',
  ]
  for (const heading of expectedSections) {
    await page.getByRole('heading', { name: heading, level: 3 }).waitFor()
  }
  for (const role of [
    'Обучающийся',
    'Редактор',
    'Администратор организации',
    'Суперадминистратор портала',
  ]) {
    await page.getByText(role, { exact: true }).first().waitFor()
  }

  const search = page.getByRole('textbox', { name: 'Поиск по справке' })
  await search.fill('attempts.log')
  assert.equal(await page.locator('.portal-help-section').count(), 1)
  await page.getByRole('heading', { name: '7. История попыток' }).waitFor()
  await search.clear()

  const deviceSelect = page.getByRole('combobox', {
    name: 'Размер экрана для предпросмотра справки',
  })
  await deviceSelect.waitFor({ state: 'visible' })
  const deviceSelectSurface = page.locator('.portal-help-device-control .ant-select-selector')
  await deviceSelectSurface.click()
  await page.getByText('Телефон · 390 px', { exact: true }).click()
  assert.match(
    await page.locator('.portal-help-screenshot img').first().getAttribute('src') ?? '',
    /login\.mobile\.png$/
  )
  await deviceSelectSurface.click()
  await page.getByText('Планшет · 768 px', { exact: true }).click()
  assert.match(
    await page.locator('.portal-help-screenshot img').first().getAttribute('src') ?? '',
    /login\.tablet\.png$/
  )
  await deviceSelectSurface.click()
  const deviceOptions = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
  await deviceOptions.waitFor({ state: 'visible' })
  await deviceOptions.locator('.ant-select-item-option').filter({ hasText: 'Авто' }).click()
  await page.locator('.ant-select-dropdown').waitFor({ state: 'hidden' })

  for (const [width, expectedDevice] of [
    [320, 'mobile'],
    [390, 'mobile'],
    [768, 'tablet'],
    [1280, 'desktop'],
  ]) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(100)
    const overflow = await page.evaluate(() => ({
      hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      elements: [...document.querySelectorAll('body *')]
        .map((element) => {
          const rect = element.getBoundingClientRect()
          return {
            tag: element.tagName,
            className: typeof element.className === 'string' ? element.className : '',
            right: Math.round(rect.right),
            width: Math.round(rect.width),
          }
        })
        .filter((element) => element.width > 0 && element.right > window.innerWidth + 1)
        .slice(0, 8),
    }))
    assert.equal(
      overflow.hasHorizontalOverflow,
      false,
      `Horizontal overflow at ${width}px: ${JSON.stringify(overflow.elements)}`
    )
    assert.match(
      await page.locator('.portal-help-screenshot img').first().getAttribute('src') ?? '',
      new RegExp(`login(?:\\.${expectedDevice})?\\.png$`)
    )
  }
  console.log('Help guide content, screenshot variants, search, and responsive widths passed.')
} finally {
  await browser?.close()
  await server.close()
}
