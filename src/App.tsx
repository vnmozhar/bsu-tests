import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, ConfigProvider, Spin, message } from 'antd'
import HomePage from './pages/HomePage'
import LearnPage from './pages/LearnPage'
import LoginPage from './pages/LoginPage'
import SetupPage from './pages/SetupPage'
import QuizPage from './pages/QuizPage'
import ResultsPage from './pages/ResultsPage'
import AdminPage from './pages/AdminPage'
import TestEditorPage from './pages/TestEditorPage'
import TestPrintPage from './pages/TestPrintPage'
import HelpPage from './pages/HelpPage'
import TenantSelectPage from './pages/TenantSelectPage'
import FeedbackPage from './pages/FeedbackPage'
import type {
  AnswerReview,
  FeedbackMode,
  Question,
  QuestionSource,
  QuizResult,
} from './types'
import { ApiError, apiRequest } from './utils/api'
import type { GamificationBadge, GamificationProfile } from './gamification'

type View = 'home' | 'learn' | 'setup' | 'quiz' | 'results' | 'admin' | 'editor' | 'print' | 'help' | 'feedback'

type TenantRole = 'learner' | 'editor' | 'admin'

interface TenantMembership {
  tenantId: string
  role: TenantRole
}

interface Tenant {
  id: string
  name: string
}

interface Identity {
  identifier: string
  systemRole: 'superadmin' | null
  memberships: TenantMembership[]
  activeTenantId: string | null
}

interface IdentityResponse {
  status: string
  identity: Identity
  tenants: Tenant[]
}

interface CatalogResponse {
  status: string
  sources: QuestionSource[]
}

interface AttemptStartResponse {
  status: string
  attemptId: string
  questions: Question[]
}

interface AttemptSubmitResponse {
  status: string
  result: QuizResult
  questions: AnswerReview[]
  gamification?: GamificationProfile
}

interface AnswerResponse {
  status: string
  review: AnswerReview
}

interface AttemptActionResponse {
  status: string
}

interface LoginResponse extends IdentityResponse {}

function getCatalogError(error: unknown): string {
  if (error instanceof ApiError && error.statusCode === 401) {
    return 'Сессия истекла. Войдите в портал ещё раз.'
  }
  return 'Не удалось загрузить тестовый банк. Попробуйте обновить данные.'
}

