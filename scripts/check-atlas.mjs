import { config } from 'dotenv'
import { MongoClient } from 'mongodb'

config({ path: '.env.local' })

const uri = process.env.MONGODB_URI
const databaseName = process.env.MONGODB_DB_NAME

if (!uri || !databaseName) {
  console.error('Set MONGODB_URI and MONGODB_DB_NAME in the root .env.local file.')
  process.exit(1)
}

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 })

try {
  await client.connect()
  await client.db(databaseName).command({ ping: 1 })
  console.log(`Atlas connection succeeded for database "${databaseName}".`)
} catch (error) {
  const errorName = error instanceof Error ? error.name : 'UnknownError'
  console.error(
    `Atlas connection failed (${errorName}). Check the URI, password encoding, Atlas IP access list, and database-user permissions. Connection details were not printed.`
  )
  process.exitCode = 1
} finally {
  await client.close()
}
