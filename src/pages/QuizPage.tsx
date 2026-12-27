import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Divider,
  Grid,
  Modal,
  Input,
  Progress,
  Radio,
  Row,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd'
import {
  BookOutlined,
  CheckCircleFilled,
  CheckOutlined,
  ClockCircleOutlined,
  CloseCircleFilled,
  FlagFilled,
  FlagOutlined,
  HomeOutlined,
  LeftOutlined,
  RightOutlined,
} from '@ant-design/icons'
import type { AnswerReview, FeedbackMode, Question } from '../types'
import { apiRequest } from '../utils/api'

const { Paragraph, Text } = Typography
const { useBreakpoint } = Grid

type Answers = Record<string, string[]>

function getQuestionKey(question: Question): string {
  return `${question.testId}:${question.id}`
}

function isQuestionAnswered(question: Question, answer: string[] | undefined): boolean {
  if (!answer) return false
  if (question.type === 'dropdown_group') {
    return (question.dropdowns?.length ?? 0) > 0 &&
      answer.length === question.dropdowns?.length &&
      answer.every((value) => !!value)
  }
  if (question.type === 'cloze') {
    return (question.cloze?.blanks.length ?? 0) > 0 &&
      answer.length === question.cloze?.blanks.length &&
      answer.every((value) => !!value)
  }
  return answer.length > 0
}

interface Props {
  questions: Question[]
  attemptId: string
  feedbackMode: FeedbackMode
  secondsPerQuestion: number
  leaving: boolean
  onCheck: (question: Question, answer: string[]) => Promise<AnswerReview>
  onSubmit: (answers: Answers) => Promise<void>
  onGoHome: () => void
}

