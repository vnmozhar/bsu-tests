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

export interface GamificationBadge {
  id: string
  title: string
  description: string
  icon: string
  earned: boolean
}
