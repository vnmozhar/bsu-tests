import type { IncomingMessage, ServerResponse } from 'node:http'
import { getDatabase } from '../server/mongodb.js'
import { getPublishedTests, type QuestionSource } from '../server/legacy-tests.js'
import { getRequestIdentity } from '../server/request-identity.js'
import { sendJson } from '../server/http.js'
import { getAccessibleTestIds } from '../server/assignments.js'

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET')
    sendJson(response, 405, { status: 'method_not_allowed' })
    return
  }

  try {
    const database = await getDatabase()
    const identity = await getRequestIdentity(database, request, response)
    if (!identity) return

    const tests = await getPublishedTests(
      database,
      identity.testBankId,
      identity.tenantId
    )
    const sourceMap = new Map<string, QuestionSource>()
    sourceMap.set('all', {
      key: 'all',
      label: 'Все вопросы',
      count: tests.reduce((sum, test) => sum + test.questionCount, 0),
    })

    const accessibleAssignments = await getAccessibleTestIds(
      database,
      identity.tenantId,
      identity.testBankId,
      identity.identifier
    )
    const allAssignments = await database.collection('testAssignments').countDocuments({
      tenantId: identity.tenantId,
      testBankId: identity.testBankId,
      status: 'active',
    })
    const assignedTestIds = allAssignments > 0
      ? new Set((await database.collection('testAssignments').find({
          tenantId: identity.tenantId,
          testBankId: identity.testBankId,
          status: 'active',
        }).toArray()).map((assignment) => String(assignment.testId)))
      : new Set<string>()
    for (const test of tests) {
      if (assignedTestIds.has(test._id) && !accessibleAssignments.has(test._id)) continue
      const subjectKey = `subject:${test.subjectId}`
      const subject = sourceMap.get(subjectKey) ?? {
        key: subjectKey,
        label: test.subject,
        count: 0,
        subjectId: test.subjectId,
      }
      subject.count += test.questionCount
      sourceMap.set(subjectKey, subject)
      sourceMap.set(`test:${test._id}`, {
        key: `test:${test._id}`,
        label: test.title,
        count: test.questionCount,
        subjectId: test.subjectId,
        testId: test._id,
      })
    }

    sendJson(response, 200, { status: 'ok', sources: [...sourceMap.values()] })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Catalog request failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
