import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Checkbox, Empty, Input, Space, Spin, Tag, Typography } from 'antd'
import { ArrowLeftOutlined, ReloadOutlined } from '@ant-design/icons'
import { apiRequest } from '../utils/api'

const { Text, Title, Paragraph } = Typography

interface FeedbackItem {
  _id: string
  subject: string
  testTitle: string
  testId: string
  questionId: number
  question: string
  options: Record<string, string>
  correctAnswer: string[]
  selectedAnswer: string[]
  explanation?: string
  comment: string
  status: 'new' | 'reviewed' | 'accepted' | 'rejected'
  response?: string
  createdAt: string
}

interface Props {
  canReview: boolean
  onBack: () => void
}

export default function FeedbackPage({ canReview, onBack }: Props) {
  const [feedback, setFeedback] = useState<FeedbackItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [responses, setResponses] = useState<Record<string, string>>({})
  const [showResolved, setShowResolved] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await apiRequest<{ status: string; feedback: FeedbackItem[] }>(
        '/api/question-feedback'
      )
      setFeedback(response.feedback)
    } catch {
      setError('Не удалось загрузить комментарии.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const update = async (id: string, status: 'reviewed' | 'accepted' | 'rejected') => {
    try {
      await apiRequest('/api/question-feedback', {
        method: 'PATCH',
        body: JSON.stringify({ id, status, response: responses[id] ?? '' }),
      })
      await load()
    } catch {
      setError('Не удалось сохранить решение.')
    }
  }

  return (
    <main className="portal-feedback-page">
      <header className="portal-feedback-header">
        <Button icon={<ArrowLeftOutlined />} onClick={onBack}>На главную</Button>
        <Title level={2}>{canReview ? 'Комментарии к вопросам' : 'Мои комментарии'}</Title>
        <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>Обновить</Button>
      </header>
      {error && <Alert type="error" showIcon message={error} />}
      <div style={{ marginBottom: 12 }}>
        <Checkbox checked={showResolved} onChange={(event) => setShowResolved(event.target.checked)}>
          Показать обработанные
        </Checkbox>
      </div>
      {loading ? (
        <div className="portal-editor-loading"><Spin size="large" /></div>
      ) : feedback.filter((item) => showResolved || item.status === 'new' || item.status === 'reviewed').length === 0 ? (
        <Empty description={canReview ? 'Комментариев пока нет' : 'Вы ещё не оставляли комментариев'} />
      ) : (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          {feedback
            .filter((item) => showResolved || item.status === 'new' || item.status === 'reviewed')
            .map((item) => (
            <Card key={item._id} className="portal-feedback-card">
              <Space direction="vertical" size={10} style={{ width: '100%' }}>
                <Space wrap>
                  <Tag color="blue">{item.subject}</Tag>
                  <Tag>{item.testTitle}</Tag>
                  <Tag>Вопрос {item.questionId}</Tag>
                  <Tag>{item.status}</Tag>
                </Space>
                <Text strong>{item.question}</Text>
                <div>
                  {Object.entries(item.options ?? {}).map(([key, text]) => (
                    <div key={key} className="portal-feedback-option">
                      <Text>
                        {key}. {text}
                        {item.correctAnswer.includes(key) ? ' — правильный ответ' : ''}
                        {item.selectedAnswer.includes(key) ? ' — ответ пользователя' : ''}
                      </Text>
                    </div>
                  ))}
                </div>
                {item.explanation && <Paragraph type="secondary">{item.explanation}</Paragraph>}
                <Card size="small" title="Комментарий пользователя">
                  <Text>{item.comment}</Text>
                </Card>
                {item.response && (
                  <Alert type="info" showIcon message="Ответ модератора" description={item.response} />
                )}
                {canReview && (
                  <>
                    <Input.TextArea
                      aria-label="Ответ модератора"
                      value={responses[item._id] ?? item.response ?? ''}
                      maxLength={4000}
                      rows={3}
                      onChange={(event) => setResponses((current) => ({
                        ...current,
                        [item._id]: event.target.value,
                      }))}
                    />
                    <Space wrap>
                      <Button onClick={() => void update(item._id, 'reviewed')}>Рассмотрено</Button>
                      <Button type="primary" onClick={() => void update(item._id, 'accepted')}>Принять</Button>
                      <Button danger onClick={() => void update(item._id, 'rejected')}>Отклонить</Button>
                    </Space>
                  </>
                )}
              </Space>
            </Card>
            ))}
        </Space>
      )}
    </main>
  )
}
