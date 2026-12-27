import type { IncomingMessage, ServerResponse } from 'node:http'
import { getGamificationProfile, ensureGamificationIndexes } from '../../server/gamification.js'
import { getRequestIdentity } from '../../server/request-identity.js'
import { getDatabase } from '../../server/mongodb.js'
import { sendJson } from '../../server/http.js'
import { GAMIFICATION_BADGES } from '../../server/gamification-badges.js'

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
    if (identity.role !== 'learner') {
      sendJson(response, 403, { status: 'gamification_learners_only' })
      return
    }

    await ensureGamificationIndexes(database)
    const profile = await getGamificationProfile(database, identity)
    sendJson(response, 200, {
      status: 'ok',
      profile,
      badges: GAMIFICATION_BADGES.map((badge) => ({
        ...badge,
        earned: profile.badges.includes(badge.id),
      })),
    })
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError'
    console.error(`Gamification profile failed (${errorName}).`)
    sendJson(response, 503, { status: 'unavailable' })
  }
}
