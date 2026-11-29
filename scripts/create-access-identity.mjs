import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { config } from 'dotenv'
import { MongoClient } from 'mongodb'

const ROLE_VALUES = new Set(['learner', 'admin'])

function parseArguments(argumentsList) {
  const options = new Map()

  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index]

    if (argument === '--help') {
      return { help: true, options }
    }

    if (!argument.startsWith('--')) {
      throw new Error('Arguments must use --option value format.')
    }

    const option = argument.slice(2)
    const value = argumentsList[index + 1]
    if (!value || value.startsWith('--') || options.has(option)) {
      throw new Error(`Missing or duplicate value for --${option}.`)
    }

    options.set(option, value)
    index += 1
  }

  return { help: false, options }
}

function normalizeSlug(value, optionName) {
  const normalized = value.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(normalized)) {
    throw new Error(`--${optionName} must be 3-64 characters: letters, numbers, ".", "_" or "-".`)
  }
  return normalized
}

function printUsage() {
  console.log(
    'Usage: npm run create:identity -- --identifier <id> --tenant-id <id> --test-bank-id <id> [--role learner|admin]'
  )
}

const { help, options } = parseArguments(process.argv.slice(2))
if (help) {
  printUsage()
  process.exit(0)
}

const identifier = normalizeSlug(options.get('identifier') ?? '', 'identifier')
const tenantId = normalizeSlug(options.get('tenant-id') ?? '', 'tenant-id')
const testBankId = normalizeSlug(options.get('test-bank-id') ?? '', 'test-bank-id')
const role = options.get('role') ?? 'learner'

if (!ROLE_VALUES.has(role)) {
  throw new Error('--role must be learner or admin.')
}

config({ path: '.env.local' })

const uri = process.env.MONGODB_URI
const databaseName = process.env.MONGODB_DB_NAME
if (!uri || !databaseName) {
  console.error('Set MONGODB_URI and MONGODB_DB_NAME in the root .env.local file.')
  process.exit(1)
}

const accessKey = randomBytes(32).toString('base64url')
const accessKeyHash = createHash('sha256').update(accessKey, 'utf8').digest('hex')
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 })

try {
  await client.connect()
  const database = client.db(databaseName)
  const identities = database.collection('accessIdentities')
  await identities.createIndex({ identifier: 1 }, { unique: true })
  await database.collection('auditEvents').createIndex(
    { occurredAt: 1 },
    { expireAfterSeconds: 90 * 24 * 60 * 60 }
  )

  if (await identities.findOne({ identifier })) {
    console.error('An access identity with this identifier already exists.')
    process.exitCode = 1
  } else {
    const createdAt = new Date()
    await database.collection('tenants').updateOne(
      { _id: tenantId },
      { $setOnInsert: { name: tenantId, createdAt } },
      { upsert: true }
    )
    await database.collection('testBanks').updateOne(
      { _id: testBankId },
      { $setOnInsert: { name: testBankId, createdAt } },
      { upsert: true }
    )
    const identity = await identities.insertOne({
      identifier,
      accessKeyHash,
      tenantId,
      testBankId,
      role,
      status: 'active',
      createdAt,
    })

    try {
      await database.collection('auditEvents').insertOne({
        eventType: 'auth.access_identity_created',
        occurredAt: createdAt,
        tenantId,
        accessIdentityId: identity.insertedId.toHexString(),
        outcome: 'success',
        requestId: randomUUID(),
        ipAddress: null,
      })
    } catch (error) {
      await identities.deleteOne({ _id: identity.insertedId })
      throw error
    }

    console.log(`Access identity created.
Identifier: ${identifier}
Access key (shown once): ${accessKey}
Store the key securely; it cannot be recovered from the database.`)
  }
} catch (error) {
  const errorName = error instanceof Error ? error.name : 'UnknownError'
  console.error(`Access identity creation failed (${errorName}).`)
  process.exitCode = 1
} finally {
  await client.close()
}
