import { randomUUID } from 'node:crypto'
import { config } from 'dotenv'
import { MongoClient } from 'mongodb'

function parseArguments(argumentsList) {
  const options = new Map()
  let apply = false

  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index]
    if (argument === '--help') return { help: true, apply, options }
    if (argument === '--apply') {
      if (apply) throw new Error('Duplicate --apply option.')
      apply = true
      continue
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
  return { help: false, apply, options }
}

function normalizeIdentifier(value, optionName) {
  const normalized = value.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(normalized)) {
    throw new Error(`--${optionName} must be a valid 3-64 character identifier.`)
  }
  return normalized
}

function printUsage() {
  console.log(
    'Usage: npm run migrate:test-ownership -- --tenant-id <id> --author <id> [--apply]\n' +
      'Without --apply, prints the migration plan without writing data.'
  )
}

const { help, apply, options } = parseArguments(process.argv.slice(2))
if (help) {
  printUsage()
  process.exit(0)
}

const tenantId = normalizeIdentifier(options.get('tenant-id') ?? '', 'tenant-id')
const author = normalizeIdentifier(options.get('author') ?? '', 'author')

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
  const database = client.db(databaseName)
  const tenant = await database.collection('tenants').findOne({ _id: tenantId })
  if (typeof tenant?.testBankId !== 'string') {
    throw new Error(`Tenant "${tenantId}" does not have a test bank.`)
  }
  const authorIdentity = await database.collection('accessIdentities').findOne({
    identifier: author,
    status: 'active',
  })
  if (!authorIdentity) {
    throw new Error(`Active access identity "${author}" was not found.`)
  }

  const tests = database.collection('tests')
  const versions = database.collection('testVersions')
  const drafts = database.collection('testDrafts')
  const missingTenant = { $or: [{ tenantId: { $exists: false } }, { tenantId: null }] }
  const missingAuthor = { $or: [{ author: { $exists: false } }, { author: null }] }

  const [unownedTests, ownedTests] = await Promise.all([
    tests.find({ testBankId: tenant.testBankId, ...missingTenant }, { projection: { _id: 1 } }).toArray(),
    tests.find({ testBankId: tenant.testBankId, tenantId }, { projection: { _id: 1, author: 1 } }).toArray(),
  ])
  const unownedTestIds = unownedTests.map((test) => test._id)
  const tenantTestIds = [...new Set([...unownedTestIds, ...ownedTests.map((test) => test._id)])]
  const ownedTestsMissingAuthor = ownedTests
    .filter((test) => typeof test.author !== 'string' || !test.author)
    .map((test) => test._id)

  const [unownedVersions, ownedVersionsMissingAuthor, unownedDrafts, ownedDraftsMissingAuthor] =
    tenantTestIds.length
      ? await Promise.all([
          versions.find({
            testBankId: tenant.testBankId,
            testId: { $in: tenantTestIds },
            ...missingTenant,
          }, { projection: { _id: 1 } }).toArray(),
          versions.find({
            testBankId: tenant.testBankId,
            testId: { $in: tenantTestIds },
            tenantId,
            ...missingAuthor,
          }, { projection: { _id: 1 } }).toArray(),
          drafts.find({
            testBankId: tenant.testBankId,
            _id: { $in: tenantTestIds },
            ...missingTenant,
          }, { projection: { _id: 1 } }).toArray(),
          drafts.find({
            testBankId: tenant.testBankId,
            _id: { $in: tenantTestIds },
            tenantId,
            ...missingAuthor,
          }, { projection: { _id: 1 } }).toArray(),
        ])
      : [[], [], [], []]

  const counts = {
    tests: unownedTests.length + ownedTestsMissingAuthor.length,
    testVersions: unownedVersions.length + ownedVersionsMissingAuthor.length,
    testDrafts: unownedDrafts.length + ownedDraftsMissingAuthor.length,
  }
  console.log(
    `Migration plan for tenant "${tenantId}" (bank "${tenant.testBankId}"), ` +
      `author "${author}": ${counts.tests} tests, ${counts.testVersions} versions, ` +
      `${counts.testDrafts} drafts.`
  )

  if (!apply) {
    console.log('Dry run only. Add --apply to write the changes.')
  } else {
    const session = client.startSession()
    try {
      await session.withTransaction(async () => {
        const now = new Date()
        if (unownedTestIds.length) {
          await tests.updateMany(
            {
              _id: { $in: unownedTestIds },
              testBankId: tenant.testBankId,
              ...missingTenant,
            },
            { $set: { tenantId, author } },
            { session }
          )
        }
        if (ownedTestsMissingAuthor.length) {
          await tests.updateMany(
            {
              _id: { $in: ownedTestsMissingAuthor },
              testBankId: tenant.testBankId,
              tenantId,
              ...missingAuthor,
            },
            { $set: { author } },
            { session }
          )
        }

        if (unownedVersions.length) {
          await versions.updateMany(
            {
              _id: { $in: unownedVersions.map((version) => version._id) },
              testBankId: tenant.testBankId,
              ...missingTenant,
            },
            { $set: { tenantId, author } },
            { session }
          )
        }
        if (ownedVersionsMissingAuthor.length) {
          await versions.updateMany(
            {
              _id: { $in: ownedVersionsMissingAuthor.map((version) => version._id) },
              testBankId: tenant.testBankId,
              tenantId,
              ...missingAuthor,
            },
            { $set: { author } },
            { session }
          )
        }

        if (unownedDrafts.length) {
          await drafts.updateMany(
            {
              _id: { $in: unownedDrafts.map((draft) => draft._id) },
              testBankId: tenant.testBankId,
              ...missingTenant,
            },
            { $set: { tenantId, author } },
            { session }
          )
        }
        if (ownedDraftsMissingAuthor.length) {
          await drafts.updateMany(
            {
              _id: { $in: ownedDraftsMissingAuthor.map((draft) => draft._id) },
              testBankId: tenant.testBankId,
              tenantId,
              ...missingAuthor,
            },
            { $set: { author } },
            { session }
          )
        }

        await database.collection('auditEvents').insertOne(
          {
            eventType: 'admin.test_ownership_migration_applied',
            occurredAt: now,
            tenantId,
            accessIdentityId: authorIdentity._id.toHexString(),
            outcome: 'success',
            requestId: randomUUID(),
            ipAddress: null,
            details: { ...counts, testBankId: tenant.testBankId, author },
          },
          { session }
        )
      })
    } finally {
      await session.endSession()
    }
    console.log('Migration applied successfully.')
  }
} catch (error) {
  const message = error instanceof Error ? error.message : 'Unknown error'
  console.error(`Test ownership migration failed: ${message}`)
  process.exitCode = 1
} finally {
  await client.close()
}
