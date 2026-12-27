import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Col,
  Divider,
  Empty,
  Grid,
  Row,
  Space,
  Spin,
  TreeSelect,
  Typography,
} from 'antd'
import {
  BookOutlined,
  BulbOutlined,
  CheckCircleFilled,
  HomeOutlined,
} from '@ant-design/icons'
import type { AnswerReview, Question, QuestionSource } from '../types'
import { ApiError, apiRequest } from '../utils/api'
import { getQuestionSourceOptions } from '../utils/questionSources'

const { Paragraph, Text, Title } = Typography
const { useBreakpoint } = Grid

interface Props {
  sources: QuestionSource[]
  onGoHome: () => void
}

interface LearningStartResponse {
  status: string
  sessionId: string
  questions: Question[]
}

interface AnswerResponse {
  status: string
  review: AnswerReview
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.statusCode === 404) {
    return 'В этом разделе пока нет загруженных вопросов.'
  }
  return 'Не удалось загрузить вопросы. Проверьте соединение и попробуйте снова.'
}

export default function LearnPage({ sources, onGoHome }: Props) {
  const screens = useBreakpoint()
  const isMobile = !screens.sm
  const [sourceKey, setSourceKey] = useState('all')
  const [sessionId, setSessionId] = useState('')
  const [questions, setQuestions] = useState<Question[]>([])
  const [reviews, setReviews] = useState<Record<string, AnswerReview>>({})
  const [expanded, setExpanded] = useState<string[]>([])
  const [revealing, setRevealing] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const sourceOptions = useMemo(() => getQuestionSourceOptions(sources), [sources])
  const source = sources.find((item) => item.key === sourceKey) ?? sources[0]

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    setQuestions([])
    setReviews({})
    setExpanded([])

    apiRequest<LearningStartResponse>('/api/learning/start', {
      method: 'POST',
      body: JSON.stringify({ sourceKey }),
    })
      .then((result) => {
        if (cancelled) return
        setSessionId(result.sessionId)
        setQuestions(result.questions)
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(getErrorMessage(loadError))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [sourceKey])

  const toggleAnswer = async (question: Question) => {
    const key = `${question.testId}:${question.id}`
    if (loading || revealing.length > 0) return
    if (expanded.includes(key)) {
      setExpanded((current) => current.filter((value) => value !== key))
      return
    }

    if (!reviews[key]) {
      setRevealing((current) => [...current, key])
      try {
        const result = await apiRequest<AnswerResponse>('/api/answer', {
          method: 'POST',
          body: JSON.stringify({
            learningSessionId: sessionId,
            testId: question.testId,
            questionId: question.id,
          }),
        })
        setReviews((current) => ({ ...current, [key]: result.review }))
      } catch {
        setError('Не удалось получить ответ. Обновите раздел и попробуйте снова.')
        setRevealing((current) => current.filter((value) => value !== key))
        return
      }
      setRevealing((current) => current.filter((value) => value !== key))
    }

    setExpanded((current) => [...current, key])
  }

  const handleSourceChange = (value: string | number | undefined) => {
    if (value !== undefined) setSourceKey(String(value))
  }

  return (
    <div className="portal-page">
      <header className="portal-header">
        <Space>
          <BookOutlined aria-hidden="true" />
          <Text className="portal-header-title">Портал тестирования</Text>
          {!isMobile && <Text className="portal-header-subtitle">/ Режим обучения</Text>}
        </Space>
        <Button
          icon={<HomeOutlined />}
          aria-label="На главную"
          disabled={loading || revealing.length > 0}
          onClick={onGoHome}
          className="portal-header-home"
        >
          {!isMobile && 'На главную'}
        </Button>
      </header>

      <main className="portal-content">
        <Card className="portal-section-card">
          <Title level={3} style={{ marginTop: 0 }}>Изучение вопросов</Title>
          <Text type="secondary">
            Ответы и пояснения загружаются с сервера только по вашему запросу.
            {source ? ` В разделе ${source.label} — ${source.count} вопросов.` : ''}
          </Text>
          <TreeSelect
            value={sourceKey}
            onChange={handleSourceChange}
            disabled={loading || revealing.length > 0}
            treeData={sourceOptions}
            treeDefaultExpandAll
            treeNodeFilterProp="title"
            size={isMobile ? 'large' : 'middle'}
            style={{ width: '100%', marginTop: 16 }}
            placeholder="Выберите предмет или тему"
          />
        </Card>

        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}

        {loading ? (
          <div className="portal-loading"><Spin size="large" /></div>
        ) : questions.length === 0 ? (
          <Empty description="В этом разделе пока нет вопросов" />
        ) : (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {questions.map((question, index) => {
              const key = `${question.testId}:${question.id}`
              const review = reviews[key]
              const isExpanded = expanded.includes(key)
              const isRevealing = revealing.includes(key)
              return (
                <Card key={key} className="portal-question-card">
                  <Row align="top" gutter={12} style={{ marginBottom: 14, flexWrap: 'nowrap' }}>
                    <Col>
                      <div className="portal-question-number">{index + 1}</div>
                    </Col>
                    <Col flex="auto">
                      <Paragraph className="portal-question-text">{question.question}</Paragraph>
                    </Col>
                  </Row>
                  <Divider style={{ margin: '0 0 12px' }} />
                  <Space direction="vertical" size={4} className="portal-options">
                    {Object.entries(question.options).map(([optionKey, text]) => {
                      const isCorrect = review?.correctAnswer.includes(optionKey) ?? false
                      return (
                        <div
                          key={optionKey}
                          className={`portal-option${isCorrect && isExpanded ? ' is-correct' : ''}`}
                        >
                          <Text>{optionKey}. {text}</Text>
                          {isCorrect && isExpanded && (
                            <CheckCircleFilled className="portal-correct-icon" />
                          )}
                        </div>
                      )
                    })}
                  </Space>

                  <Button
                    type="text"
                    icon={<BulbOutlined />}
                    loading={isRevealing}
                    disabled={loading || (revealing.length > 0 && !isRevealing)}
                    onClick={() => void toggleAnswer(question)}
                    className="portal-answer-toggle"
                  >
                    {isExpanded ? 'Скрыть ответ' : 'Показать ответ'}
                  </Button>

                  {review && isExpanded && (
                    <div className="portal-answer-panel">
                      <Text strong>
                        Правильный ответ: {review.correctAnswer.join(', ') || 'не установлен'}
                      </Text>
                      {review.explanation && (
                        <Paragraph style={{ margin: '8px 0 0' }}>{review.explanation}</Paragraph>
                      )}
                    </div>
                  )}
                </Card>
              )
            })}
          </Space>
        )}

        <div className="portal-bottom-action">
          <Button
            icon={<HomeOutlined />}
            size="large"
            disabled={loading || revealing.length > 0}
            onClick={onGoHome}
          >
            На главную
          </Button>
        </div>
      </main>
    </div>
  )
}
