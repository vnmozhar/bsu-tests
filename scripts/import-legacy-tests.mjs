import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { config } from 'dotenv'
import { MongoClient } from 'mongodb'

function parseArguments(argumentsList) {
  const options = new Map()
  let dryRun = false

  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index]

    if (argument === '--help') return { help: true, dryRun, options }
    if (argument === '--dry-run') {
      dryRun = true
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

  return { help: false, dryRun, options }
}

function normalizeSlug(value, optionName) {
  const normalized = value.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(normalized)) {
    throw new Error(`--${optionName} must be 3-64 characters: letters, numbers, ".", "_" or "-".`)
  }
  return normalized
}

function hash(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function labelFromName(name) {
  return name
    .split(/[-_]/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

function validateQuestions(value, sourceFile) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${sourceFile}: expected a non-empty array of questions.`)
  }

  const questionIds = new Set()
  return value.map((question, index) => {
    const location = `${sourceFile}: question ${index + 1}`
    if (!question || typeof question !== 'object' || Array.isArray(question)) {
      throw new Error(`${location}: expected an object.`)
    }
    if (
      !Number.isSafeInteger(question.id) ||
      typeof question.question !== 'string' ||
      !question.question.trim() ||
      !['single', 'multiple'].includes(question.selection) ||
      !question.options ||
      typeof question.options !== 'object' ||
      Array.isArray(question.options) ||
      !Array.isArray(question.correct_answer) ||
      typeof question.explanation !== 'string'
    ) {
      throw new Error(`${location}: unsupported question structure.`)
    }
    if (questionIds.has(question.id)) {
      throw new Error(`${location}: duplicate question ID ${question.id}.`)
    }
    questionIds.add(question.id)

    const optionEntries = Object.entries(question.options)
    if (
      optionEntries.length < 1 ||
      optionEntries.some(([key, text]) => !key || typeof text !== 'string')
    ) {
      throw new Error(`${location}: expected at least two valid options.`)
    }

    if (
      question.selection === 'single' &&
      question.correct_answer.length > 1
    ) {
      throw new Error(`${location}: a single-select question has multiple correct answers.`)
    }
    if (
      new Set(question.correct_answer).size !== question.correct_answer.length ||
      question.correct_answer.some(
        (answer) => typeof answer !== 'string' || !Object.hasOwn(question.options, answer)
      )
    ) {
      throw new Error(`${location}: answer keys must reference unique option keys.`)
    }

    return {
      id: question.id,
      question: question.question,
      selection: question.selection,
      options: question.options,
      correct_answer: question.correct_answer,
      explanation: question.explanation,
    }
  })
}

function printUsage() {
  console.log(
    'Usage: npm run import:legacy-tests -- --test-bank-id <id> --tenant-id <id> --author <id> [--dry-run]'
  )
}

const { help, dryRun, options } = parseArguments(process.argv.slice(2))
if (help) {
  printUsage()
  process.exit(0)
}

const testBankId = normalizeSlug(options.get('test-bank-id') ?? '', 'test-bank-id')
const tenantId = normalizeSlug(options.get('tenant-id') ?? '', 'tenant-id')
const author = normalizeSlug(options.get('author') ?? '', 'author')
const dataDirectory = path.resolve('src/data')
const fileNames = (await readdir(dataDirectory))
  .filter((fileName) => fileName.endsWith('.json'))
  .sort((left, right) => left.localeCompare(right))
if (fileNames.length === 0) throw new Error('No JSON test files found in src/data.')

const imports = []
for (const fileName of fileNames) {
  const separatorIndex = fileName.indexOf('__')
  if (separatorIndex < 1) {
    throw new Error(`${fileName}: expected filename format <subject>__<test>.json.`)
  }

  const sourceFile = fileName
  const baseName = fileName.slice(0, -'.json'.length)
  const subject = baseName.slice(0, separatorIndex)
  const title = labelFromName(baseName.slice(separatorIndex + 2))
  const raw = await readFile(path.join(dataDirectory, fileName), 'utf8')
  const questions = validateQuestions(JSON.parse(raw), sourceFile)
  const checksum = hash(JSON.stringify(questions))
  const subjectId =
    `legacy-subject-${hash(`${tenantId}\0${testBankId}\0${subject}`).slice(0, 24)}`
  const testId = `legacy-test-${hash(`${tenantId}\0${testBankId}\0${baseName}`).slice(0, 24)}`

  imports.push({
    sourceFile,
    subject,
    subjectId,
    title,
    testId,
    checksum,
    questions,
  })
}

const questionCount = imports.reduce((sum, item) => sum + item.questions.length, 0)
if (dryRun) {
  console.log(
    `Validated ${imports.length} test files and ${questionCount} questions for ` +
      `tenant ${tenantId}, bank ${testBankId}, author ${author}.`
  )
  process.exit(0)
}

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
  const testBank = await database.collection('testBanks').findOne({ _id: testBankId })
  if (!testBank) {
    throw new Error(`Test bank "${testBankId}" does not exist. Create an access identity first.`)
  }
  const tenant = await database.collection('tenants').findOne({ _id: tenantId })
  if (!tenant || tenant.testBankId !== testBankId) {
    throw new Error(`Tenant "${tenantId}" is not assigned to test bank "${testBankId}".`)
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
  await tests.createIndex({ testBankId: 1, subjectId: 1, status: 1 })
  await versions.createIndex({ testId: 1, checksum: 1 }, { unique: true })

  for (const item of imports) {
    await database.collection('subjects').updateOne(
      { _id: item.subjectId },
      {
        $setOnInsert: {
          testBankId,
          tenantId,
          name: item.subject,
          sourceType: 'legacy-json',
          createdAt: new Date(),
        },
      },
      { upsert: true }
    )

    const existingTest = await tests.findOne(
      {
        testBankId,
        tenantId,
        sourceFile: item.sourceFile,
        sourceType: 'legacy-json',
      },
      { projection: { _id: 1 } }
    )
    const testId = typeof existingTest?._id === 'string' ? existingTest._id : item.testId
    const versionId =
      `legacy-version-${hash(`${tenantId}\0${testId}`).slice(0, 24)}-${item.checksum.slice(0, 20)}`

    let version = await versions.findOne({
      testId,
      checksum: item.checksum,
      tenantId,
    })

    if (!version) {
      const latestVersion = await versions.findOne(
        { testId, tenantId },
        { sort: { version: -1 }, projection: { version: 1 } }
      )
      const nextVersion = (latestVersion?.version ?? 0) + 1
      const publishedAt = new Date()
      await versions.insertOne({
        _id: versionId,
        testId,
        testBankId,
        tenantId,
        author,
        version: nextVersion,
        checksum: item.checksum,
        schemaVersion: 1,
        format: 'legacy-multiple-choice',
        questions: item.questions,
        publishedAt,
      })
      version = { _id: versionId, version: nextVersion }
    }

    await tests.updateOne(
      { _id: testId, testBankId, tenantId },
      {
        $set: {
          testBankId,
          tenantId,
          author,
          subjectId: item.subjectId,
          subject: item.subject,
          title: item.title,
          sourceFile: item.sourceFile,
          sourceType: 'legacy-json',
          questionCount: item.questions.length,
          activeVersionId: version._id,
          status: 'published',
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true }
    )
  }

  console.log(
    `Imported ${imports.length} tests and ${questionCount} questions for ` +
      `tenant ${tenantId} into ${testBankId}, author ${author}.`
  )
} catch (error) {
  const errorName = error instanceof Error ? error.name : 'UnknownError'
  console.error(`Legacy test import failed (${errorName}).`)
  process.exitCode = 1
} finally {
  await client.close()
}
