import type { IncomingMessage, ServerResponse } from 'node:http'
import { getDatabase } from '../server/mongodb.js'

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Type', 'application/json; charset=utf-8')

  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET')
    response.statusCode = 405
    response.end(JSON.stringify({ status: 'method_not_allowed' }))
    return
  }

  try {
    const database = await getDatabase()
    await database.command({ ping: 1 })

    response.statusCode = 200
    response.end(JSON.stringify({ status: 'ok' }))
  } catch (error) {
    const missingVariables = ['MONGODB_URI', 'MONGODB_DB_NAME'].filter(
      (name) => !process.env[name]
    )

    if (missingVariables.length > 0) {
      console.error(
        `MongoDB health check failed: missing ${missingVariables.join(', ')}.`
      )
    } else {
      const errorName = error instanceof Error ? error.name : 'UnknownError'
      console.error(`MongoDB health check failed (${errorName}).`)
    }

    response.statusCode = 503
    response.end(JSON.stringify({ status: 'unavailable' }))
  }
}
