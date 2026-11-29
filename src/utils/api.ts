export class ApiError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly status: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function apiRequest<T extends { status: string }>(
  path: string,
  init?: RequestInit
): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      ...init,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    })
  } catch {
    throw new ApiError('Не удалось связаться с сервером.', 0, 'network_error')
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new ApiError('Сервер вернул некорректный ответ.', response.status, 'invalid_response')
  }

  if (!isRecord(body) || typeof body.status !== 'string') {
    throw new ApiError('Сервер вернул некорректный ответ.', response.status, 'invalid_response')
  }
  if (!response.ok) {
    if (
      response.status === 401 &&
      path !== '/api/auth/login' &&
      path !== '/api/auth/session'
    ) {
      window.dispatchEvent(new Event('portal:session-expired'))
    }
    const errorMessage =
      typeof body.message === 'string' ? body.message : 'Запрос не выполнен.'
    throw new ApiError(errorMessage, response.status, body.status)
  }

  return body as T
}
