import { useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Col,
  Divider,
  Grid,
  Progress,
  Row,
  Space,
  Statistic,
  Tag,
  Typography,
  Modal,
  Input,
} from 'antd'
import {
  BookOutlined,
  BulbOutlined,
  CheckCircleFilled,
  CheckOutlined,
  CloseCircleFilled,
  CloseOutlined,
  HomeOutlined,
  ReloadOutlined,
  TrophyOutlined,
} from '@ant-design/icons'
import type { AnswerReview, QuizResult } from '../types'
import type { GamificationProfile } from '../gamification'
import { apiRequest } from '../utils/api'

const { Paragraph, Text, Title } = Typography
const { useBreakpoint } = Grid

interface Props {
  questions: AnswerReview[]
  result: QuizResult
  gamification: GamificationProfile | null
  feedbackAttemptId: string | null
  onRestart: () => void
  onGoHome: () => void
}

function getGrade(percent: number): { label: string; color: string } {
  if (percent >= 90) return { label: 'Отлично!', color: '#52c41a' }
  if (percent >= 75) return { label: 'Хорошо!', color: '#1677ff' }
  if (percent >= 60) return { label: 'Удовлетворительно', color: '#fa8c16' }
  return { label: 'Нужно улучшить', color: '#ff4d4f' }
}

