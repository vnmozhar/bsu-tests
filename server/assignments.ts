import type { Db } from 'mongodb'

export async function getAccessibleTestIds(
  database: Db,
  tenantId: string,
  testBankId: string,
  identityIdentifier: string
): Promise<Set<string>> {
  const assignments = await database.collection('testAssignments').find({
    tenantId,
    testBankId,
    status: 'active',
  }).toArray()
  if (assignments.length === 0) return new Set()

  const restrictedTestIds = new Set(assignments.map((assignment) => String(assignment.testId)))
  const cohorts = await database.collection('cohorts').find({
    tenantId,
    testBankId,
  }).toArray()
  const cohortById = new Map(cohorts.map((cohort) => [String(cohort._id), cohort]))
  const accessible = new Set<string>()
  for (const assignment of assignments) {
    const cohort = cohortById.get(String(assignment.cohortId))
    if (cohort && Array.isArray(cohort.identityIdentifiers) &&
        (cohort.identityIdentifiers as unknown[]).includes(identityIdentifier)) {
      accessible.add(String(assignment.testId))
    }
  }
  return restrictedTestIds.size > 0 ? accessible : new Set()
}

export async function isTestVisibleToIdentity(
  database: Db,
  tenantId: string,
  testBankId: string,
  identityIdentifier: string,
  testId: string
): Promise<boolean> {
  const restrictedAssignments = await database.collection('testAssignments').find({
    tenantId,
    testBankId,
    status: 'active',
  }).toArray()
  if (restrictedAssignments.length === 0) return true
  const isRestricted = restrictedAssignments.some((assignment) => String(assignment.testId) === testId)
  if (!isRestricted) return true
  const cohortIds = restrictedAssignments
    .filter((assignment) => String(assignment.testId) === testId)
    .map((assignment) => String(assignment.cohortId))
  if (cohortIds.length === 0) return false
  const cohorts = await database.collection('cohorts').find({
    _id: { $in: cohortIds },
    tenantId,
    testBankId,
  } as never).toArray()
  return cohorts.some((cohort) => Array.isArray(cohort.identityIdentifiers) &&
    (cohort.identityIdentifiers as unknown[]).includes(identityIdentifier))
}
