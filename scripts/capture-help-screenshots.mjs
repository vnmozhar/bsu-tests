import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const portalUrl =
  process.env.HELP_PORTAL_URL ??
  'https://bsu-tests-git-preview-portal-ef-ie.vercel.app/'

await mkdir('public/help/screenshots', { recursive: true })

const browser = await chromium.launch({ headless: false })
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
})

async function capture(name) {
  await page.screenshot({
    path: `public/help/screenshots/${name}.png`,
    fullPage: true,
  })
  console.log(`Сохранено: public/help/screenshots/${name}.png`)
}

async function replaceSensitiveLabels() {
  await page.evaluate(() => {
    const tenantSelect = document.querySelector('[aria-label="Активный тенант"]')
    if (tenantSelect) tenantSelect.textContent = 'Учебная организация'
    const identity = document.querySelector('.portal-home-identity')
    if (identity) identity.textContent = 'учебный-пользователь'
  })
}

await page.goto(portalUrl, { waitUntil: 'domcontentloaded' })
console.log(`Портал открыт: ${portalUrl}`)
console.log('Войдите вручную в видимом Chromium и выберите тенант.')

const homeVisible = page.getByRole('heading', { name: 'Портал тестирования', level: 1 })
try {
  await homeVisible.waitFor({ state: 'visible', timeout: 15 * 60 * 1000 })
} catch {
  console.error('Главная не появилась за 15 минут. Проверьте вход и выбор тенанта.')
  await browser.close()
  process.exitCode = 1
}

if (await homeVisible.isVisible()) {
  await replaceSensitiveLabels()
  await capture('home')

  const learnCard = page.getByText('Режим обучения', { exact: true })
  if (await learnCard.isVisible()) {
    await learnCard.click()
    await page.waitForTimeout(1000)
    await capture('learn')
  }

  await page.getByRole('button', { name: 'На главную' }).first().click()
  await homeVisible.waitFor({ state: 'visible' })

  const quizCard = page.getByText('Режим тестирования', { exact: true })
  if (await quizCard.isVisible()) {
    await quizCard.click()
    await page.waitForTimeout(1000)
    await capture('test-start')
  }

  await page.getByRole('button', { name: 'На главную' }).first().click()
  await homeVisible.waitFor({ state: 'visible' })

  const editorButton = page.getByRole('button', { name: 'Редактор тестов' }).first()
  if (await editorButton.isVisible()) {
    await editorButton.click()
    await page.waitForTimeout(1000)
    await capture('editor')
  }

  await page.getByRole('button', { name: 'На главную' }).first().click()
  await homeVisible.waitFor({ state: 'visible' })

  const adminButton = page.getByRole('button', { name: 'Управление доступом' }).first()
  if (await adminButton.isVisible()) {
    await adminButton.click()
    await page.waitForTimeout(1000)
    await capture('admin')
  }
}

await browser.close()
