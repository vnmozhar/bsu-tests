export interface GamificationBadgeDefinition {
  id: string
  title: string
  description: string
  icon: string
}

export const GAMIFICATION_BADGES: readonly GamificationBadgeDefinition[] = [
  {
    id: 'first-learning-answer',
    title: 'Первый шаг',
    description: 'Проверен первый ответ в режиме обучения',
    icon: 'learn',
  },
  {
    id: 'first-quiz',
    title: 'Первый тест',
    description: 'Завершён первый quiz',
    icon: 'quiz',
  },
  {
    id: 'streak-3',
    title: 'Три дня подряд',
    description: 'Дневная цель выполнена 3 дня подряд',
    icon: 'streak',
  },
  {
    id: 'streak-7',
    title: 'Неделя серии',
    description: 'Дневная цель выполнена 7 дней подряд',
    icon: 'week',
  },
  {
    id: 'level-5',
    title: 'Уровень 5',
    description: 'Накоплено достаточно XP для уровня 5',
    icon: 'level',
  },
] as const

export const GAMIFICATION_BADGE_BY_ID = new Map(
  GAMIFICATION_BADGES.map((badge) => [badge.id, badge])
)
