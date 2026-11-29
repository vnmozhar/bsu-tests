import { randomUUID } from 'node:crypto'
import { config } from 'dotenv'
import { MongoClient } from 'mongodb'

const VALID_ROLES = new Set(['learner', 'editor', 'admin'])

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

function getLegacyRole(role) {
  if (role === undefined) return 'learner'
  if (VALID_ROLES.has(role)) return role
  throw new Error('A legacy identity has an unsupported tenant role.')
}

function printUsage() {
  console.log(
    'Usage: npm run migrate:tenants -- --superadmin-identifier <id> [--apply]\n' +
      'Without --apply, validates and prints the migration plan without writing data.'
  )
}

const { help, apply, options } = parseArguments(process.argv.slice(2))
if (help) {
  printUsage()
  process.exit(0)
}

const superadminIdentifier = normalizeIdentifier(
  options.get('superadmin-identifier') ?? '',
  'superadmin-identifier'
)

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
  const [identityDocuments, tenantDocuments, testBankDocuments] = await Promise.all([
    database.collection('accessIdentities').find({}).toArray(),
    database.collection('tenants').find({}).toArray(),
    database.collection('testBanks').find({}, { projection: { _id: 1 } }).toArray(),
  ])
  const identities = identityDocuments
  const tenantsById = new Map(tenantDocuments.map((tenant) => [tenant._id, tenant]))
  const testBankIds = new Set(testBankDocuments.map((bank) => bank._id))
  const testBankByTenant = new Map()
  const plannedIdentities = []
  let rootIdentity = null

  for (const identity of identities) {
    if (identity.identifier === superadminIdentifier) rootIdentity = identity

    const memberships = Array.isArray(identity.memberships)
      ? identity.memberships.map((membership) => {
          if (
            typeof membership?.tenantId !== 'string' ||
            !VALID_ROLES.has(membership.role)
          ) {
            throw new Error(`Identity "${identity.identifier}" has an invalid membership.`)
          }
          return { tenantId: membership.tenantId, role: membership.role }
        })
      : []

    if (identity.tenantId || identity.testBankId) {
      if (!identity.tenantId || !identity.testBankId) {
        throw new Error(`Legacy identity "${identity.identifier}" has incomplete tenant data.`)
      }

      const tenantId = identity.tenantId
      const testBankId = identity.testBankId
      const existingTenant = tenantsById.get(tenantId)
      const currentBankId = testBankByTenant.get(tenantId) ?? existingTenant?.testBankId
      if (currentBankId && currentBankId !== testBankId) {
        throw new Error(`Tenant "${tenantId}" is linked to conflicting test banks.`)
      }
      if (!testBankIds.has(testBankId)) {
        throw new Error(`Test bank "${testBankId}" for tenant "${tenantId}" does not exist.`)
      }
      testBankByTenant.set(tenantId, testBankId)

      const existingMembership = memberships.find((membership) => membership.tenantId === tenantId)
      const legacyMembership = { tenantId, role: getLegacyRole(identity.role) }
      if (existingMembership && existingMembership.role !== legacyMembership.role) {
        throw new Error(`Identity "${identity.identifier}" has conflicting roles for "${tenantId}".`)
      }
      if (!existingMembership) memberships.push(legacyMembership)
    }

    if (new Set(memberships.map((membership) => membership.tenantId)).size !== memberships.length) {
      throw new Error(`Identity "${identity.identifier}" has duplicate tenant memberships.`)
    }
    plannedIdentities.push({ identity, memberships })
  }

  if (!rootIdentity || rootIdentity.status !== 'active') {
    throw new Error(`Active superadmin identity "${superadminIdentifier}" was not found.`)
  }

  for (const { identity, memberships } of plannedIdentities) {
    for (const membership of memberships) {
      const tenant = tenantsById.get(membership.tenantId)
      const inferredTestBankId =
        testBankByTenant.get(membership.tenantId) ?? tenant?.testBankId
      if (!tenant && !inferredTestBankId) {
        throw new Error(
          `Membership tenant "${membership.tenantId}" for "${identity.identifier}" has no tenant record.`
        )
      }
      if (inferredTestBankId && !testBankIds.has(inferredTestBankId)) {
        throw new Error(`Test bank "${inferredTestBankId}" does not exist.`)
      }
      if (inferredTestBankId) testBankByTenant.set(membership.tenantId, inferredTestBankId)
    }
  }

  const newTenantCount = [...testBankByTenant.keys()].filter((id) => !tenantsById.has(id)).length
  console.log(
    `Migration plan: ${plannedIdentities.length} identities, ${testBankByTenant.size} tenant mappings, ${newTenantCount} tenant records to create, superadmin "${superadminIdentifier}".`
  )

  if (!apply) {
    console.log('Dry run only. Add --apply to write the changes.')
  } else {
    const session = client.startSession()
    try {
      await session.withTransaction(async () => {
        const now = new Date()
        for (const [tenantId, testBankId] of testBankByTenant) {
          const existingTenant = tenantsById.get(tenantId)
          await database.collection('tenants').updateOne(
            { _id: tenantId },
            {
              $set: { testBankId },
              ...(!existingTenant
                ? { $setOnInsert: { name: tenantId, createdAt: now } }
                : {}),
            },
            { upsert: true, session }
          )
        }

        for (const { identity, memberships } of plannedIdentities) {
          const update = {
            $set: {
              memberships,
              ...(identity.identifier === superadminIdentifier
                ? { systemRole: 'superadmin' }
                : {}),
            },
            $unset: { tenantId: '', testBankId: '', role: '' },
          }
          await database.collection('accessIdentities').updateOne(
            { _id: identity._id },
            update,
            { session }
          )
        }

        await database.collection('auditEvents').insertOne(
          {
            eventType: 'admin.tenant_migration_applied',
            occurredAt: now,
            tenantId: null,
            accessIdentityId: rootIdentity._id.toHexString(),
            outcome: 'success',
            requestId: randomUUID(),
            ipAddress: null,
            details: {
              identityCount: plannedIdentities.length,
              tenantCount: testBankByTenant.size,
              superadminIdentifier,
            },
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
  console.error(`Tenant migration failed: ${message}`)
  process.exitCode = 1
} finally {
  await client.close()
}