export default function ResultsPage({ questions, result, gamification, feedbackAttemptId, onRestart, onGoHome }: Props) {
  const screens = useBreakpoint()
  const isMobile = !screens.sm
  const [expanded, setExpanded] = useState<number[]>([])
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackQuestion, setFeedbackQuestion] = useState<AnswerReview | null>(null)
  const [feedbackComment, setFeedbackComment] = useState('')
  const [feedbackSaving, setFeedbackSaving] = useState(false)
  const [feedbackMessage, setFeedbackMessage] = useState('')
  const grade = getGrade(result.percent)

  const toggleExplanation = (index: number) => {
    setExpanded((current) =>
      current.includes(index)
        ? current.filter((value) => value !== index)
        : [...current, index]
    )
  }

  const submitFeedback = async () => {
    if (!feedbackQuestion || feedbackComment.trim().length < 3) return
    setFeedbackSaving(true)
    setFeedbackMessage('')
    try {
      await apiRequest('/api/question-feedback', {
        method: 'POST',
        body: JSON.stringify({
          testId: feedbackQuestion.testId,
          questionId: feedbackQuestion.id,
          attemptId: feedbackAttemptId,
          selectedAnswer: feedbackQuestion.answer,
          comment: feedbackComment.trim(),
        }),
      })
      setFeedbackOpen(false)
      setFeedbackComment('')
      setFeedbackMessage('Комментарий отправлен на проверку.')
    } catch {
      setFeedbackMessage('Не удалось отправить комментарий.')
    } finally {
      setFeedbackSaving(false)
    }
  }

  return (
    <div className="portal-page">
      <header className="portal-header">
        <Space>
          <BookOutlined aria-hidden="true" />
          <Text className="portal-header-title">Портал тестирования</Text>
          {!isMobile && <Text className="portal-header-subtitle">/ Результаты</Text>}
        </Space>
        <Button
          icon={<HomeOutlined />}
          aria-label="На главную"
          onClick={onGoHome}
          className="portal-header-home"
        >
          {!isMobile && 'На главную'}
        </Button>
      </header>

      <main className="portal-content portal-results-content">
        {gamification && (
          <Card size="small" style={{ marginBottom: 16, borderRadius: 12 }}>
            <Space wrap size={[24, 12]}>
              <Text>Уровень: <strong>{gamification.level}</strong></Text>
              <Text>XP: <strong>{gamification.xp}</strong></Text>
              <Text>Дневная цель: <strong>{gamification.dailyActions}/{gamification.dailyGoal}</strong></Text>
              <Text>Серия: <strong>{gamification.streak} дн.</strong></Text>
            </Space>
          </Card>
        )}
        <Card className="portal-score-card">
          <Space direction="vertical" align="center" size={18} style={{ width: '100%' }}>
            <TrophyOutlined style={{ fontSize: 54, color: grade.color }} />
            <Title level={2} style={{ margin: 0, color: grade.color }}>{grade.label}</Title>
            <Progress
              type="circle"
              percent={result.percent}
              strokeColor={grade.color}
              size={140}
              format={(percent) => <strong>{percent}%</strong>}
            />
            <Row gutter={isMobile ? 20 : 48} justify="center">
              <Col>
                <Statistic
                  title="Верно"
                  value={result.correct}
                  suffix={`/ ${result.total}`}
                  prefix={<CheckOutlined />}
                  valueStyle={{ color: '#52c41a' }}
                />
              </Col>
              <Col>
                <Statistic
                  title="Неверно"
                  value={result.total - result.correct}
                  suffix={`/ ${result.total}`}
                  prefix={<CloseOutlined />}
                  valueStyle={{ color: '#ff4d4f' }}
                />
              </Col>
            </Row>
            <Button type="primary" size="large" icon={<ReloadOutlined />} onClick={onRestart}>
              Начать новый тест
            </Button>
          </Space>
        </Card>

        <Card
          title={
            <Space wrap>
              <CheckCircleFilled style={{ color: '#1677ff' }} />
              <Text strong>Обзор ответов</Text>
              <Tag color="blue">{result.total} вопросов</Tag>
            </Space>
          }
          className="portal-review-card"
        >
          {questions.map((review, index) => (
            <div key={`${review.testId}:${review.id}`}>
              {index > 0 && <Divider />}
              <div className="portal-review-question">
                <Space wrap style={{ marginBottom: 8 }}>
                  <Text strong>Вопрос {index + 1}</Text>
                  {review.isCorrect ? (
                    <Tag color="success" icon={<CheckCircleFilled />}>Верно</Tag>
                  ) : (
                    <Tag color="error" icon={<CloseCircleFilled />}>Неверно</Tag>
                  )}
                </Space>
                <Paragraph className="portal-question-text">{review.question}</Paragraph>
                <Space direction="vertical" size={4} className="portal-options">
                  {Object.entries(review.options).map(([key, text]) => {
                    const correct = review.correctAnswer.includes(key)
                    const selected = review.answer.includes(key)
                    return (
                      <div
                        key={key}
                        className={`portal-option${correct ? ' is-correct' : selected ? ' is-wrong' : ''}`}
                      >
                        <Text>{key}. {text}</Text>
                        {correct && <CheckCircleFilled className="portal-correct-icon" />}
                        {selected && !correct && <CloseCircleFilled className="portal-wrong-icon" />}
                      </div>
                    )
                  })}
                </Space>
                {!review.isCorrect && (
                  <Alert
                    className="portal-answer-summary"
                    type="warning"
                    showIcon
                    message={`Ваш ответ: ${review.answer.join(', ') || '—'} · Правильно: ${review.correctAnswer.join(', ') || 'не установлен'}`}
                  />
                )}
                {review.explanation && (
                  <>
                    <Button
                      type="text"
                      icon={<BulbOutlined />}
                      onClick={() => toggleExplanation(index)}
                      className="portal-answer-toggle"
                    >
                      {expanded.includes(index) ? 'Скрыть пояснение' : 'Показать пояснение'}
                    </Button>
                    {expanded.includes(index) && (
                      <div className="portal-answer-panel">
                        <Text>{review.explanation}</Text>
                      </div>
                    )}
                  </>
                )}
                <Button
                  type="link"
                  onClick={() => {
                    setFeedbackQuestion(review)
                    setFeedbackComment('')
                    setFeedbackOpen(true)
                  }}
                >
                  Комментарий к вопросу
                </Button>
              </div>
            </div>
          ))}
        </Card>

        {feedbackMessage && <Alert type="success" showIcon message={feedbackMessage} style={{ marginTop: 12 }} />}

        <Modal
          title="Комментарий к вопросу"
          open={feedbackOpen}
          onCancel={() => !feedbackSaving && setFeedbackOpen(false)}
          okText="Отправить"
          cancelText="Отмена"
          confirmLoading={feedbackSaving}
          okButtonProps={{ disabled: feedbackComment.trim().length < 3 }}
          onOk={() => void submitFeedback()}
        >
          <Text type="secondary">
            Опишите, в чём вы не согласны с подсвеченным ответом или пояснением.
          </Text>
          <Input.TextArea
            aria-label="Комментарий к вопросу"
            value={feedbackComment}
            maxLength={4000}
            rows={5}
            style={{ marginTop: 12 }}
            onChange={(event) => setFeedbackComment(event.target.value)}
          />
        </Modal>

        <div className="portal-bottom-action">
          <Space wrap>
            <Button icon={<HomeOutlined />} size="large" onClick={onGoHome}>На главную</Button>
            <Button
              icon={<ReloadOutlined />}
              size="large"
              type="primary"
              onClick={onRestart}
            >
              Новый тест
            </Button>
          </Space>
        </div>
      </main>
    </div>
  )
}
