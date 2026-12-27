import type { ClientSession, Db } from 'mongodb'
import type { ActiveAccessIdentity } from './auth.js'
import { GAMIFICATION_BADGES } from './gamification-badges.js'

export type GamificationEventType = 'learning_answer' | 'quiz_submission'

export interface GamificationProfileDocument {
  _id: string
  accessIdentityId: ActiveAccessIdentity['_id']
  tenantId: string
  testBankId: string
  xp: number
  level: number
  dailyGoal: number
  dailyActions: number
  dailyXp: number
  dailyDate: string
  goalCompletedDate?: string
  streak: number
  longestStreak: number
  learningAnswers: number
  quizSubmissions: number
  badges: string[]
  createdAt: Date
  updatedAt: Date
}

export interface GamificationEventDocument {
  _id: string
  eventKey: string
  accessIdentityId: ActiveAccessIdentity['_id']
  tenantId: string
  testBankId: string
  type: GamificationEventType
  sourceId: string
  xp: number
  actions: number
  occurredAt: Date
}

export interface GamificationBadgeAwardDocument {
  _id: string
  profileId: string
  badgeId: string
  accessIdentityId: ActiveAccessIdentity['_id']
  tenantId: string
  testBankId: string
  awardedAt: Date
}

export interface GamificationProfile {
  xp: number
  level: number
  dailyGoal: number
  dailyActions: number
  dailyXp: number
  streak: number
  longestStreak: number
  badges: string[]
}

const DAILY_GOAL = 10
const DAILY_XP_CAP = 100
let gamificationIndexesPromise: Promise<void> | undefined

function utcDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function previousUtcDate(date: string): string {
  const value = new Date(`${date}T00:00:00.000Z`)
  value.setUTCDate(value.getUTCDate() - 1)
  return utcDate(value)
}

export function toGamificationProfile(profile: GamificationProfileDocument): GamificationProfile {
  return {
    xp: profile.xp,
    level: profile.level,
    dailyGoal: profile.dailyGoal,
    dailyActions: profile.dailyActions,
    dailyXp: profile.dailyXp,
    streak: profile.streak,
    longestStreak: profile.longestStreak,
    badges: profile.badges,
  }
}

export async function ensureGamificationIndexes(database: Db): Promise<void> {
  if (!gamificationIndexesPromise) {
    gamificationIndexesPromise = Promise.all([
      database.collection('gamificationProfiles').createIndex(
        { tenantId: 1, testBankId: 1, accessIdentityId: 1 },
        { unique: true }
      ),
      database.collection('gamificationEvents').createIndex(
        { eventKey: 1 },
        { unique: true }
      ),
      database.collection('gamificationEvents').createIndex(
        { tenantId: 1, testBankId: 1, accessIdentityId: 1, occurredAt: -1 }
      ),
      database.collection('gamificationBadgeAwards').createIndex(
        { profileId: 1, badgeId: 1 },
        { unique: true }
      ),
      database.collection('gamificationBadgeAwards').createIndex(
        { tenantId: 1, testBankId: 1, accessIdentityId: 1, awardedAt: -1 }
      ),
    ])
      .then(() => undefined)
      .catch((error: unknown) => {
        gamificationIndexesPromise = undefined
        throw error
      })
  }
  await gamificationIndexesPromise
}

function profileId(identity: ActiveAccessIdentity): string {
  return `${identity.tenantId}:${identity.testBankId}:${identity._id.toHexString()}`
}

export function emptyGamificationProfile(
  identity: ActiveAccessIdentity,
  date: Date
): GamificationProfileDocument {
  const now = new Date()
  return {
    _id: profileId(identity),
    accessIdentityId: identity._id,
    tenantId: identity.tenantId,
    testBankId: identity.testBankId,
    xp: 0,
    level: 1,
    dailyGoal: DAILY_GOAL,
    dailyActions: 0,
    dailyXp: 0,
    dailyDate: utcDate(date),
    streak: 0,
    longestStreak: 0,
    learningAnswers: 0,
    quizSubmissions: 0,
    badges: [],
    createdAt: now,
    updatedAt: now,
  }
}

