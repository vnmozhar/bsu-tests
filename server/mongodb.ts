import { MongoClient, type Db } from 'mongodb'

let clientPromise: Promise<MongoClient> | undefined

export function getDatabaseErrorSummary(error: unknown): string {
  if (!(error instanceof Error)) return 'UnknownError'

  const details: string[] = []
  if ('code' in error && typeof error.code === 'number') {
    details.push(`code=${error.code}`)
  }
  if ('codeName' in error && typeof error.codeName === 'string') {
    details.push(`codeName=${error.codeName}`)
  }
  const message = error.message
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, '[redacted-connection-string]')
    .replace(/\b(password|passwd|pwd)\s*[:=]\s*[^,\s;]+/gi, '$1=[redacted]')

  return `${error.name}${details.length ? ` ${details.join(' ')}` : ''}: ${message}`
}

export async function getMongoClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI
  const databaseName = process.env.MONGODB_DB_NAME

  if (!uri || !databaseName) {
    throw new Error('MONGODB_URI and MONGODB_DB_NAME must be set.')
  }

  if (!clientPromise) {
    const connection = new MongoClient(uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 10_000,
    }).connect()

    clientPromise = connection.catch((error: unknown) => {
      clientPromise = undefined
      throw error
    })
  }

  return clientPromise
}

export async function getDatabase(): Promise<Db> {
  const databaseName = process.env.MONGODB_DB_NAME
  if (!databaseName) {
    throw new Error('MONGODB_DB_NAME must be set.')
  }

  return (await getMongoClient()).db(databaseName)
}
