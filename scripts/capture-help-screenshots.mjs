import { mkdir } from 'node:fs/promises'
import readline from 'node:readline/promises'
import { chromium } from 'playwright'

const portalUrl =
  process.env.HELP_PORTAL_URL ??
  'https://bsu-tests-git-preview-portal-ef-ie.vercel.app/'

const screenshots = [
  ['tenant-selection', 'Выбор тенанта'],
  ['home', 'Главная'],
  ['learn', 'Режим обучения'],
  ['test-start', 'Запуск тестирования'],
  ['quiz', 'Прохождение теста'],
  ['results', 'Результаты'],
  ['editor', 'Редактор тестов'],
  ['print', 'Печатные варианты'],
  ['admin', 'Администрирование'],
]

await mkdir('public/help/screenshots', { recursive: true })

const browser = await chromium.launch({ headless: false })
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
})

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
})

try {
  await page.goto(portalUrl, { waitUntil: 'domcontentloaded' })
  console.log(`Портал открыт: ${portalUrl}`)
  console.log('Войдите вручную в браузере и выберите тенант.')
  await rl.question('Нажмите Enter, когда основная сессия готова...')

  for (const [filename, title] of screenshots) {
    console.log(`Откройте экран «${title}» в браузере.`)
    await rl.question(`Нажмите Enter для снимка ${filename}.png...`)
    await page.screenshot({
      path: `public/help/screenshots/${filename}.png`,
      fullPage: true,
    })
    console.log(`Сохранено: public/help/screenshots/${filename}.png`)
  }
} finally {
  rl.close()
  await browser.close()
}
