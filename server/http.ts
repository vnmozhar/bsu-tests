import type { IncomingMessage, ServerResponse } from 'node:http'

const MAX_JSON_BODY_BYTES = 4_096

export class HttpInputError extends Error {
  constructor(
    readonly statusCode: 400 | 413 | 415,
    message: string
  ) {
    super(message)
    this.name = 'HttpInputError'
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpInputError(400, 'Request body must be valid JSON.')
  }
}

export async function readJsonBody(
  request: IncomingMessage,
  maxBytes = MAX_JSON_BODY_BYTES
): Promise<unknown> {
  const contentType = request.headers['content-type']
  if (
    typeof contentType !== 'string' ||
    !contentType.toLowerCase().startsWith('application/json')
  ) {
    throw new HttpInputError(415, 'Content-Type must be application/json.')
  }

  const contentLength = request.headers['content-length']
  if (typeof contentLength === 'string' && Number(contentLength) > maxBytes) {
    throw new HttpInputError(413, 'Request body is too large.')
  }

  const parsedBody = (request as IncomingMessage & { body?: unknown }).body
  if (parsedBody !== undefined) {
    const serialized =
      typeof parsedBody === 'string'
        ? parsedBody
        : Buffer.isBuffer(parsedBody)
          ? parsedBody.toString('utf8')
          : JSON.stringify(parsedBody)
    if (serialized && Buffer.byteLength(serialized, 'utf8') > maxBytes) {
      throw new HttpInputError(413, 'Request body is too large.')
    }
    if (typeof parsedBody === 'string') return parseJson(parsedBody)
    if (Buffer.isBuffer(parsedBody)) return parseJson(serialized)
    return parsedBody
  }

  const chunks: Buffer[] = []
  let totalBytes = 0

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    totalBytes += buffer.length
    if (totalBytes > maxBytes) {
      throw new HttpInputError(413, 'Request body is too large.')
    }
    chunks.push(buffer)
  }

  if (chunks.length === 0) {
    throw new HttpInputError(400, 'Request body is required.')
  }

  return parseJson(Buffer.concat(chunks).toString('utf8'))
}

export function sendJson(
  response: ServerResponse,
  statusCode: number,
  body: Record<string, unknown>
): void {
  response.statusCode = statusCode
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(body))
}
