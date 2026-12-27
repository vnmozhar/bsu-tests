import { chromium } from 'playwright'
import { homedir } from 'node:os'
import { readFile, mkdir, chmod } from 'node:fs/promises'
import { join } from 'node:path'

const requestedRole = process.argv[2]?.toLowerCase()
const availableRoles = ['learner', 'editor', 'admin', 'superadmin']
const roles = requestedRole === 'all'
  ? availableRoles
  : requestedRole && availableRoles.includes(requestedRole)
    ? [requestedRole]
    : null

if (!roles) {
  console.error('Usage: npm run dev:role-login -- <learner|editor|admin|superadmin|all>')
  process.exit(1)
}

const portalUrl = process.env.DEV_PORTAL_URL ?? 'http://127.0.0.1:5173/'
const url = new URL(portalUrl)
if (!['localhost', '127.0.0.1'].includes(url.hostname) ||
    !['http:', 'https:'].includes(url.protocol)) {
  console.error('Dev role login is restricted to local portal URLs.')
  process.exit(1)
}

const sessionFiles = process.env.TEST_SESSION_DIR
  ?? join(homedir(), '.copilot', 'session-state', 'cf5ff393-fc74-4380-8151-e7d2f560638b', 'files')
const keysFile = process.env.TEST_ACCESS_KEYS_FILE ?? join(sessionFiles, 'test-access-keys.json')

let keyData
try {
  keyData = JSON.parse(await readFile(keysFile, 'utf8'))
} catch {
  console.error('Test access keys file is unavailable. Set TEST_ACCESS_KEYS_FILE to a local 600 file.')
  process.exit(1)
}

await mkdir(sessionFiles, { recursive: true })

const browser = await chromium.launch({ headless: process.env.DEV_ROLE_HEADLESS === '1' })

async function fileExists(path) {
  try {
    await readFile(path)
    return true
  } catch {
    return false
  }
}

async function openRole(role) {
  const identifier = `test-${role}`
  const accessKey = keyData.accounts?.[identifier]
  if (typeof accessKey !== 'string' || accessKey.length === 0) {
    throw new Error(`No test key is configured for ${identifier}.`)
  }

  const storageStateFile = join(sessionFiles, `test-${role}-storage-state.json`)
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  })
  const page = await context.newPage()
  await page.goto(portalUrl, { waitUntil: 'networkidle', timeout: 30_000 })

  const identifierInput = page.getByRole('textbox', { name: 'Ваш идентификатор' })
  if (await identifierInput.isVisible().catch(() => false)) {
    await identifierInput.fill(identifier)
    await page.getByRole('textbox', { name: 'Личный ключ доступа' }).fill(accessKey)
    await page.waitForTimeout(300)
    const [loginResponse] = await Promise.all([
      page.waitForResponse(
        (response) => response.url().includes('/api/auth/login'),
        { timeout: 15_000 }
      ),
      page.getByRole('button', { name: 'Войти' }).click(),
    ])
    if (!loginResponse.ok()) {
      throw new Error(`${identifier}: login failed (HTTP ${loginResponse.status()}).`)
    }
    await identifierInput.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {})
  }

  let sessionStatus = 0
  for (let attempt = 0; attempt < 12; attempt += 1) {
    sessionStatus = await page.evaluate(async () => {
      const response = await fetch('/api/auth/session')
      return response.status
    })
    if (sessionStatus === 200) break
    await page.waitForTimeout(500)
  }
  const loginFormVisible = await identifierInput.isVisible().catch(() => false)
  if (sessionStatus !== 200 || loginFormVisible) {
    throw new Error(`${identifier}: login verification failed (session HTTP ${sessionStatus}, login form ${loginFormVisible ? 'visible' : 'hidden'}).`)
  }

  await page.evaluate((roleName) => {
    document.title = `[DEV ${roleName}] ${document.title || 'Quiz App'}`
    const badge = document.createElement('div')
    badge.id = 'dev-role-badge'
    badge.textContent = `DEV ROLE: ${roleName}`
    Object.assign(badge.style, {
      position: 'fixed',
      zIndex: '999999',
      left: '8px',
      bottom: '8px',
      padding: '4px 8px',
      borderRadius: '6px',
      background: '#111827',
      color: '#fff',
      fontSize: '12px',
      fontFamily: 'sans-serif',
    })
    document.body.appendChild(badge)
  }, role)
  await page.waitForTimeout(1500)
  await context.storageState({ path: storageStateFile })
  await chmod(storageStateFile, 0o600)
  await page.bringToFront()
  return identifier
}

try {
  const opened = []
  for (const role of roles) {
    opened.push(await openRole(role))
  }
  console.log(`Opened local dev sessions: ${opened.join(', ')}. Browser remains open for UI review.`)
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Failed to open local dev session.')
  await browser.close()
  process.exit(1)
}

process.on('SIGINT', async () => {
  await browser.close()
  process.exit(0)
})
process.on('SIGTERM', async () => {
  await browser.close()
  process.exit(0)
})

await new Promise(() => {})