export default function App() {
  const [view, setView] = useState<View>('home')
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [tenants, setTenants] = useState<Tenant[]>([])
  const [authChecked, setAuthChecked] = useState(false)
  const [authError, setAuthError] = useState('')
  const [loggingOut, setLoggingOut] = useState(false)
  const [sources, setSources] = useState<QuestionSource[]>([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [questions, setQuestions] = useState<Question[]>([])
  const [feedbackMode, setFeedbackMode] = useState<FeedbackMode>('end')
  const [secondsPerQuestion, setSecondsPerQuestion] = useState(30)
  const [attemptId, setAttemptId] = useState<string | null>(null)
  const [tenantSwitching, setTenantSwitching] = useState(false)
  const [startingTest, setStartingTest] = useState(false)
  const [abandoningAttempt, setAbandoningAttempt] = useState(false)
  const [resultQuestions, setResultQuestions] = useState<AnswerReview[]>([])
  const [quizResult, setQuizResult] = useState<QuizResult | null>(null)
  const [feedbackAttemptId, setFeedbackAttemptId] = useState<string | null>(null)
  const [gamification, setGamification] = useState<GamificationProfile | null>(null)
  const [gamificationBadges, setGamificationBadges] = useState<GamificationBadge[]>([])
  const [feedbackCount, setFeedbackCount] = useState(0)

  useEffect(() => {
    let active = true
    apiRequest<IdentityResponse>('/api/auth/session')
      .then((response) => {
        if (active) {
          setIdentity(response.identity)
          setTenants(response.tenants)
        }
      })
      .catch((error: unknown) => {
        if (!active) return
        if (!(error instanceof ApiError && error.statusCode === 401)) {
          setAuthError('Не удалось проверить сессию. Проверьте соединение и повторите вход.')
        }
      })
      .finally(() => {
        if (active) setAuthChecked(true)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const handleExpiredSession = () => {
      setAuthError('Сессия истекла. Войдите в портал ещё раз.')
      setAttemptId(null)
      setIdentity(null)
      setView('home')
    }
    window.addEventListener('portal:session-expired', handleExpiredSession)
    return () => window.removeEventListener('portal:session-expired', handleExpiredSession)
  }, [])

  const loadCatalog = useCallback(async () => {
    if (!identity || !identity.activeTenantId) {
      setSources([])
      setCatalogLoading(false)
      return
    }

    setCatalogLoading(true)
    setCatalogError('')
    try {
      const response = await apiRequest<CatalogResponse>('/api/catalog')
      setSources(response.sources)
    } catch (error: unknown) {
      setCatalogError(getCatalogError(error))
      if (error instanceof ApiError && error.statusCode === 401) {
        setAuthError('Сессия истекла. Войдите в портал ещё раз.')
        setIdentity(null)
      }
    } finally {
      setCatalogLoading(false)
    }
  }, [identity])

  const loadGamification = useCallback(async () => {
    if (!identity?.activeTenantId || identity.systemRole) {
      setGamification(null)
      return
    }
    const activeMembership = identity.memberships.find(
      (membership) => membership.tenantId === identity.activeTenantId
    )
    if (activeMembership?.role !== 'learner') {
      setGamification(null)
      return
    }
    try {
      const response = await apiRequest<{
        status: string
        profile: GamificationProfile
        badges: GamificationBadge[]
      }>('/api/gamification/profile')
      setGamification(response.profile)
      setGamificationBadges(response.badges)
    } catch {
      setGamification(null)
      setGamificationBadges([])
    }
  }, [identity])

  useEffect(() => {
    if (view === 'home') void loadCatalog()
  }, [loadCatalog, view])

  useEffect(() => {
    void loadGamification()
  }, [loadGamification])

  useEffect(() => {
    if (!identity?.activeTenantId) {
      setFeedbackCount(0)
      return
    }
    void apiRequest<{ status: string; activeCount: number }>('/api/question-feedback')
      .then((response) => setFeedbackCount(response.activeCount))
      .catch(() => setFeedbackCount(0))
  }, [identity, view])

  const handleLogin = async (identifier: string, accessKey: string) => {
    const response = await apiRequest<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, accessKey }),
    })
    setAuthError('')
    setTenants(response.tenants)
    setIdentity(response.identity)
    setView('home')
  }

  const handleSelectTenant = async (tenantId: string) => {
    if (tenantSwitching || loggingOut) return
    setTenantSwitching(true)
    try {
      const response = await apiRequest<{
        status: string
        activeTenantId: string
      }>('/api/auth/tenant', {
        method: 'POST',
        body: JSON.stringify({ tenantId }),
      })
      setIdentity((current) =>
        current ? { ...current, activeTenantId: response.activeTenantId } : current
      )
      setView('home')
    } catch {
      message.error('Не удалось переключить тенант. Проверьте соединение и повторите попытку.')
    } finally {
      setTenantSwitching(false)
    }
  }

  const handleLogout = async () => {
    if (loggingOut || tenantSwitching) return
    setLoggingOut(true)
    try {
      if (attemptId) {
        await apiRequest<AttemptActionResponse>('/api/attempts/abandon', {
          method: 'POST',
          body: JSON.stringify({ attemptId }),
        })
      }
      await apiRequest<AttemptActionResponse>('/api/auth/logout', { method: 'POST' })
      setAttemptId(null)
      setIdentity(null)
      setTenants([])
      setView('home')
    } catch {
      message.error('Не удалось завершить сеанс. Проверьте соединение и повторите попытку.')
    } finally {
      setLoggingOut(false)
    }
  }

  const handleGoHome = async () => {
    if (abandoningAttempt) return
    if (attemptId) {
      setAbandoningAttempt(true)
      try {
        await apiRequest<AttemptActionResponse>('/api/attempts/abandon', {
          method: 'POST',
          body: JSON.stringify({ attemptId }),
        })
      } catch {
        message.error('Не удалось сохранить статус незавершённой попытки.')
      } finally {
        setAbandoningAttempt(false)
      }
      setAttemptId(null)
    }
    setView('home')
    void loadCatalog()
    void loadGamification()
  }

  const handleStart = async (
    count: number,
    mode: FeedbackMode,
    seconds: number,
    sourceKey: string
  ) => {
    if (startingTest) return
    setStartingTest(true)
    try {
      const response = await apiRequest<AttemptStartResponse>('/api/attempts/start', {
        method: 'POST',
        body: JSON.stringify({
          sourceKey,
          questionCount: count,
          feedbackMode: mode,
          secondsPerQuestion: seconds,
        }),
      })
      setQuestions(response.questions)
      setAttemptId(response.attemptId)
      setFeedbackMode(mode)
      setSecondsPerQuestion(seconds)
      setView('quiz')
    } catch (error) {
      message.error(getCatalogError(error))
    } finally {
      setStartingTest(false)
    }
  }

  const handleCheck = async (question: Question, answer: string[]) => {
    if (!attemptId) throw new Error('No active attempt.')
    const response = await apiRequest<AnswerResponse>('/api/answer', {
      method: 'POST',
      body: JSON.stringify({
        attemptId,
        testId: question.testId,
        questionId: question.id,
        answer,
      }),
    })
    return response.review
  }

  const handleSubmit = async (answers: Record<string, string[]>) => {
    if (!attemptId) throw new Error('No active attempt.')
    const submittedAttemptId = attemptId
    const submittedAnswers = Object.entries(answers).map(([key, answer]) => {
      const separator = key.lastIndexOf(':')
      return {
        testId: key.slice(0, separator),
        questionId: Number(key.slice(separator + 1)),
        answer,
      }
    })
    const response = await apiRequest<AttemptSubmitResponse>('/api/attempts/submit', {
      method: 'POST',
      body: JSON.stringify({ attemptId, answers: submittedAnswers }),
    })
    setResultQuestions(response.questions)
    setQuizResult(response.result)
    setFeedbackAttemptId(submittedAttemptId)
    if (response.gamification) setGamification(response.gamification)
    void loadGamification()
    setAttemptId(null)
    setView('results')
  }

  const retryCatalog = () => {
    setIdentity((current) => (current ? { ...current } : current))
  }

  let content
  if (!authChecked) {
    content = <div className="portal-loading"><Spin size="large" /></div>
  } else if (!identity) {
    content = <LoginPage onLogin={handleLogin} initialError={authError} />
  } else if (
    view === 'admin' &&
    (identity.systemRole === 'superadmin' ||
      identity.memberships.some((membership) => membership.role === 'admin'))
  ) {
    content = (
      <AdminPage
        isSuperadmin={identity.systemRole === 'superadmin'}
        onBack={() => setView('home')}
      />
    )
  } else if (
    view === 'editor' &&
    identity.activeTenantId &&
    (identity.systemRole === 'superadmin' ||
      identity.memberships.some(
        (membership) =>
          membership.tenantId === identity.activeTenantId &&
          (membership.role === 'admin' || membership.role === 'editor')
      ))
  ) {
    content = (
      <TestEditorPage
        onBack={() => setView('home')}
        onOpenPrint={() => setView('print')}
      />
    )
  } else if (
    view === 'print' &&
    identity.activeTenantId &&
    (identity.systemRole === 'superadmin' ||
      identity.memberships.some(
        (membership) =>
          membership.tenantId === identity.activeTenantId &&
          (membership.role === 'admin' || membership.role === 'editor')
      ))
  ) {
    content = <TestPrintPage onBack={() => setView('editor')} />
  } else if (view === 'help') {
    content = <HelpPage onBack={() => setView(identity.activeTenantId ? 'home' : 'home')} />
  } else if (view === 'feedback') {
    content = (
      <FeedbackPage
        canReview={
          identity.systemRole === 'superadmin' ||
          identity.memberships.some(
            (membership) =>
              membership.tenantId === identity.activeTenantId &&
              (membership.role === 'admin' || membership.role === 'editor')
          )
        }
        onBack={() => setView('home')}
      />
    )
  } else if (!identity.activeTenantId) {
    content = (
      <TenantSelectPage
        identifier={identity.identifier}
        tenants={tenants}
        canManage={
          identity.systemRole === 'superadmin' ||
          identity.memberships.some((membership) => membership.role === 'admin')
        }
        canEdit={
          identity.systemRole === 'superadmin' ||
          identity.memberships.some(
            (membership) =>
              membership.tenantId === identity.activeTenantId &&
              (membership.role === 'admin' || membership.role === 'editor')
          )
        }
        loading={tenantSwitching}
        loggingOut={loggingOut}
        onSelectTenant={(tenantId) => void handleSelectTenant(tenantId)}
        onOpenAdmin={() => setView('admin')}
        onOpenEditor={() => setView('editor')}
        onOpenHelp={() => setView('help')}
        onLogout={() => void handleLogout()}
      />
    )
  } else if (catalogLoading) {
    content = <div className="portal-loading"><Spin size="large" /></div>
  } else if (catalogError) {
    content = (
      <main className="portal-system-message">
        <Alert type="error" showIcon message="Банк тестов недоступен" description={catalogError} />
        <Button type="primary" disabled={loggingOut} onClick={retryCatalog}>Повторить</Button>
        <Button loading={loggingOut} onClick={() => void handleLogout()}>Выйти</Button>
      </main>
    )
  } else if (view === 'home') {
    const total = sources.find((source) => source.key === 'all')?.count ?? 0
    content = (
      <HomePage
        questionCount={total}
        identifier={identity.identifier}
        tenants={tenants}
        activeTenantId={identity.activeTenantId}
        canManage={
          identity.systemRole === 'superadmin' ||
          identity.memberships.some((membership) => membership.role === 'admin')
        }
        canEdit={
          identity.systemRole === 'superadmin' ||
          identity.memberships.some(
            (membership) =>
              membership.tenantId === identity.activeTenantId &&
              (membership.role === 'admin' || membership.role === 'editor')
          )
        }
        sources={sources}
        gamification={gamification}
        gamificationBadges={gamificationBadges}
        loggingOut={loggingOut}
        tenantSwitching={tenantSwitching}
        onSelectLearn={() => setView('learn')}
        onSelectQuiz={() => setView('setup')}
        onSelectTenant={(tenantId) => void handleSelectTenant(tenantId)}
        onSelectAdmin={() => setView('admin')}
        onSelectEditor={() => setView('editor')}
        onSelectHelp={() => setView('help')}
        onSelectFeedback={() => setView('feedback')}
        feedbackCount={feedbackCount}
        onLogout={() => void handleLogout()}
      />
    )
  } else if (view === 'learn') {
    content = <LearnPage sources={sources} onGoHome={handleGoHome} />
  } else if (view === 'setup') {
    content = (
      <SetupPage
        sources={sources}
        starting={startingTest}
        onStart={(count, mode, seconds, sourceKey) => void handleStart(count, mode, seconds, sourceKey)}
        onGoHome={handleGoHome}
      />
    )
  } else if (view === 'quiz') {
    content = (
      <QuizPage
        questions={questions}
        attemptId={attemptId ?? ''}
        feedbackMode={feedbackMode}
        secondsPerQuestion={secondsPerQuestion}
        leaving={abandoningAttempt}
        onCheck={handleCheck}
        onSubmit={handleSubmit}
        onGoHome={handleGoHome}
      />
    )
  } else if (quizResult) {
    content = (
      <ResultsPage
        questions={resultQuestions}
        result={quizResult}
        gamification={gamification}
        feedbackAttemptId={feedbackAttemptId}
        onRestart={() => setView('setup')}
        onGoHome={handleGoHome}
      />
    )
  } else {
    content = (
      <main className="portal-system-message">
        <Alert type="warning" showIcon message="Нет результатов для отображения" />
        <Button onClick={handleGoHome}>На главную</Button>
      </main>
    )
  }

  return (
    <ConfigProvider
      theme={{
        token: { colorPrimary: '#1677ff', borderRadius: 8 },
        components: {
          Layout: { bodyBg: '#f0f2f5', headerBg: '#1677ff' },
        },
      }}
    >
      {content}
    </ConfigProvider>
  )
}