export default function QuizPage({
  questions,
  attemptId,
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
  const [flaggedQuestions, setFlaggedQuestions] = useState<Set<string>>(new Set())
  const [timeLeft, setTimeLeft] = useState(secondsPerQuestion)
  const [checking, setChecking] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackComment, setFeedbackComment] = useState('')
  const [feedbackSaving, setFeedbackSaving] = useState(false)
  const [feedbackNotice, setFeedbackNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const answersRef = useRef(answers)
  const submittingRef = useRef(false)
  const submitRef = useRef(onSubmit)
  const submitActionRef = useRef<() => Promise<void>>(async () => {})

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
      void submitActionRef.current()
    }
  }, [checking, currentIndex, leaving, questions.length, submitting, timeLeft])

  const currentQuestion = questions[currentIndex]
  const currentKey = getQuestionKey(currentQuestion)
  const currentAnswer = answers[currentKey] ?? []
  const currentReview = reviews[currentKey]
  const currentFlagged = flaggedQuestions.has(currentKey)
  const answeredCount = questions.filter((question) => isQuestionAnswered(question, answers[getQuestionKey(question)])).length
  const allAnswered = answeredCount === questions.length
  const progressPercent = Math.round((answeredCount / questions.length) * 100)
  const timerRatio = timeLeft / secondsPerQuestion
  const timerColor =
    timerRatio > 0.5 ? '#52c41a' : timerRatio > 0.25 ? '#fa8c16' : '#ff4d4f'
  const actionPending = checking || submitting || leaving
  const showFeedback = feedbackMode === 'live' && !!currentReview
  const dropdownOptionOrders = useMemo(() => {
    if (currentQuestion.type === 'dropdown_group') {
      return Object.fromEntries((currentQuestion.dropdowns ?? []).map((dropdown) => {
        const keys = [...dropdown.optionKeys]
        for (let index = keys.length - 1; index > 0; index -= 1) {
          const swapIndex = Math.floor(Math.random() * (index + 1))
          ;[keys[index], keys[swapIndex]] = [keys[swapIndex], keys[index]]
        }
        return [dropdown.id, keys]
      }))
    }
    if (currentQuestion.type === 'cloze') {
      return Object.fromEntries((currentQuestion.cloze?.blanks ?? []).map((blank) => {
        const keys = [...blank.optionKeys]
        for (let index = keys.length - 1; index > 0; index -= 1) {
          const swapIndex = Math.floor(Math.random() * (index + 1))
          ;[keys[index], keys[swapIndex]] = [keys[swapIndex], keys[index]]
        }
        return [blank.id, keys]
      }))
    }
    return {}
  }, [currentQuestion])

  const handleAnswer = (value: string[]) => {
    if (actionPending || (feedbackMode === 'live' && currentReview)) return
    setAnswers((previous) => {
      const next = { ...previous }
      if (value.length === 0) delete next[currentKey]
      else next[currentKey] = value
      return next
    })
  }

  const handleCheck = async () => {
    if (!isQuestionAnswered(currentQuestion, currentAnswer) || actionPending) return
    setChecking(true)
    setActionError('')
    try {
      const review = await onCheck(currentQuestion, currentAnswer)
      setReviews((previous) => ({ ...previous, [currentKey]: review }))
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
  submitActionRef.current = handleSubmit

  const submitFeedback = async () => {
    if (feedbackComment.trim().length < 3) return
    setFeedbackSaving(true)
    setFeedbackNotice('')
    try {
      await apiRequest('/api/question-feedback', {
        method: 'POST',
        body: JSON.stringify({
          testId: currentQuestion.testId,
          questionId: currentQuestion.id,
          attemptId,
          selectedAnswer: currentAnswer,
          comment: feedbackComment.trim(),
        }),
      })
      setFeedbackOpen(false)
      setFeedbackComment('')
      setFeedbackNotice('Комментарий отправлен на проверку.')
    } catch {
      setFeedbackNotice('Не удалось отправить комментарий.')
    } finally {
      setFeedbackSaving(false)
    }
  }

  const toggleFlag = () => {
    setFlaggedQuestions((previous) => {
      const next = new Set(previous)
      if (next.has(currentKey)) next.delete(currentKey)
      else next.add(currentKey)
      return next
    })
  }

  const navigation = (
    <Card
      size="small"
      title={<Text strong style={{ fontSize: 13 }}>Навигация по тесту</Text>}
      className="portal-navigation-card"
      styles={{
        header: { background: '#f5f5f5', borderBottom: '1px solid #e8e8e8' },
        body: { padding: 14 },
      }}
    >
      <div className="portal-question-navigation">
        {questions.map((question, index) => {
          const key = getQuestionKey(question)
          const answer = answers[key]
          const review = reviews[key]
          const isCurrent = index === currentIndex
          const isAnswered = isQuestionAnswered(question, answer)
          const background = isCurrent
            ? '#1677ff'
            : feedbackMode === 'live' && review
              ? review.isCorrect
                ? '#52c41a'
                : '#ff4d4f'
              : isAnswered
                ? '#8c8c8c'
                : '#fff'

          return (
            <button
              key={key}
              type="button"
              className="quiz-nav-btn"
              aria-label={`Вопрос ${index + 1}${isAnswered ? ', отвечен' : ''}${flaggedQuestions.has(key) ? ', отмечен' : ''}`}
              aria-current={isCurrent ? 'step' : undefined}
              disabled={actionPending}
              onClick={() => setCurrentIndex(index)}
              style={{
                background,
                borderColor: background === '#fff' ? '#d9d9d9' : background,
                color: background === '#fff' ? '#595959' : '#fff',
              }}
            >
              {flaggedQuestions.has(key) && (
                <FlagFilled aria-hidden="true" className="quiz-nav-flag" />
              )}
              {index + 1}
            </button>
          )
        })}
      </div>
      {feedbackMode === 'live' && (
        <Space wrap size={[6, 6]} style={{ marginTop: 12 }}>
          <Tag color="default">Не отвечено</Tag>
          <Tag style={{ margin: 0, background: '#8c8c8c', color: '#fff', border: 'none' }}>
            Отвечено
          </Tag>
          <Tag color="success">Правильно</Tag>
          <Tag color="error">Неправильно</Tag>
        </Space>
      )}
    </Card>
  )

  const infoPanel = (
    <Card size="small" className="portal-quiz-info-card" styles={{ body: { padding: 12 } }}>
      <Text type="secondary" className="portal-quiz-info-label">
        Вопрос {currentIndex + 1}
      </Text>
      <div style={{ marginTop: 8 }}>
        {isQuestionAnswered(currentQuestion, currentAnswer) ? (
          <Tag color="success" icon={<CheckCircleFilled />} style={{ fontSize: 11 }}>
            Отвечено
          </Tag>
        ) : (
          <Tag color="default" style={{ fontSize: 11 }}>Не отвечено</Tag>
        )}
      </div>
      <Divider style={{ margin: '10px 0' }} />
      <Text type="secondary" style={{ fontSize: 11, display: 'block' }}>
        Из / Максимальный балл
      </Text>
      <Text style={{ fontSize: 14, fontWeight: 600 }}>1.00</Text>
      <Divider style={{ margin: '10px 0' }} />
      <Button
        type="text"
        size="small"
        icon={currentFlagged ? <FlagFilled /> : <FlagOutlined />}
        aria-pressed={currentFlagged}
        disabled={actionPending}
        onClick={toggleFlag}
        className="portal-quiz-flag-button"
      >
        {currentFlagged ? 'Снять отметку' : 'Отметить вопрос'}
      </Button>
    </Card>
  )

  const optionItems = Object.entries(currentQuestion.options).map(([key, text]) => {
    const isCorrect = currentReview?.correctAnswer.includes(key) ?? false
    const isSelected = currentAnswer.includes(key)
    const className = showFeedback && isCorrect
      ? 'quiz-option-row correct'
      : showFeedback && isSelected
        ? 'quiz-option-row wrong'
        : 'quiz-option-row'

    return (
      <div key={key} className={`${className}${showFeedback ? ' disabled' : ''}`}>
        <Row align="middle" gutter={8} style={{ flexWrap: 'nowrap' }}>
          <Col flex="auto">
            {currentQuestion.selection === 'multiple' ? (
              <Checkbox value={key} style={{ width: '100%', margin: 0 }}>
                <Text className="portal-quiz-option-text">
                  <Text strong style={{ marginRight: 4 }}>{key}.</Text>
                  {text}
                </Text>
              </Checkbox>
            ) : (
              <Radio value={key} style={{ width: '100%', margin: 0 }}>
                <Text className="portal-quiz-option-text">
                  <Text strong style={{ marginRight: 4 }}>{key}.</Text>
                  {text}
                </Text>
              </Radio>
            )}
          </Col>
          {showFeedback && isCorrect && (
            <Col><CheckCircleFilled className="portal-correct-icon" /></Col>
          )}
          {showFeedback && isSelected && !isCorrect && (
            <Col><CloseCircleFilled className="portal-wrong-icon" /></Col>
          )}
        </Row>
      </div>
    )
  })

  return (
    <div className="portal-page portal-quiz-legacy">
      <header className="portal-header">
        <Space
          className="portal-quiz-brand"
          onClick={onGoHome}
          title="На главную"
        >
          <BookOutlined aria-hidden="true" />
          <Text className="portal-header-title">Портал тестирования</Text>
          {!isMobile && <Text className="portal-header-subtitle">/ Режим тестирования</Text>}
        </Space>
        <Space>
          <Text className="portal-header-counter">
            {isMobile ? `${answeredCount}/${questions.length}` : `${answeredCount} / ${questions.length} ответили`}
          </Text>
          <Button
            icon={<HomeOutlined />}
            aria-label="На главную"
            title="На главную"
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

      <main className="portal-quiz-layout">
        <Row gutter={[12, 12]}>
          {isDesktop && <Col lg={4}>{infoPanel}</Col>}
          <Col xs={24} lg={16}>
            <Card className="portal-quiz-legacy-card">
              <div className="portal-quiz-instruction">
                <Text>
                  {currentQuestion.selection === 'multiple'
                    ? 'Выберите все правильные ответы'
                    : 'Выберите правильный ответ'}
                </Text>
                <Space size={4}>
                  <ClockCircleOutlined style={{ color: timerColor }} />
                  <Text
                    strong
                    style={{
                      color: timerColor,
                      fontWeight: timeLeft / secondsPerQuestion <= 0.25 ? 700 : 500,
                    }}
                  >
                    {timeLeft}s
                  </Text>
                </Space>
              </div>

              <div className="portal-quiz-question-heading">
                <span className="portal-quiz-number">{currentIndex + 1}</span>
                <Paragraph className="portal-question-text portal-quiz-question">
                  {currentQuestion.question}
                </Paragraph>
              </div>
              {currentQuestion.type === 'dropdown_group' ? (
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  {(currentQuestion.dropdowns ?? []).map((dropdown, dropdownIndex) => (
                    <div key={dropdown.id}>
                      <Text strong>{dropdownIndex + 1}. {dropdown.prompt}</Text>
                      <Select
                        style={{ width: '100%', marginTop: 6 }}
                        value={currentAnswer[dropdownIndex] || undefined}
                        disabled={actionPending || showFeedback}
                        placeholder="Выберите вариант"
                        options={(dropdownOptionOrders[dropdown.id] ?? dropdown.optionKeys).map((key) => ({
                          value: key,
                          label: `${key}. ${currentQuestion.options[key] ?? key}`,
                        }))}
                        onChange={(value) => {
                          const next = (currentQuestion.dropdowns ?? []).map((_, index) => (
                            index === dropdownIndex ? value : (currentAnswer[index] ?? '')
                          ))
                          handleAnswer(next)
                        }}
                      />
                    </div>
                  ))}
                </Space>
              ) : currentQuestion.type === 'cloze' ? (
                <div className="portal-quiz-cloze">
                  {(() => {
                    const parts: ReactNode[] = []
                    const cloze = currentQuestion.cloze
                    if (!cloze) return null
                    let cursor = 0
                    const blanks = [...cloze.blanks].sort((a, b) => a.start - b.start)
                    blanks.forEach((blank, blankIndex) => {
                      if (blank.start > cursor) parts.push(cloze.text.slice(cursor, blank.start))
                      parts.push(
                        <Select
                          key={blank.id}
                          aria-label={`Пропуск ${blankIndex + 1}`}
                          className="portal-quiz-cloze-select"
                          style={{ minWidth: 180 }}
                          value={currentAnswer[blankIndex] || undefined}
                          disabled={actionPending || showFeedback}
                          placeholder={`Пропуск ${blankIndex + 1}`}
                          options={(dropdownOptionOrders[blank.id] ?? blank.optionKeys).map((key) => ({
                            value: key,
                            label: `${key}. ${currentQuestion.options[key] ?? key}`,
                          }))}
                          onChange={(value) => {
                            const next = blanks.map((_, index) =>
                              index === blankIndex ? value : (currentAnswer[index] ?? '')
                            )
                            handleAnswer(next)
                          }}
                        />
                      )
                      cursor = blank.end
                    })
                    if (cursor < cloze.text.length) parts.push(cloze.text.slice(cursor))
                    return parts
                  })()}
                </div>
              ) : (
                <>
              <Text type="secondary" className="portal-quiz-select-hint">
                {currentQuestion.selection === 'multiple'
                  ? 'Выберите все подходящие:'
                  : 'Выберите один вариант:'}
              </Text>

              {currentQuestion.selection === 'multiple' ? (
                <Checkbox.Group
                  value={currentAnswer}
                  onChange={(values) => handleAnswer(values.map(String))}
                  style={{ display: 'block' }}
                  disabled={actionPending || showFeedback}
                  className="portal-quiz-options"
                >
                  <Space direction="vertical" size={0} style={{ width: '100%' }}>
                    {optionItems}
                  </Space>
                </Checkbox.Group>
              ) : (
                <Radio.Group
                  value={currentAnswer[0]}
                  onChange={(event) => handleAnswer([String(event.target.value)])}
                  style={{ display: 'block' }}
                  disabled={actionPending || showFeedback}
                  className="portal-quiz-options"
                >
                  <Space direction="vertical" size={0} style={{ width: '100%' }}>
                    {optionItems}
                  </Space>
                </Radio.Group>
              )}
                </>
              )}

              {showFeedback && currentReview && (
                <>
                  <Alert
                    className="portal-feedback"
                    type={currentReview.isCorrect ? 'success' : 'error'}
                    showIcon
                    message={
                      currentQuestion.type === 'dropdown_group'
                        ? currentReview.isCorrect
                          ? 'Верно! Молодец.'
                          : `Неверно. Правильные варианты: ${(currentReview.dropdowns ?? []).map(
                              (_dropdown, index) =>
                                `${index + 1}: ${currentReview.correctAnswer[index]}. ${
                                  currentQuestion.options[currentReview.correctAnswer[index]] ?? ''
                                }`
                            ).join('; ') || 'не установлены'}`
                        : currentQuestion.type === 'cloze'
                          ? currentReview.isCorrect
                            ? 'Верно! Молодец.'
                            : `Неверно. Правильные варианты: ${currentReview.correctAnswer.map(
                                (key, index) => `${index + 1}: ${key}. ${currentQuestion.options[key] ?? ''}`
                              ).join('; ') || 'не установлены'}`
                        : currentReview.isCorrect
                          ? 'Верно! Молодец.'
                          : `Неверно. Правильный ответ: ${currentReview.correctAnswer.join(', ') || 'не установлен'}`
                    }
                  />
                  {currentReview.explanation && (
                    <div className="portal-answer-panel">
                      <Space style={{ marginBottom: 4 }}>
                        <Text strong style={{ color: '#874d00' }}>Объяснение</Text>
                      </Space>
                      <Text style={{ color: '#614700', lineHeight: 1.7, display: 'block' }}>
                        {currentReview.explanation}
                      </Text>
                    </div>
                  )}
                  <Button
                    type="link"
                    onClick={() => {
                      setFeedbackComment('')
                      setFeedbackNotice('')
                      setFeedbackOpen(true)
                    }}
                  >
                    Не согласен с ответом
                  </Button>
                  {feedbackNotice && <Alert type="info" showIcon message={feedbackNotice} />}
                </>
              )}
              {actionError && (
                <Alert className="portal-feedback" type="error" showIcon message={actionError} />
              )}

              <div className="portal-quiz-controls portal-quiz-legacy-controls">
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
                    icon={<CheckOutlined />}
                    loading={checking}
                    disabled={!isQuestionAnswered(currentQuestion, currentAnswer) || submitting || leaving}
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
                    className="portal-quiz-next"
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
                    className="portal-quiz-next"
                  >
                    Завершить попытку
                  </Button>
                )}
              </div>
            </Card>
            {!isDesktop && (
              <div className="portal-quiz-mobile-panels">
                {infoPanel}
                {navigation}
              </div>
            )}
          </Col>
          {isDesktop && <Col lg={4}>{navigation}</Col>}
        </Row>
      </main>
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
    </div>
  )
}