export async function getGamificationProfile(
  database: Db,
  identity: ActiveAccessIdentity,
  date = new Date(),
  session?: ClientSession
): Promise<GamificationProfile> {
  await ensureGamificationIndexes(database)
  const profiles = database.collection<GamificationProfileDocument>('gamificationProfiles')
  let profile = await profiles.findOne(
    { _id: profileId(identity), tenantId: identity.tenantId, testBankId: identity.testBankId },
    { session }
  )
  if (!profile) {
    profile = emptyGamificationProfile(identity, date)
    await profiles.updateOne(
      { _id: profile._id },
      { $setOnInsert: profile },
      { upsert: true, session }
    )
  }
  return toGamificationProfile(profile)
}

export async function applyGamificationAward(
  database: Db,
  identity: ActiveAccessIdentity,
  type: GamificationEventType,
  sourceId: string,
  requestedXp: number,
  actions: number,
  occurredAt: Date,
  session: ClientSession
): Promise<GamificationProfile> {
  const events = database.collection<GamificationEventDocument>('gamificationEvents')
  const profiles = database.collection<GamificationProfileDocument>('gamificationProfiles')
  const eventKey = `${identity.tenantId}:${identity.testBankId}:${identity._id.toHexString()}:${type}:${sourceId}`
  const existing = await events.findOne({ eventKey }, { session })
  if (existing) {
    const profile = await profiles.findOne({ _id: profileId(identity) }, { session })
    return toGamificationProfile(profile ?? emptyGamificationProfile(identity, occurredAt))
  }

  let profile = await profiles.findOne({ _id: profileId(identity) }, { session })
  if (!profile) profile = emptyGamificationProfile(identity, occurredAt)

  const today = utcDate(occurredAt)
  if (profile.dailyDate !== today) {
    profile.dailyActions = 0
    profile.dailyXp = 0
    profile.dailyDate = today
  }
  if (profile.goalCompletedDate && profile.goalCompletedDate !== today &&
      profile.goalCompletedDate !== previousUtcDate(today)) {
    profile.streak = 0
  }

  const xp = Math.max(0, Math.min(requestedXp, DAILY_XP_CAP - profile.dailyXp))
  profile.dailyActions += actions
  profile.dailyXp += xp
  profile.xp += xp
  profile.level = Math.floor(profile.xp / 100) + 1
  profile.updatedAt = occurredAt

  if (type === 'learning_answer') profile.learningAnswers += 1
  if (type === 'quiz_submission') profile.quizSubmissions += 1

  if (profile.dailyActions >= profile.dailyGoal && profile.goalCompletedDate !== today) {
    profile.streak =
      profile.goalCompletedDate === previousUtcDate(today) ? profile.streak + 1 : 1
    profile.goalCompletedDate = today
    profile.longestStreak = Math.max(profile.longestStreak, profile.streak)
  }

  const eligibleBadgeIds = new Set(profile.badges)
  if (profile.learningAnswers > 0) eligibleBadgeIds.add('first-learning-answer')
  if (profile.quizSubmissions > 0) eligibleBadgeIds.add('first-quiz')
  if (profile.streak >= 3) eligibleBadgeIds.add('streak-3')
  if (profile.streak >= 7) eligibleBadgeIds.add('streak-7')
  if (profile.level >= 5) eligibleBadgeIds.add('level-5')
  profile.badges = [...eligibleBadgeIds]

  await events.insertOne({
    _id: eventKey,
    eventKey,
    accessIdentityId: identity._id,
    tenantId: identity.tenantId,
    testBankId: identity.testBankId,
    type,
    sourceId,
    xp,
    actions,
    occurredAt,
  }, { session })
  const badgeAwards = database.collection<GamificationBadgeAwardDocument>('gamificationBadgeAwards')
  for (const badge of GAMIFICATION_BADGES) {
    if (!profile.badges.includes(badge.id)) continue
    await badgeAwards.updateOne(
      { profileId: profile._id, badgeId: badge.id },
      {
        $setOnInsert: {
          _id: `${profile._id}:${badge.id}`,
          profileId: profile._id,
          badgeId: badge.id,
          accessIdentityId: identity._id,
          tenantId: identity.tenantId,
          testBankId: identity.testBankId,
          awardedAt: occurredAt,
        },
      },
      { upsert: true, session }
    )
  }
  const profileUpdate = { ...profile } as Partial<GamificationProfileDocument> & { _id?: string }
  delete profileUpdate._id
  await profiles.updateOne(
    { _id: profile._id },
    { $set: profileUpdate },
    { upsert: true, session }
  )
  return toGamificationProfile(profile)
}
