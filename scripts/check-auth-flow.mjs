import { createInterface } from 'node:readline/promises'

const apiBaseUrl = 'http://localhost:3000'

async function readAccessKey() {
  const input = process.stdin
  if (!input.isTTY) {
    throw new Error('Run this command in an interactive terminal.')
  }

  process.stdout.write('Personal access key (input hidden): ')
  input.setRawMode(true)
  input.resume()

  return new Promise((resolve, reject) => {
    let accessKey = ''

    function finish(error) {
      input.setRawMode(false)
      input.pause()
      input.off('data', onData)
      process.stdout.write('\n')
      if (error) reject(error)
      else resolve(accessKey)
    }

    function onData(chunk) {
      for (const character of chunk.toString('utf8')) {
        if (character === '\u0003' || character === '\u0004') {
          finish(new Error('Input cancelled.'))
          return
        }

        if (character === '\r' || character === '\n') {
          finish()
          return
        }

        if (character === '\u007f' || character === '\b') {
          accessKey = accessKey.slice(0, -1)
        } else if (character >= ' ') {
          accessKey += character
        }
      }
    }

    input.on('data', onData)
  })
}

async function readIdentifier() {
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return (await prompt.question('Access identifier: ')).trim()
  } finally {
    prompt.close()
  }
}

async function readJsonResponse(response) {
  try {
    return await response.json()
  } catch {
    throw new Error(`Unexpected response from local API (HTTP ${response.status}).`)
  }
}

async function main() {
  const identifier = await readIdentifier()
  const accessKey = await readAccessKey()
  if (!identifier || !accessKey) {
    throw new Error('Identifier and access key are required.')
  }

  const loginResponse = await fetch(`${apiBaseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, accessKey }),
  })
  const loginBody = await readJsonResponse(loginResponse)
  if (!loginResponse.ok || loginBody.status !== 'ok') {
    throw new Error(`Login failed (HTTP ${loginResponse.status}).`)
  }

  const setCookie = loginResponse.headers.get('set-cookie')
  const sessionCookie = setCookie?.split(';', 1)[0]
  if (!sessionCookie?.startsWith('portal_session=')) {
    throw new Error('Login succeeded, but the session cookie was not set.')
  }
  console.log('Login: OK')

  try {
    const sessionResponse = await fetch(`${apiBaseUrl}/api/auth/session`, {
      headers: { Cookie: sessionCookie },
    })
    const sessionBody = await readJsonResponse(sessionResponse)
    if (!sessionResponse.ok || sessionBody.status !== 'ok') {
      throw new Error(`Session check failed (HTTP ${sessionResponse.status}).`)
    }
    console.log('Session: OK')
  } finally {
    const logoutResponse = await fetch(`${apiBaseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: sessionCookie },
    })
    const logoutBody = await readJsonResponse(logoutResponse)
    if (!logoutResponse.ok || logoutBody.status !== 'ok') {
      throw new Error(`Logout failed (HTTP ${logoutResponse.status}).`)
    }
  }

  const finalSessionResponse = await fetch(`${apiBaseUrl}/api/auth/session`, {
    headers: { Cookie: sessionCookie },
  })
  const finalSessionBody = await readJsonResponse(finalSessionResponse)
  if (finalSessionResponse.status !== 401 || finalSessionBody.status !== 'unauthenticated') {
    throw new Error('The session remained active after logout.')
  }
  console.log('Logout and session invalidation: OK')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Authentication check failed.')
  process.exitCode = 1
})
