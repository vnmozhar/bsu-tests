import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Grid,
  Progress,
  Radio,
  Row,
  Space,
  Tag,
  Typography,
} from 'antd'
import {
  BookOutlined,
  ClockCircleOutlined,
  HomeOutlined,
  LeftOutlined,
  RightOutlined,
} from '@ant-design/icons'
import type { AnswerReview, FeedbackMode, Question } from '../types'

const { Paragraph, Text } = Typography
const { useBreakpoint } = Grid

type Answers = Record<string, string[]>

function getQuestionKey(question: Question): string {
  return `${question.testId}:${question.id}`
}

interface Props {
  questions: Question[]
  feedbackMode: FeedbackMode
  secondsPerQuestion: number
  leaving: boolean
  onCheck: (question: Question, answer: string[]) => Promise<AnswerReview>
  onSubmit: (answers: Answers) => Promise<void>
  onGoHome: () => void
}

export default function QuizPage({
  questions,
  feedbackMode,
  secondsPerQuestion,
  leaving,
  onCheck,
  onSubmit,
  onGoHome,
}: Props) {
  const screens = useBreakpoint()
  const isDesktop = !!screens.lg
  const isMobile = !screens.sm
  const [currentIndex, setCurrentIndex] = useState(0)
  const [answers, setAnswers] = useState<Answers>({})
  const [reviews, setReviews] = useState<Record<string, AnswerReview>>({})
  const [timeLeft, setTimeLeft] = useState(secondsPerQuestion)
  const [checking, setChecking] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState('')
  const answersRef = useRef(answers)
  const submittingRef = useRef(false)
  const submitRef = useRef(onSubmit)

  useEffect(() => {
    answersRef.current = answers
  }, [answers])
  useEffect(() => {
    submitRef.current = onSubmit
  }, [onSubmit])
  useEffect(() => {
    setTimeLeft(secondsPerQuestion)
  }, [currentIndex, secondsPerQuestion])
  useEffect(() => {
    if (timeLeft <= 0 || checking || submitting || leaving) return
    const timerId = window.setTimeout(() => setTimeLeft((value) => value - 1), 1_000)
    return () => window.clearTimeout(timerId)
  }, [checking, leaving, submitting, timeLeft])
  useEffect(() => {
    if (timeLeft !== 0 || checking || submitting || leaving) return
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((index) => Math.min(index + 1, questions.length - 1))
    } else {
      void submitRef.current(answersRef.current)
    }
  }, [checking, currentIndex, leaving, questions.length, submitting, timeLeft])

  const currentQuestion = questions[currentIndex]
  const currentKey = getQuestionKey(currentQuestion)
  const currentAnswer = answers[currentKey] ?? []
  const currentReview = reviews[currentKey]
  const answeredCount = Object.values(answers).filter((answer) => answer.length > 0).length
  const allAnswered = answeredCount === questions.length
  const progressPercent = Math.round((answeredCount / questions.length) * 100)
  const timerRatio = timeLeft / secondsPerQuestion
  const timerColor =
    timerRatio > 0.5 ? '#52c41a' : timerRatio > 0.25 ? '#fa8c16' : '#ff4d4f'
  const actionPending = checking || submitting || leaving

  const handleAnswer = (value: string[]) => {
    if (actionPending) return
    if (feedbackMode === 'live' && currentReview) return
    setAnswers((current) => ({ ...current, [currentKey]: value }))
  }

  const handleCheck = async () => {
    if (currentAnswer.length === 0 || actionPending) return
    setChecking(true)
    setActionError('')
    try {
      const review = await onCheck(currentQuestion, currentAnswer)
      setReviews((current) => ({ ...current, [currentKey]: review }))
    } catch {
      setActionError('Не удалось проверить ответ. Проверьте соединение и попробуйте снова.')
    } finally {
      setChecking(false)
    }
  }

  const handleSubmit = async () => {
    if (submittingRef.current || checking || leaving) return
    submittingRef.current = true
    setSubmitting(true)
    setActionError('')
    try {
      await onSubmit(answersRef.current)
    } catch {
      submittingRef.current = false
      setSubmitting(false)
      setActionError('Не удалось отправить попытку. Ваши ответы сохранены на этой странице; попробуйте снова.')
    }
  }

  const navButtons = questions.map((question, index) => {
    const key = getQuestionKey(question)
    const review = reviews[key]
    const isCurrent = currentIndex === index
    const answered = (answers[key]?.length ?? 0) > 0
    const background = isCurrent
      ? '#1677ff'
      : review
        ? review.isCorrect
          ? '#52c41a'
          : '#ff4d4f'
        : answered
          ? '#8c8c8c'
          : '#fff'

    return (
      <button
        key={key}
        type="button"
        className="quiz-nav-btn"
        aria-label={`Вопрос ${index + 1}${answered ? ', отвечен' : ''}`}
        aria-current={isCurrent ? 'step' : undefined}
        disabled={actionPending}
        onClick={() => setCurrentIndex(index)}
        style={{
          background,
          borderColor: isCurrent ? '#1677ff' : background === '#fff' ? '#d9d9d9' : background,
          color: background === '#fff' ? '#595959' : '#fff',
        }}
      >
        {index + 1}
      </button>
    )
  })

  const navigation = (
    <Card size="small" title="Навигация по тесту" className="portal-navigation-card">
      <div className="portal-question-navigation">{navButtons}</div>
      {feedbackMode === 'live' && (
        <Space wrap size={[6, 6]} style={{ marginTop: 12 }}>
          <Tag color="default">Не отвечено</Tag>
          <Tag color="success">Правильно</Tag>
          <Tag color="error">Неправильно</Tag>
        </Space>
      )}
    </Card>
  )

  const optionItems = Object.entries(currentQuestion.options).map(([key, text]) => {
    const isCorrect = currentReview?.correctAnswer.includes(key) ?? false
    const isSelected = currentAnswer.includes(key)
    const className =
      currentReview && isCorrect
        ? 'quiz-option-row correct'
        : currentReview && isSelected
          ? 'quiz-option-row wrong'
          : 'quiz-option-row'

    return (
      <div key={key} className={className}>
        {currentQuestion.selection === 'multiple' ? (
          <Checkbox value={key} style={{ width: '100%', margin: 0 }}>
            <Text><strong>{key}.</strong> {text}</Text>
          </Checkbox>
        ) : (
          <Radio value={key} style={{ width: '100%', margin: 0 }}>
            <Text><strong>{key}.</strong> {text}</Text>
          </Radio>
        )}
      </div>
    )
  })

  return (
    <div className="portal-page">
      <header className="portal-header">
        <Space>
          <BookOutlined aria-hidden="true" />
          <Text className="portal-header-title">Портал тестирования</Text>
          {!isMobile && <Text className="portal-header-subtitle">/ Режим тестирования</Text>}
        </Space>
        <Space>
          <Text className="portal-header-counter">
            {isMobile ? `${answeredCount}/${questions.length}` : `${answeredCount} / ${questions.length} отвечено`}
          </Text>
          <Button
            icon={<HomeOutlined />}
            aria-label="На главную"
            loading={leaving}
            disabled={checking || submitting}
            onClick={onGoHome}
            className="portal-header-home"
          >
            {!isMobile && 'На главную'}
          </Button>
        </Space>
      </header>

      <div className="portal-progress">
        <Progress
          percent={progressPercent}
          showInfo={false}
          strokeColor="#1677ff"
          trailColor="#e8e8e8"
          size={['100%', 6]}
        />
      </div>

      <main className="portal-content portal-quiz-content">
        <Row gutter={[16, 16]}>
          {!isMobile && isDesktop && <Col lg={5}>{navigation}</Col>}
          <Col xs={24} lg={isDesktop ? 14 : 24}>
            <Card className="portal-quiz-card">
              <div className="portal-quiz-topline">
                <Text type="secondary">Вопрос {currentIndex + 1} из {questions.length}</Text>
                <Space>
                  <ClockCircleOutlined style={{ color: timerColor }} />
                  <Text strong style={{ color: timerColor }}>{timeLeft} сек</Text>
                </Space>
              </div>
              <Paragraph className="portal-question-text portal-quiz-question">
                {currentQuestion.question}
              </Paragraph>
              <Text type="secondary">
                {currentQuestion.selection === 'multiple'
                  ? 'Выберите все подходящие варианты'
                  : 'Выберите один вариант'}
              </Text>

              {currentQuestion.selection === 'multiple' ? (
                <Checkbox.Group
                  value={currentAnswer}
                  onChange={(values) => handleAnswer(values.map(String))}
                  disabled={actionPending || (feedbackMode === 'live' && !!currentReview)}
                  className="portal-quiz-options"
                >
                  <Space direction="vertical" size={0} style={{ width: '100%' }}>
                    {optionItems}
                  </Space>
                </Checkbox.Group>
              ) : (
                <Radio.Group
                  value={currentAnswer[0]}
                  onChange={(event) => handleAnswer([event.target.value as string])}
                  disabled={actionPending || (feedbackMode === 'live' && !!currentReview)}
                  className="portal-quiz-options"
                >
                  <Space direction="vertical" size={0} style={{ width: '100%' }}>
                    {optionItems}
                  </Space>
                </Radio.Group>
              )}

              {feedbackMode === 'live' && currentReview && (
                <Alert
                  className="portal-feedback"
                  type={currentReview.isCorrect ? 'success' : 'error'}
                  showIcon
                  message={currentReview.isCorrect
                    ? 'Верно!'
                    : `Неверно. Правильный ответ: ${currentReview.correctAnswer.join(', ') || 'не установлен'}`}
                  description={currentReview.explanation || undefined}
                />
              )}
              {actionError && (
                <Alert
                  className="portal-feedback"
                  type="error"
                  showIcon
                  message={actionError}
                />
              )}

              <div className="portal-quiz-controls">
                <Button
                  icon={<LeftOutlined />}
                  disabled={currentIndex === 0 || actionPending}
                  onClick={() => setCurrentIndex((index) => index - 1)}
                >
                  Назад
                </Button>
                {feedbackMode === 'live' && !currentReview ? (
                  <Button
                    type="primary"
                    loading={checking}
                    disabled={currentAnswer.length === 0 || submitting || leaving}
                    onClick={() => void handleCheck()}
                  >
                    Проверить
                  </Button>
                ) : currentIndex < questions.length - 1 ? (
                  <Button
                    type="primary"
                    icon={<RightOutlined />}
                    iconPosition="end"
                    disabled={actionPending}
                    onClick={() => setCurrentIndex((index) => index + 1)}
                  >
                    Далее
                  </Button>
                ) : (
                  <Button
                    type="primary"
                    danger
                    loading={submitting}
                    disabled={!allAnswered || checking || leaving}
                    onClick={() => void handleSubmit()}
                  >
                    Завершить попытку
                  </Button>
                )}
              </div>
            </Card>
          </Col>
          {!isDesktop && <Col xs={24}>{navigation}</Col>}
        </Row>
      </main>
    </div>
  )
}
