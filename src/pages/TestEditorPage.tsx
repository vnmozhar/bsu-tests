import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Collapse,
  Divider,
  Drawer,
  Dropdown,
  Empty,
  Input,
  Modal,
  Radio,
  Segmented,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd'
import {
  ArrowLeftOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownOutlined,
  DownloadOutlined,
  FileAddOutlined,
  FilePdfOutlined,
  HistoryOutlined,
  InboxOutlined,
  PlusOutlined,
  RollbackOutlined,
  SaveOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import { ApiError, apiRequest } from '../utils/api'

const { Paragraph, Text, Title } = Typography
const { TextArea } = Input

type Selection = 'single' | 'multiple'
type QuestionType = 'multiple_choice' | 'dropdown_group' | 'cloze'
type ImportFormat = 'json' | 'csv'
type TestStatus = 'draft' | 'published' | 'archived'
type TestListMode = 'active' | 'archived'

interface EditorQuestion {
  id: number
  question: string
  selection: Selection
  options: Record<string, string>
  correct_answer: string[]
  explanation: string
  type?: QuestionType
  dropdowns?: Array<{ id: string; prompt: string; optionKeys: string[] }>
  cloze?: {
    text: string
    blanks: Array<{ id: string; start: number; end: number; optionKeys: string[] }>
  }
}

function formatUpdatedAt(value: string): string {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const formatted = new Intl.DateTimeFormat('ru-RU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
    timeZoneName: 'longOffset',
  }).format(new Date(value))
  return `${formatted.replace('GMT', 'UTC')} (${timeZone})`
}

interface EditorTestSummary {
  id: string
  tenantId: string
  author: string
  subject: string
  title: string
  status: TestStatus
  archivedFromStatus?: Exclude<TestStatus, 'archived'>
  questionCount: number
  hasDraft: boolean
  hasAttempts: boolean
  version: number | null
  updatedAt: string
}

interface EditorTest extends EditorTestSummary {
  questions: EditorQuestion[]
}

interface EditorVersionSummary {
  id: string
  version: number
  author: string
  publishedAt: string
}

interface EditorVersion extends EditorVersionSummary {
  questions: EditorQuestion[]
}

interface ImportTestPreview {
  testId: string | null
  action: 'create_draft' | 'update_draft'
  subject: string
  title: string
  questionCount: number
}

interface ImportPreview {
  status: string
  testBankId: string
  tests: ImportTestPreview[]
  totalQuestions: number
}

interface Props {
  onBack: () => void
  onOpenPrint: () => void
}

function getErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Не удалось связаться с сервером.'
  const messages: Record<string, string> = {
    editor_access_required: 'Для редактора тестов недостаточно прав.',
    test_not_found: 'Тест не найден в активном банке.',
    test_has_attempts: 'Нельзя удалить тест: по нему уже есть попытки прохождения.',
    test_archived: 'Сначала восстановите тест из архива.',
    test_version_not_found: 'Версия теста не найдена.',
    draft_not_found: 'Сначала сохраните черновик.',
    nothing_to_export: 'Нет тестов с вопросами для экспорта.',
  }
  if (
    error.status === 'invalid_test' ||
    error.status === 'draft_invalid' ||
    error.status === 'invalid_import'
  ) {
    return error.message
  }
  return messages[error.status] ?? 'Операция не выполнена. Попробуйте ещё раз.'
}

function getOptionKey(options: Record<string, string>): string {
  for (let index = 0; index < 26; index += 1) {
    const key = String.fromCharCode(65 + index)
    if (!Object.prototype.hasOwnProperty.call(options, key)) return key
  }
  return ''
}

function downloadText(filename: string, content: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function QuestionCard({
  question,
  index,
  disabled,
  onChange,
  onRemove,
  collapsible,
  initiallyCollapsed,
}: {
  question: EditorQuestion
  index: number
  disabled: boolean
  onChange: (question: EditorQuestion) => void
  onRemove: () => void
  collapsible: boolean
  initiallyCollapsed: boolean
}) {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed)
  const [clozeSelection, setClozeSelection] = useState<{ start: number; end: number } | null>(null)
  const entries = Object.entries(question.options)
  const updateOption = (oldKey: string, key: string, value: string) => {
    const nextOptions: Record<string, string> = {}
    for (const [currentKey, currentValue] of entries) {
      if (currentKey === oldKey) {
        if (key) nextOptions[key] = value
      } else {
        nextOptions[currentKey] = currentValue
      }
    }
    const nextAnswers = question.correct_answer.map((answer) =>
      answer === oldKey ? key : answer
    ).filter(Boolean)
    onChange({ ...question, options: nextOptions, correct_answer: [...new Set(nextAnswers)] })
  }
  const removeOption = (key: string) => {
    const nextOptions = { ...question.options }
    delete nextOptions[key]
    onChange({
      ...question,
      options: nextOptions,
      correct_answer: question.correct_answer.filter((answer) => answer !== key),
    })
  }
  const setCorrectAnswers = (answers: string[]) => {
    onChange({
      ...question,
      correct_answer: question.selection === 'single' ? answers.slice(0, 1) : answers,
    })
  }

  return (
    <Card
      size="small"
      className="portal-editor-question"
      title={collapsible ? (
        <Button
          className="portal-editor-question-toggle"
          type="text"
          aria-label={`${collapsed ? 'Развернуть' : 'Свернуть'} вопрос ${index + 1}`}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((current) => !current)}
        >
          <span className="portal-editor-question-toggle-copy">
            <span className="portal-editor-question-toggle-title">Вопрос {index + 1}</span>
            {collapsed && (
              <span className="portal-editor-question-toggle-summary">
                {question.question || 'Текст вопроса не заполнен'}
              </span>
            )}
          </span>
          <DownOutlined rotate={collapsed ? 0 : 180} aria-hidden="true" />
        </Button>
      ) : `Вопрос ${index + 1}`}
      extra={<Button danger type="text" disabled={disabled} onClick={onRemove}>Удалить</Button>}
    >
      {(!collapsible || !collapsed) ? <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <TextArea
          aria-label={`Текст вопроса ${index + 1}`}
          value={question.question}
          disabled={disabled}
          autoSize={{ minRows: 2, maxRows: 6 }}
          maxLength={10_000}
          placeholder="Введите текст вопроса"
          onChange={(event) => onChange({ ...question, question: event.target.value })}
        />
        <div className="portal-editor-question-type">
          <Text strong>Тип вопроса</Text>
          <Select<QuestionType>
            aria-label={`Тип вопроса ${index + 1}`}
            value={question.type ?? 'multiple_choice'}
            disabled={disabled}
            options={[
              { value: 'multiple_choice', label: 'Обычный выбор ответа' },
              { value: 'dropdown_group', label: 'Несколько dropdown в одном вопросе' },
              { value: 'cloze', label: 'Предложение с пропусками (Cloze)' },
            ]}
            onChange={(type) => {
              if (type === 'dropdown_group') {
                onChange({
                  ...question,
                  type,
                  selection: 'single',
                  dropdowns: question.dropdowns?.length ? question.dropdowns : [
                    { id: 'field_1', prompt: 'Подвопрос 1', optionKeys: Object.keys(question.options).slice(0, 2) },
                    { id: 'field_2', prompt: 'Подвопрос 2', optionKeys: Object.keys(question.options).slice(0, 2) },
                  ],
                  correct_answer: [],
                })
              } else if (type === 'cloze') {
                onChange({
                  ...question,
                  type,
                  selection: 'single',
                  dropdowns: undefined,
                  cloze: question.cloze ?? { text: question.question || '', blanks: [] },
                  correct_answer: [],
                })
              } else {
                onChange({ ...question, type, dropdowns: undefined, cloze: undefined })
              }
            }}
          />
        </div>
        {(question.type ?? 'multiple_choice') === 'dropdown_group' ? (
          <div className="portal-editor-question-type">
            <Text strong>Тип выбора</Text>
            <Text type="secondary">Для каждого dropdown выбирается один вариант.</Text>
          </div>
        ) : (question.type ?? 'multiple_choice') === 'cloze' ? (
          <div className="portal-editor-question-type">
            <Text strong>Тип выбора</Text>
            <Text type="secondary">Для каждого пропуска выбирается один вариант.</Text>
          </div>
        ) : (
          <div className="portal-editor-question-type">
            <Text strong>Тип выбора</Text>
            <Select<Selection>
              aria-label={`Тип выбора вопроса ${index + 1}`}
              value={question.selection}
              disabled={disabled}
              options={[
                { value: 'single', label: 'Один правильный ответ' },
                { value: 'multiple', label: 'Несколько правильных ответов' },
              ]}
              onChange={(selection) =>
                onChange({
                  ...question,
                  selection,
                  correct_answer:
                    selection === 'single' ? question.correct_answer.slice(0, 1) : question.correct_answer,
                })
              }
            />
          </div>
        )}

        <div className="portal-editor-options">
          <Text strong>Варианты ответа</Text>
          {(question.type ?? 'multiple_choice') === 'dropdown_group' && (
            <Text type="secondary">
              Это общий пул вариантов. Ниже каждый dropdown может использовать часть этих вариантов.
            </Text>
          )}
          {entries.map(([key, value]) => (
            <div className="portal-editor-option-row" key={`${question.id}-${key}`}>
              <Input
                aria-label={`Ключ варианта ${key}`}
                value={key}
                disabled={disabled}
                maxLength={20}
                onChange={(event) => {
                  const nextKey = event.target.value.trim()
                  if (
                    /^[A-Za-z0-9_-]{1,20}$/.test(nextKey) &&
                    (nextKey === key ||
                      !Object.prototype.hasOwnProperty.call(question.options, nextKey))
                  ) {
                    updateOption(key, nextKey, value)
                  }
                }}
              />
              <Input
                aria-label={`Текст варианта ${key}`}
                value={value}
                disabled={disabled}
                maxLength={5_000}
                placeholder="Текст варианта"
                onChange={(event) => updateOption(key, key, event.target.value)}
              />
              <Button
                aria-label={`Удалить вариант ${key}`}
                danger
                disabled={disabled || entries.length <= 2}
                onClick={() => removeOption(key)}
              >
                Удалить
              </Button>
            </div>
          ))}
          <Button
            icon={<PlusOutlined />}
            disabled={disabled || !getOptionKey(question.options)}
            onClick={() => {
              const key = getOptionKey(question.options)
              if (key) onChange({ ...question, options: { ...question.options, [key]: '' } })
            }}
          >
            Добавить вариант
          </Button>
        </div>

        {(question.type ?? 'multiple_choice') === 'cloze' && (
          <div className="portal-editor-cloze">
            <Text strong>Предложение с пропусками</Text>
            <Text type="secondary">
              Выделите в тексте слово или фразу и нажмите «Сделать выделенное пропуском». Пропуск будет показан вместо выделенного текста.
            </Text>
            <TextArea
              aria-label={`Исходное предложение вопроса ${index + 1}`}
              value={question.cloze?.text ?? ''}
              disabled={disabled}
              autoSize={{ minRows: 2, maxRows: 8 }}
              onSelect={(event) => {
                const target = event.target as HTMLTextAreaElement
                setClozeSelection(
                  target.selectionStart !== target.selectionEnd
                    ? { start: target.selectionStart, end: target.selectionEnd }
                    : null
                )
              }}
              onChange={(event) => {
                onChange({
                  ...question,
                  cloze: { text: event.target.value, blanks: [] },
                  correct_answer: [],
                })
                setClozeSelection(null)
              }}
            />
            <Button
              disabled={
                disabled ||
                !clozeSelection ||
                clozeSelection.start === clozeSelection.end
              }
              onClick={() => {
                if (!clozeSelection || !question.cloze) return
                const overlaps = question.cloze.blanks.some((blank) =>
                  clozeSelection.start < blank.end && clozeSelection.end > blank.start
                )
                if (overlaps) return
                const blanks = [
                  ...question.cloze.blanks,
                  {
                    id: `blank_${question.cloze.blanks.length + 1}`,
                    start: clozeSelection.start,
                    end: clozeSelection.end,
                    optionKeys: Object.keys(question.options).slice(0, 2),
                  },
                ].sort((a, b) => a.start - b.start)
                onChange({
                  ...question,
                  cloze: { ...question.cloze, blanks },
                  correct_answer: [],
                })
                setClozeSelection(null)
              }}
            >
              Сделать выделенное пропуском
            </Button>

            {question.cloze && (
              <div className="portal-editor-cloze-preview">
                {(() => {
                  const parts: ReactNode[] = []
                  let cursor = 0
                  const blanks = [...question.cloze.blanks].sort((a, b) => a.start - b.start)
                  blanks.forEach((blank, blankIndex) => {
                    if (blank.start > cursor) parts.push(question.cloze!.text.slice(cursor, blank.start))
                    parts.push(
                      <span className="portal-editor-cloze-preview-blank" key={blank.id}>
                        [Пропуск {blankIndex + 1}: {question.cloze!.text.slice(blank.start, blank.end)}]
                      </span>
                    )
                    cursor = blank.end
                  })
                  if (cursor < question.cloze.text.length) parts.push(question.cloze.text.slice(cursor))
                  return parts
                })()}
              </div>
            )}

            <Space direction="vertical" size={10} style={{ width: '100%' }}>
              {(question.cloze?.blanks ?? []).map((blank, blankIndex) => (
                <Card size="small" key={blank.id}>
                  <Space direction="vertical" size={8} style={{ width: '100%' }}>
                    <div className="portal-editor-cloze-blank-title">
                      <Text strong>Пропуск {blankIndex + 1}</Text>
                      <Button
                        danger
                        type="text"
                        disabled={disabled}
                        onClick={() => {
                          const blanks = (question.cloze?.blanks ?? []).filter((item) => item.id !== blank.id)
                          onChange({
                            ...question,
                            cloze: question.cloze ? { ...question.cloze, blanks } : undefined,
                            correct_answer: [],
                          })
                        }}
                      >
                        Удалить пропуск
                      </Button>
                    </div>
                    <Text type="secondary">
                      Исходный текст: «{question.cloze?.text.slice(blank.start, blank.end)}»
                    </Text>
                    <label className="portal-editor-dropdown-field">
                      <Text>Варианты для пропуска</Text>
                      <Select
                        mode="multiple"
                        style={{ width: '100%' }}
                        value={blank.optionKeys}
                        disabled={disabled}
                        placeholder="Выберите варианты"
                        options={entries.map(([key, text]) => ({ value: key, label: `${key}: ${text}` }))}
                        onChange={(optionKeys) => {
                          const blanks = [...(question.cloze?.blanks ?? [])]
                          blanks[blankIndex] = { ...blank, optionKeys }
                          onChange({ ...question, cloze: question.cloze ? { ...question.cloze, blanks } : undefined, correct_answer: [] })
                        }}
                      />
                    </label>
                    <label className="portal-editor-dropdown-field">
                      <Text>Правильный вариант</Text>
                      <Select
                        style={{ width: '100%' }}
                        value={question.correct_answer[blankIndex] || undefined}
                        disabled={disabled || blank.optionKeys.length === 0}
                        placeholder="Выберите правильный вариант"
                        options={blank.optionKeys.map((key) => ({ value: key, label: `${key}: ${question.options[key] ?? ''}` }))}
                        onChange={(value) => {
                          const correctAnswer = [...question.correct_answer]
                          correctAnswer[blankIndex] = value
                          onChange({ ...question, correct_answer: correctAnswer })
                        }}
                      />
                    </label>
                  </Space>
                </Card>
              ))}
            </Space>
          </div>
        )}

        {(question.type ?? 'multiple_choice') === 'dropdown_group' && (
          <div className="portal-editor-dropdown-group">
            <Text strong>Подвопросы и dropdown</Text>
            <Text type="secondary">
              Ниже настройте отдельный dropdown для каждого подвопроса. Варианты можно назначить нескольким dropdown; один вариант может быть выбран для разных строк.
            </Text>
            <Space direction="vertical" size={12} style={{ width: '100%', marginTop: 8 }}>
              {(question.dropdowns ?? []).map((dropdown, dropdownIndex) => (
                <Card size="small" key={dropdown.id}>
                  <Space direction="vertical" size={10} style={{ width: '100%' }}>
                    <Text strong>Dropdown {dropdownIndex + 1}</Text>
                    <label className="portal-editor-dropdown-field">
                      <Text>Текст подвопроса</Text>
                      <Input
                        value={dropdown.prompt}
                        disabled={disabled}
                        placeholder={`Например: «Столица Франции»`}
                        onChange={(event) => {
                          const dropdowns = [...(question.dropdowns ?? [])]
                          dropdowns[dropdownIndex] = { ...dropdown, prompt: event.target.value }
                          onChange({ ...question, dropdowns })
                        }}
                      />
                    </label>
                    <label className="portal-editor-dropdown-field">
                      <Text>Варианты для этого dropdown</Text>
                      <Select
                        mode="multiple"
                        style={{ width: '100%' }}
                        value={dropdown.optionKeys}
                        disabled={disabled}
                        placeholder="Выберите минимум два варианта"
                        options={entries.map(([key, text]) => ({ value: key, label: `${key}: ${text}` }))}
                        onChange={(optionKeys) => {
                          const dropdowns = [...(question.dropdowns ?? [])]
                          dropdowns[dropdownIndex] = { ...dropdown, optionKeys }
                          onChange({ ...question, dropdowns })
                        }}
                      />
                    </label>
                    <label className="portal-editor-dropdown-field">
                      <Text>Правильный вариант для этого dropdown</Text>
                      <Select
                        style={{ width: '100%' }}
                        value={question.correct_answer[dropdownIndex] || undefined}
                        disabled={disabled || dropdown.optionKeys.length === 0}
                        placeholder="Выберите правильный вариант"
                        options={dropdown.optionKeys.map((key) => ({ value: key, label: `${key}: ${question.options[key] ?? ''}` }))}
                        onChange={(value) => {
                          const correctAnswer = [...question.correct_answer]
                          correctAnswer[dropdownIndex] = value
                          onChange({ ...question, correct_answer: correctAnswer })
                        }}
                      />
                    </label>
                  </Space>
                </Card>
              ))}
              <Button
                icon={<PlusOutlined />}
                disabled={disabled}
                onClick={() => {
                  const dropdowns = question.dropdowns ?? []
                  onChange({
                    ...question,
                    dropdowns: [
                      ...dropdowns,
                        { id: `field_${dropdowns.length + 1}`, prompt: `Подвопрос ${dropdowns.length + 1}`, optionKeys: Object.keys(question.options).slice(0, 2) },
                    ],
                  })
                }}
              >
                Добавить dropdown
              </Button>
            </Space>
          </div>
        )}

        {(question.type ?? 'multiple_choice') === 'multiple_choice' && <div>
          <Text strong>Правильный ответ</Text>
          <div className="portal-editor-answer-choice">
            {question.selection === 'single' ? (
              <Radio.Group
                value={question.correct_answer[0]}
                disabled={disabled}
                onChange={(event) => setCorrectAnswers(event.target.value ? [event.target.value] : [])}
              >
                <Space wrap>
                  {entries.map(([key, value]) => (
                    <Radio key={key} value={key} disabled={disabled || !value.trim()}>
                      {key}: {value || 'Вариант не заполнен'}
                    </Radio>
                  ))}
                </Space>
              </Radio.Group>
            ) : (
              <Checkbox.Group
                value={question.correct_answer}
                disabled={disabled}
                onChange={(value) => setCorrectAnswers(value as string[])}
                options={entries.map(([key, value]) => ({
                  value: key,
                  label: `${key}: ${value || 'Вариант не заполнен'}`,
                  disabled: disabled || !value.trim(),
                }))}
              />
            )}
          </div>
        </div>}

        <div>
          <Text strong>Пояснение</Text>
          <TextArea
            aria-label={`Пояснение вопроса ${index + 1}`}
            value={question.explanation}
            disabled={disabled}
            autoSize={{ minRows: 2, maxRows: 5 }}
            maxLength={10_000}
            placeholder="Пояснение к правильному ответу"
            onChange={(event) =>
              onChange({ ...question, explanation: event.target.value })
            }
          />
        </div>
      </Space> : null}
    </Card>
  )
}

export default function TestEditorPage({ onBack, onOpenPrint }: Props) {
  const [isMobile, setIsMobile] = useState(() =>
    window.matchMedia('(max-width: 768px)').matches
  )
  const [mobileTestPickerOpen, setMobileTestPickerOpen] = useState(false)
  const [tests, setTests] = useState<EditorTestSummary[]>([])
  const [subjects, setSubjects] = useState<string[]>([])
  const [selectedSubject, setSelectedSubject] = useState<string>()
  const [testListMode, setTestListMode] = useState<TestListMode>('active')
  const [testCounts, setTestCounts] = useState({ active: 0, archived: 0 })
  const [activeTest, setActiveTest] = useState<EditorTest | null>(null)
  const [loading, setLoading] = useState(true)
  const [openingTestId, setOpeningTestId] = useState<string | null>(null)
  const [duplicatingTestId, setDuplicatingTestId] = useState<string | null>(null)
  const [changingTestId, setChangingTestId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [exportingFormat, setExportingFormat] = useState<ImportFormat | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportFormat, setExportFormat] = useState<ImportFormat>('json')
  const [exportCatalog, setExportCatalog] = useState<EditorTestSummary[]>([])
  const [exportCatalogLoading, setExportCatalogLoading] = useState(false)
  const [exportSubjects, setExportSubjects] = useState<string[]>([])
  const [exportTestIds, setExportTestIds] = useState<string[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [newSubject, setNewSubject] = useState('')
  const [newTitle, setNewTitle] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importFile, setImportFile] = useState<{ format: ImportFormat; content: string; name: string } | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [importLoading, setImportLoading] = useState(false)
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false)
  const [versionHistoryLoading, setVersionHistoryLoading] = useState(false)
  const [versionHistory, setVersionHistory] = useState<EditorVersionSummary[]>([])
  const [selectedVersion, setSelectedVersion] = useState<EditorVersion | null>(null)
  const [selectedVersionLoading, setSelectedVersionLoading] = useState(false)
  const [versionHistoryError, setVersionHistoryError] = useState('')
  const isBusy =
    loading ||
    openingTestId !== null ||
    duplicatingTestId !== null ||
    changingTestId !== null ||
    saving ||
    exportingFormat !== null ||
    importLoading

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 768px)')
    const updateViewport = (event: MediaQueryListEvent) => {
      setIsMobile(event.matches)
      if (!event.matches) setMobileTestPickerOpen(false)
    }
    mediaQuery.addEventListener('change', updateViewport)
    return () => mediaQuery.removeEventListener('change', updateViewport)
  }, [])

  const loadSubjects = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await apiRequest<{ status: string; subjects: string[] }>(
        '/api/editor/tests?subjects=1'
      )
      setSubjects(response.subjects)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSubjects()
  }, [loadSubjects])

  const loadTests = async (
    subject = selectedSubject,
    status = testListMode
  ) => {
    if (!subject) {
      setTests([])
      setTestCounts({ active: 0, archived: 0 })
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({
        subject,
        status,
      })
      const response = await apiRequest<{
        status: string
        tests: EditorTestSummary[]
        counts: { active: number; archived: number }
      }>(
        `/api/editor/tests?${params.toString()}`
      )
      setTests(response.tests)
      setTestCounts(response.counts)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }

  const selectSubject = (subject: string) => {
    setSelectedSubject(subject)
    setActiveTest(null)
    void loadTests(subject, testListMode)
  }

  const selectTestListMode = (mode: TestListMode) => {
    setTestListMode(mode)
    void loadTests(selectedSubject, mode)
  }

  const openTest = async (testId: string) => {
    setOpeningTestId(testId)
    setError('')
    try {
      const response = await apiRequest<{ status: string; test: EditorTest }>(
        `/api/editor/test?testId=${encodeURIComponent(testId)}`
      )
      setActiveTest(response.test)
      setMobileTestPickerOpen(false)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setOpeningTestId(null)
    }
  }

  const createTest = async () => {
    setSaving(true)
    setError('')
    try {
      const response = await apiRequest<{
        status: string
        test: { id: string }
      }>('/api/editor/tests', {
        method: 'POST',
        body: JSON.stringify({ subject: newSubject, title: newTitle }),
      })
      setCreateOpen(false)
      setNewSubject('')
      setNewTitle('')
      setSelectedSubject(newSubject.trim())
      setTestListMode('active')
      await loadSubjects()
      await loadTests(newSubject.trim(), 'active')
      await openTest(response.test.id)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  const duplicateTest = async (testId: string) => {
    setDuplicatingTestId(testId)
    setError('')
    setNotice('')
    try {
      const response = await apiRequest<{
        status: string
        test: { id: string; title: string }
      }>('/api/editor/tests', {
        method: 'POST',
        body: JSON.stringify({ action: 'duplicate', testId }),
      })
      setNotice(`Создан черновик «${response.test.title}».`)
      await loadTests()
      await openTest(response.test.id)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setDuplicatingTestId(null)
    }
  }

  const changeTestAction = async (
    action: 'archive' | 'restore' | 'delete',
    test: EditorTestSummary
  ) => {
    setChangingTestId(test.id)
    setError('')
    setNotice('')
    try {
      await apiRequest('/api/editor/tests', {
        method: 'POST',
        body: JSON.stringify({ action, testId: test.id }),
      })
      if (action === 'archive' || action === 'delete') {
        setActiveTest((current) => current?.id === test.id ? null : current)
      }
      setNotice(
        action === 'archive'
          ? `Тест «${test.title}» перемещён в архив.`
          : action === 'restore'
            ? `Тест «${test.title}» восстановлен.`
            : `Тест «${test.title}» удалён.`
      )
      const nextMode = action === 'restore' ? 'active' : testListMode
      if (action === 'restore') setTestListMode('active')
      await loadTests(selectedSubject, nextMode)
      if (action === 'restore' || action === 'delete') await loadSubjects()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setChangingTestId(null)
    }
  }

  const confirmArchive = (test: EditorTestSummary) => {
    Modal.confirm({
      title: 'Переместить тест в архив?',
      content: `Тест «${test.title}» будет скрыт от обучающихся. Его можно будет восстановить.`,
      okText: 'В архив',
      cancelText: 'Отмена',
      onOk: () => changeTestAction('archive', test),
    })
  }

  const confirmDelete = (test: EditorTestSummary) => {
    Modal.confirm({
      title: 'Удалить тест без возможности восстановления?',
      content: `Будут удалены тест «${test.title}», его черновик и опубликованные версии. Удаление доступно только если по тесту нет попыток прохождения.`,
      okText: 'Удалить',
      okType: 'danger',
      cancelText: 'Отмена',
      onOk: () => changeTestAction('delete', test),
    })
  }

  const loadHistoricalVersion = async (versionId: string) => {
    if (!activeTest) return
    setSelectedVersionLoading(true)
    setSelectedVersion(null)
    setVersionHistoryError('')
    try {
      const response = await apiRequest<{ status: string; version: EditorVersion }>(
        `/api/editor/test?testId=${encodeURIComponent(activeTest.id)}&versionId=${encodeURIComponent(versionId)}`
      )
      setSelectedVersion(response.version)
    } catch (requestError) {
      setVersionHistoryError(getErrorMessage(requestError))
    } finally {
      setSelectedVersionLoading(false)
    }
  }

  const openVersionHistory = async () => {
    if (!activeTest) return
    setVersionHistoryOpen(true)
    setVersionHistoryLoading(true)
    setVersionHistory([])
    setSelectedVersion(null)
    setVersionHistoryError('')
    try {
      const response = await apiRequest<{
        status: string
        versions: EditorVersionSummary[]
      }>(`/api/editor/test?testId=${encodeURIComponent(activeTest.id)}&history=1`)
      setVersionHistory(response.versions)
      const latestVersion = response.versions[0]
      if (latestVersion) await loadHistoricalVersion(latestVersion.id)
    } catch (requestError) {
      setVersionHistoryError(getErrorMessage(requestError))
    } finally {
      setVersionHistoryLoading(false)
    }
  }

  const closeVersionHistory = () => {
    setVersionHistoryOpen(false)
    setVersionHistory([])
    setSelectedVersion(null)
    setVersionHistoryError('')
  }

  const updateQuestion = (index: number, question: EditorQuestion) => {
    setActiveTest((current) => {
      if (!current) return current
      const questions = [...current.questions]
      questions[index] = question
      return { ...current, questions }
    })
  }

  const saveDraft = async (test = activeTest) => {
    if (!test) return false
    setSaving(true)
    setError('')
    try {
      await apiRequest('/api/editor/test', {
        method: 'PUT',
        body: JSON.stringify({
          testId: test.id,
          subject: test.subject,
          title: test.title,
          questions: test.questions,
        }),
      })
      setNotice('Черновик сохранён. Опубликованная версия теста пока не изменена.')
      setSelectedSubject(test.subject)
      await loadSubjects()
      await loadTests(test.subject, testListMode)
      return true
    } catch (requestError) {
      setError(getErrorMessage(requestError))
      return false
    } finally {
      setSaving(false)
    }
  }

  const publishTest = async () => {
    if (!activeTest) return
    const saved = await saveDraft(activeTest)
    if (!saved) return
    setSaving(true)
    setError('')
    try {
      const response = await apiRequest<{
        status: string
        version: { id: string; version: number }
      }>('/api/editor/publish', {
        method: 'POST',
        body: JSON.stringify({ testId: activeTest.id }),
      })
      setNotice(`Опубликована версия ${response.version.version}.`)
      await loadTests(activeTest.subject, testListMode)
      await openTest(activeTest.id)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  const openImport = () => {
    setError('')
    setImportFile(null)
    setImportPreview(null)
    setImportOpen(true)
  }

  const openExport = async () => {
    setError('')
    setExportFormat('json')
    setExportSubjects([])
    setExportTestIds([])
    setExportOpen(true)
    setExportCatalogLoading(true)
    try {
      const subjectRequests = subjects.map(async (subject) => {
        const [active, archived] = await Promise.all([
          apiRequest<{ status: string; tests: EditorTestSummary[] }>(
            `/api/editor/tests?${new URLSearchParams({ subject, status: 'active' }).toString()}`
          ),
          apiRequest<{ status: string; tests: EditorTestSummary[] }>(
            `/api/editor/tests?${new URLSearchParams({ subject, status: 'archived' }).toString()}`
          ),
        ])
        return [...active.tests, ...archived.tests]
      })
      const groups = await Promise.all(subjectRequests)
      const testsById = new Map(groups.flat().map((test) => [test.id, test]))
      setExportCatalog([...testsById.values()].sort((left, right) =>
        `${left.subject}\0${left.title}`.localeCompare(`${right.subject}\0${right.title}`, 'ru')
      ))
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setExportCatalogLoading(false)
    }
  }

  const toggleExportSubject = (subject: string, checked: boolean) => {
    setExportSubjects((current) =>
      checked ? [...new Set([...current, subject])] : current.filter((value) => value !== subject)
    )
    setExportTestIds((current) =>
      current.filter((testId) =>
        !exportCatalog.some((test) => test.id === testId && test.subject === subject)
      )
    )
  }

  const toggleExportTest = (subject: string, testId: string, checked: boolean) => {
    if (exportSubjects.includes(subject)) {
      if (!checked) {
        setExportSubjects((current) => current.filter((value) => value !== subject))
        setExportTestIds((current) => [
          ...new Set([
            ...current,
            ...exportCatalog
              .filter((test) => test.subject === subject && test.id !== testId)
              .map((test) => test.id),
          ]),
        ])
      }
      return
    }

    setExportTestIds((current) =>
      checked ? [...new Set([...current, testId])] : current.filter((id) => id !== testId)
    )
  }

  const exportBank = async (format: ImportFormat) => {
    if (exportSubjects.length === 0 && exportTestIds.length === 0) {
      setError('Выберите предмет или темы для экспорта.')
      return
    }
    setExportingFormat(format)
    setError('')
    try {
      const params = new URLSearchParams({ format })
      exportSubjects.forEach((subject) => params.append('subject', subject))
      exportTestIds.forEach((testId) => params.append('testId', testId))
      const response = await apiRequest<{
        status: string
        filename: string
        content: string
      }>(`/api/editor/export?${params.toString()}`)
      downloadText(
        response.filename,
        response.content,
        format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8'
      )
      setExportOpen(false)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setExportingFormat(null)
    }
  }

  const previewImport = async () => {
    if (!importFile) return
    setImportLoading(true)
    setError('')
    setImportPreview(null)
    try {
      const response = await apiRequest<ImportPreview>('/api/editor/import', {
        method: 'POST',
        body: JSON.stringify({
          action: 'preview',
          format: importFile.format,
          content: importFile.content,
        }),
      })
      setImportPreview(response)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setImportLoading(false)
    }
  }

  const applyImport = async () => {
    if (!importFile || !importPreview) return
    setImportLoading(true)
    setError('')
    try {
      const response = await apiRequest<{
        status: string
        message: string
      }>('/api/editor/import', {
        method: 'POST',
        body: JSON.stringify({
          action: 'apply',
          format: importFile.format,
          content: importFile.content,
        }),
      })
      setNotice(response.message)
      setImportOpen(false)
      setImportFile(null)
      setImportPreview(null)
      await loadSubjects()
      setTestListMode('active')
      await loadTests(selectedSubject, 'active')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setImportLoading(false)
    }
  }

  const addQuestion = () => {
    if (!activeTest) return
    const nextId = activeTest.questions.reduce((max, question) => Math.max(max, question.id), 0) + 1
    setActiveTest({
      ...activeTest,
      questions: [
        ...activeTest.questions,
        {
          id: nextId,
          question: '',
          selection: 'single',
          options: { A: '', B: '' },
          correct_answer: [],
          explanation: '',
          type: 'multiple_choice',
        },
      ],
    })
  }

  const updateImportFile = async (file: File | undefined) => {
    setImportPreview(null)
    if (!file) {
      setImportFile(null)
      return
    }
    const nameParts = file.name.split('.')
    const extension = nameParts[nameParts.length - 1]?.toLowerCase()
    if ((extension !== 'json' && extension !== 'csv') || file.size > 2_000_000) {
      setImportFile(null)
      setError('Выберите JSON или CSV файл размером не более 2 МБ.')
      return
    }
    setError('')
    setImportFile({
      format: extension,
      content: await file.text(),
      name: file.name,
    })
  }

  const renderTestList = () => (
    <Card
      title={!isMobile ? `Тесты (${tests.length})` : undefined}
      className="portal-editor-test-list"
      extra={selectedSubject ? (
        <Button
          loading={loading}
          disabled={isBusy && !loading}
          onClick={() => void loadTests(selectedSubject, testListMode)}
        >
          Обновить
        </Button>
      ) : null}
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <div className="portal-editor-subject-controls">
          <label>
            <Text strong>Предмет</Text>
            <Select
              aria-label="Выбрать предмет для редактирования"
              placeholder="Выберите предмет"
              value={selectedSubject}
              style={{ width: '100%' }}
              virtual={!isMobile}
              disabled={loading || subjects.length === 0 || isBusy}
              showSearch
              optionFilterProp="label"
              options={subjects.map((subject) => ({ value: subject, label: subject }))}
              onChange={selectSubject}
            />
          </label>
          <Segmented<TestListMode>
            aria-label="Режим списка тестов"
            block
            value={testListMode}
            disabled={!selectedSubject || loading || isBusy}
            options={[
              { label: `Активные · ${testCounts.active}`, value: 'active' },
              { label: `Архив · ${testCounts.archived}`, value: 'archived' },
            ]}
            onChange={selectTestListMode}
          />
        </div>

        {loading ? (
          <div className="portal-editor-loading">
            <Spin tip="Загружаем список тестов..." />
          </div>
        ) : subjects.length === 0 ? (
          <Empty description="Пока нет предметов. Создайте тест, чтобы начать." />
        ) : !selectedSubject ? (
          <Empty description="Выберите предмет, чтобы загрузить его тесты." />
        ) : tests.length === 0 ? (
          <Empty
            description={testListMode === 'archived'
              ? 'В архиве этого предмета пока нет тестов.'
              : 'В этом предмете пока нет активных тестов.'}
          />
        ) : (
          <Space direction="vertical" size={8} style={{ width: '100%' }}>
            {tests.map((test) => (
              <div
                className={`portal-editor-test-item${activeTest?.id === test.id ? ' is-active' : ''}`}
                key={test.id}
              >
                <button
                  type="button"
                  className="portal-editor-test-select"
                  disabled={isBusy || test.status === 'archived'}
                  aria-busy={openingTestId === test.id}
                  onClick={() => void openTest(test.id)}
                >
                  <span className="portal-editor-test-item-title-row">
                    <span className="portal-editor-test-item-title">{test.title}</span>
                    {openingTestId === test.id && <Spin size="small" />}
                  </span>
                  <span className="portal-editor-test-item-subject">{test.subject}</span>
                  <span className="portal-editor-test-item-owner">
                    Тенант: {test.tenantId} · Автор: {test.author}
                  </span>
                  <span className="portal-editor-test-item-meta">
                    {test.status === 'archived'
                      ? `В архиве · до архива: ${test.archivedFromStatus === 'published' ? `опубликован v${test.version ?? '?'}` : 'черновик'}`
                      : test.status === 'published'
                        ? `Опубликован v${test.version ?? '?'}`
                        : 'Черновик'}
                    {test.hasDraft ? ' · есть изменения' : ''}
                    {' · '}{test.questionCount} вопр.
                    {test.hasAttempts ? ' · есть попытки' : ''}
                  </span>
                  <span className="portal-editor-test-item-updated">
                    <ClockCircleOutlined aria-hidden="true" />
                    <span>Последнее изменение: {formatUpdatedAt(test.updatedAt)}</span>
                  </span>
                </button>
                <div className="portal-editor-test-actions">
                  {test.status !== 'archived' && (
                    <Button
                      type="text"
                      icon={<CopyOutlined />}
                      aria-label={`Дублировать тест ${test.title}`}
                      title={`Дублировать тест ${test.title}`}
                      loading={duplicatingTestId === test.id}
                      disabled={isBusy && duplicatingTestId !== test.id}
                      onClick={() => void duplicateTest(test.id)}
                    />
                  )}
                  {test.status === 'archived' ? (
                    <Button
                      type="text"
                      icon={<RollbackOutlined />}
                      aria-label={`Восстановить тест ${test.title}`}
                      title={`Восстановить тест ${test.title}`}
                      loading={changingTestId === test.id}
                      disabled={isBusy && changingTestId !== test.id}
                      onClick={() => void changeTestAction('restore', test)}
                    />
                  ) : (
                    <Button
                      type="text"
                      icon={<InboxOutlined />}
                      aria-label={`Архивировать тест ${test.title}`}
                      title={`Архивировать тест ${test.title}`}
                      loading={changingTestId === test.id}
                      disabled={isBusy && changingTestId !== test.id}
                      onClick={() => confirmArchive(test)}
                    />
                  )}
                  <Button
                    danger
                    type="text"
                    icon={<DeleteOutlined />}
                    aria-label={`Удалить тест ${test.title}`}
                    title={test.hasAttempts
                      ? 'Нельзя удалить: по тесту уже есть попытки прохождения.'
                      : `Удалить тест ${test.title}`}
                    disabled={test.hasAttempts || (isBusy && changingTestId !== test.id)}
                    loading={changingTestId === test.id}
                    onClick={() => confirmDelete(test)}
                  />
                </div>
              </div>
            ))}
          </Space>
        )}
      </Space>
    </Card>
  )

  return (
    <main className="portal-editor-page">
      <header className="portal-editor-header">
        <Button icon={<ArrowLeftOutlined />} disabled={isBusy} onClick={onBack}>На главную</Button>
        <Title level={2}>Редактор тестов</Title>
      </header>

      <section className="portal-editor-layout">
        {error && <Alert type="error" showIcon message={error} closable onClose={() => setError('')} />}
        {notice && <Alert type="success" showIcon message={notice} closable onClose={() => setNotice('')} />}

        <Card className="portal-editor-toolbar">
          <Space wrap>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              disabled={isBusy}
              onClick={() => setCreateOpen(true)}
            >
              Новый тест
            </Button>
            <Button
              icon={<FilePdfOutlined />}
              disabled={isBusy}
              onClick={onOpenPrint}
            >
              Печатные варианты PDF
            </Button>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'import', icon: <UploadOutlined />, label: 'Импортировать тесты' },
                  { key: 'export', icon: <DownloadOutlined />, label: 'Экспортировать тесты' },
                ],
                onClick: ({ key }) => {
                  if (key === 'import') openImport()
                  if (key === 'export') void openExport()
                },
              }}
            >
              <Button icon={<FileAddOutlined />} disabled={isBusy}>
                Импорт / экспорт
              </Button>
            </Dropdown>
          </Space>
        </Card>

        <div className="portal-editor-columns">
          {!isMobile && renderTestList()}
          {isMobile && (
            <Button
              className="portal-editor-mobile-test-picker"
              disabled={isBusy}
              aria-label={activeTest
                ? `Выбран тест ${activeTest.title}. Открыть список тестов`
                : 'Выбрать тест из списка'}
              onClick={() => setMobileTestPickerOpen(true)}
            >
              <span className="portal-editor-mobile-test-picker-copy">
                <span className="portal-editor-mobile-test-picker-label">Тест для редактирования</span>
                <span className="portal-editor-mobile-test-picker-title">
                  {activeTest
                    ? `${activeTest.subject} · ${activeTest.title}`
                    : selectedSubject
                      ? `${selectedSubject} · выберите тест`
                      : 'Выберите предмет и тест'}
                </span>
              </span>
              <DownOutlined aria-hidden="true" />
            </Button>
          )}

          <Card className="portal-editor-workspace">
            {openingTestId ? (
              <div className="portal-editor-loading">
                <Spin tip="Загружаем выбранный тест..." />
              </div>
            ) : !activeTest ? (
              <Empty description="Выберите тест или создайте новый." />
            ) : (
              <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <div className="portal-editor-title-row">
                  <div>
                    <Title level={3}>{activeTest.title || 'Новый тест'}</Title>
                    <Text type="secondary">
                      {activeTest.status === 'published'
                        ? `Опубликованная версия ${activeTest.version ?? ''}`
                        : 'Тест ещё не опубликован'}
                      {activeTest.hasDraft ? ' · редактируется черновик' : ''}
                    </Text>
                  </div>
                  <Space wrap>
                    <Button
                      icon={<HistoryOutlined />}
                      disabled={isBusy || activeTest.version === null}
                      onClick={() => void openVersionHistory()}
                    >
                      История версий
                    </Button>
                    <Button
                      icon={<SaveOutlined />}
                      loading={saving}
                      disabled={isBusy && !saving}
                      onClick={() => void saveDraft()}
                    >
                      Сохранить черновик
                    </Button>
                    <Button
                      type="primary"
                      loading={saving}
                      disabled={isBusy && !saving}
                      onClick={() => void publishTest()}
                    >
                      Опубликовать
                    </Button>
                  </Space>
                </div>

                <div className="portal-editor-metadata">
                  <label>
                    <Text strong>Предмет</Text>
                    <Select
                      aria-label="Предмет теста"
                      value={activeTest.subject || undefined}
                      disabled={isBusy}
                      style={{ width: '100%' }}
                      mode="tags"
                      maxCount={1}
                      showSearch
                      optionFilterProp="label"
                      placeholder="Выберите предмет или введите новый"
                      options={subjects.map((subject) => ({ value: subject, label: subject }))}
                      onChange={(values) =>
                        setActiveTest({
                          ...activeTest,
                          subject: Array.isArray(values) ? values[0] ?? '' : String(values),
                        })
                      }
                    />
                  </label>
                  <label>
                    <Text strong>Название теста</Text>
                    <Input
                      aria-label="Название теста"
                      value={activeTest.title}
                      disabled={isBusy}
                      maxLength={160}
                      onChange={(event) =>
                        setActiveTest({ ...activeTest, title: event.target.value })
                      }
                    />
                  </label>
                </div>

                <Divider orientation="left" plain>
                  Вопросы ({activeTest.questions.length})
                </Divider>
                {activeTest.questions.length > 0 && (
                  <Button icon={<PlusOutlined />} disabled={isBusy} onClick={addQuestion}>
                    Добавить вопрос
                  </Button>
                )}
                {activeTest.questions.map((question, index) => (
                  <QuestionCard
                    key={`${activeTest.id}-${question.id}-${index}`}
                    question={question}
                    index={index}
                    disabled={isBusy}
                    collapsible={isMobile}
                    initiallyCollapsed={index > 0 && Boolean(question.question.trim())}
                    onChange={(next) => updateQuestion(index, next)}
                    onRemove={() =>
                      setActiveTest({
                        ...activeTest,
                        questions: activeTest.questions.filter((_, itemIndex) => itemIndex !== index),
                      })
                    }
                  />
                ))}
                <Button icon={<PlusOutlined />} disabled={isBusy} onClick={addQuestion}>
                  Добавить вопрос
                </Button>

                <Collapse
                  items={[{
                    key: 'preview',
                    label: 'Предпросмотр теста',
                    children: activeTest.questions.length === 0 ? (
                      <Empty description="Добавьте вопросы для предпросмотра." />
                    ) : (
                      <div className="portal-editor-preview">
                        {activeTest.questions.map((question, index) => (
                          <article key={`${question.id}-${index}`}>
                            <Text strong>{index + 1}. {question.question || 'Текст вопроса не заполнен'}</Text>
                            {question.type === 'cloze' && question.cloze && (
                              <div className="portal-editor-cloze-preview">
                                {(() => {
                                  const parts: ReactNode[] = []
                                  let cursor = 0
                                  const blanks = [...question.cloze.blanks].sort((a, b) => a.start - b.start)
                                  blanks.forEach((blank, blankIndex) => {
                                    if (blank.start > cursor) parts.push(question.cloze!.text.slice(cursor, blank.start))
                                    parts.push(
                                      <span className="portal-editor-cloze-preview-blank" key={blank.id}>
                                        [Dropdown {blankIndex + 1}]
                                      </span>
                                    )
                                    cursor = blank.end
                                  })
                                  if (cursor < question.cloze.text.length) parts.push(question.cloze.text.slice(cursor))
                                  return parts
                                })()}
                              </div>
                            )}
                            <ul>
                              {Object.entries(question.options).map(([key, value]) => (
                                <li key={key}>
                                  {key}. {value || 'Текст варианта не заполнен'}
                                  {question.correct_answer.includes(key) && <Tag color="green">Верный ответ</Tag>}
                                </li>
                              ))}
                            </ul>
                          </article>
                        ))}
                      </div>
                    ),
                  }]}
                />
              </Space>
            )}
          </Card>
        </div>
      </section>

      {isMobile && (
        <Drawer
          className="portal-editor-test-picker-drawer"
          title="Выбор теста"
          placement="bottom"
          height="82vh"
          open={mobileTestPickerOpen}
          destroyOnClose
          onClose={() => setMobileTestPickerOpen(false)}
        >
          {renderTestList()}
        </Drawer>
      )}

      <Modal
        title="Создать тест"
        open={createOpen}
        closable={!saving}
        keyboard={!saving}
        onCancel={() => {
          if (!saving) setCreateOpen(false)
        }}
        onOk={() => void createTest()}
        okText="Создать"
        confirmLoading={saving}
        cancelButtonProps={{ disabled: saving }}
        okButtonProps={{ disabled: saving || !newSubject.trim() || !newTitle.trim() }}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <label>
            <Text strong>Предмет</Text>
            <Select
              aria-label="Предмет нового теста"
              value={newSubject || undefined}
              disabled={saving}
              style={{ width: '100%' }}
              mode="tags"
              maxCount={1}
              showSearch
              optionFilterProp="label"
              placeholder="Выберите предмет или введите новый"
              options={subjects.map((subject) => ({ value: subject, label: subject }))}
              onChange={(values) => setNewSubject(Array.isArray(values) ? values[0] ?? '' : String(values))}
            />
          </label>
          <label>
            <Text strong>Название теста</Text>
            <Input
              aria-label="Название нового теста"
              value={newTitle}
              disabled={saving}
              maxLength={160}
              onChange={(event) => setNewTitle(event.target.value)}
            />
          </label>
        </Space>
      </Modal>

      <Modal
        title="Экспорт тестов"
        open={exportOpen}
        closable={!exportingFormat}
        keyboard={!exportingFormat}
        onCancel={() => {
          if (!exportingFormat) setExportOpen(false)
        }}
        onOk={() => void exportBank(exportFormat)}
        okText={`Экспортировать ${exportFormat.toUpperCase()}`}
        cancelText="Отмена"
        confirmLoading={exportingFormat !== null}
        okButtonProps={{
          disabled: exportingFormat !== null || (exportSubjects.length === 0 && exportTestIds.length === 0),
        }}
        width="min(720px, calc(100vw - 24px))"
      >
        {exportCatalogLoading ? (
          <Spin />
        ) : (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Radio.Group
              aria-label="Формат экспорта"
              optionType="button"
              buttonStyle="solid"
              value={exportFormat}
              disabled={exportingFormat !== null}
              options={[
                { label: 'JSON', value: 'json' },
                { label: 'CSV', value: 'csv' },
              ]}
              onChange={(event) => {
                if (event.target.value === 'json' || event.target.value === 'csv') {
                  setExportFormat(event.target.value)
                }
              }}
            />
            <Alert
              type="info"
              showIcon
              message="Выгрузка включает тесты из архива."
              description="Если у теста есть черновик, будет выгружен он; иначе — опубликованная версия."
            />
            <Paragraph type="secondary">
              Отметьте предмет целиком или разверните его и выберите отдельные темы.
            </Paragraph>
            {subjects.map((subject) => {
              const subjectTests = exportCatalog.filter((test) => test.subject === subject)
              const subjectSelected = exportSubjects.includes(subject)
              const subjectTestIds = subjectTests
                .filter((test) => exportTestIds.includes(test.id))
                .map((test) => test.id)
              return (
                <div key={subject} style={{ borderBottom: '1px solid #f0f0f0', paddingBottom: 12 }}>
                  <Checkbox
                    checked={subjectSelected}
                    indeterminate={!subjectSelected && subjectTestIds.length > 0}
                    onChange={(event) => toggleExportSubject(subject, event.target.checked)}
                  >
                    <Text strong>{subject}</Text>
                  </Checkbox>
                  <Space direction="vertical" size={6} style={{ width: '100%', padding: '8px 0 0 24px' }}>
                    {subjectTests.map((test) => {
                      const checked = subjectSelected || exportTestIds.includes(test.id)
                      return (
                        <Checkbox
                          key={test.id}
                          className="portal-editor-export-checkbox"
                          checked={checked}
                          onChange={(event) =>
                            toggleExportTest(subject, test.id, event.target.checked)
                          }
                        >
                          <div className="portal-editor-export-label">
                            <span>{test.title}</span>
                            <Tag color={
                              test.status === 'archived'
                                ? 'default'
                                : test.status === 'published'
                                  ? 'blue'
                                  : 'gold'
                            }>
                              {test.status === 'archived'
                                ? 'В архиве'
                                : test.status === 'published'
                                  ? 'Опубликован'
                                  : 'Черновик'}
                            </Tag>
                            <Tag color={
                              test.hasDraft ? 'gold' : test.version !== null ? 'green' : 'default'
                            }>
                              {test.hasDraft
                                ? 'Источник: черновик'
                                : test.version !== null
                                  ? 'Источник: опубликованная версия'
                                  : 'Нет версии для экспорта'}
                            </Tag>
                          </div>
                        </Checkbox>
                      )
                    })}
                    {subjectTests.length === 0 && (
                      <Text type="secondary">Нет тем в этом предмете</Text>
                    )}
                  </Space>
                </div>
              )
            })}
          </Space>
        )}
      </Modal>

      <Modal
        title="Импорт тестов"
        open={importOpen}
        closable={!importLoading}
        keyboard={!importLoading}
        onCancel={() => {
          if (importLoading) return
          setImportOpen(false)
          setImportPreview(null)
          setImportFile(null)
        }}
        footer={[
          <Button
            key="cancel"
            disabled={importLoading}
            onClick={() => {
              setImportOpen(false)
              setImportPreview(null)
              setImportFile(null)
            }}
          >
            Отмена
          </Button>,
          <Button
            key="preview"
            icon={<FileAddOutlined />}
            disabled={!importFile || importLoading}
            loading={importLoading}
            onClick={() => void previewImport()}
          >
            Проверить и показать
          </Button>,
          <Button
            key="apply"
            type="primary"
            disabled={!importPreview || importLoading}
            loading={importLoading}
            onClick={() => void applyImport()}
          >
            Импортировать черновики
          </Button>,
        ]}
        width={720}
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Paragraph>
            Выберите JSON или CSV. Сначала файл будет проверен и показан для предпросмотра;
            импорт создаёт черновики и не публикует тесты.
          </Paragraph>
          <Paragraph type="secondary">
            Совпавший ID обновит черновик только если файл относится к тому же банку. В остальных
            случаях будет создан новый черновик; архивный тест сначала нужно восстановить.
            Предпросмотр покажет действие для каждого теста.
          </Paragraph>
          <input
            aria-label="Файл импорта JSON или CSV"
            type="file"
            accept=".json,.csv,application/json,text/csv"
            disabled={importLoading}
            onChange={(event) => void updateImportFile(event.target.files?.[0])}
          />
          {importFile && <Text type="secondary">Файл: {importFile.name}</Text>}
          <Space wrap size={[8, 4]}>
            <Text type="secondary">Шаблоны:</Text>
            <a href="/templates/test-import.v1.json" download="test-import.v1.json">
              Скачать шаблон JSON
            </a>
            <a href="/templates/test-import.v1.csv" download="test-import.v1.csv">
              Скачать шаблон CSV
            </a>
          </Space>
          {importPreview && (
            <div className="portal-editor-import-preview">
              <Alert
                type="info"
                showIcon
                message={`Проверено тестов: ${importPreview.tests.length}; вопросов: ${importPreview.totalQuestions}`}
                description={`Банк назначения: ${importPreview.testBankId}`}
              />
              {importPreview.tests.map((test, index) => (
                <div className="portal-editor-import-item" key={`${test.title}-${index}`}>
                  <span>{test.subject} · {test.title}</span>
                  <Tag color={test.action === 'create_draft' ? 'blue' : 'orange'}>
                    {test.action === 'create_draft' ? 'Новый черновик' : 'Обновить черновик'}
                  </Tag>
                  <Text type="secondary">{test.questionCount} вопр.</Text>
                </div>
              ))}
            </div>
          )}
        </Space>
      </Modal>

      <Modal
        title={`История версий${activeTest ? ` · ${activeTest.title}` : ''}`}
        open={versionHistoryOpen}
        onCancel={closeVersionHistory}
        footer={<Button onClick={closeVersionHistory}>Закрыть</Button>}
        width="min(960px, calc(100vw - 24px))"
      >
        {versionHistoryError && (
          <Alert
            type="error"
            showIcon
            closable
            message={versionHistoryError}
            onClose={() => setVersionHistoryError('')}
            style={{ marginBottom: 12 }}
          />
        )}
        {versionHistoryLoading ? (
          <div className="portal-editor-loading">
            <Spin tip="Загружаем историю версий..." />
          </div>
        ) : versionHistory.length === 0 ? (
          <Empty description="У этого теста пока нет опубликованных версий." />
        ) : (
          <div className="portal-editor-version-history">
            <nav aria-label="Список версий" className="portal-editor-version-list">
              {versionHistory.map((version) => (
                <Button
                  key={version.id}
                  type={selectedVersion?.id === version.id ? 'primary' : 'default'}
                  disabled={selectedVersionLoading}
                  onClick={() => void loadHistoricalVersion(version.id)}
                >
                  <span>Версия {version.version}</span>
                  <span>{new Date(version.publishedAt).toLocaleString('ru-RU')}</span>
                </Button>
              ))}
            </nav>
            <section className="portal-editor-version-content">
              {selectedVersionLoading ? (
                <div className="portal-editor-loading">
                  <Spin tip="Загружаем версию..." />
                </div>
              ) : selectedVersion ? (
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  <div>
                    <Title level={4}>Версия {selectedVersion.version}</Title>
                    <Text type="secondary">
                      Опубликована {new Date(selectedVersion.publishedAt).toLocaleString('ru-RU')}
                      {' · '}Автор: {selectedVersion.author}
                      {' · '}{selectedVersion.questions.length} вопр.
                    </Text>
                  </div>
                  {selectedVersion.questions.map((question, index) => (
                    <Card
                      key={`${selectedVersion.id}-${question.id}-${index}`}
                      size="small"
                      title={`${index + 1}. ${question.question || 'Вопрос без текста'}`}
                    >
                      <Space direction="vertical" size={4}>
                        {Object.entries(question.options).map(([key, value]) => (
                          <Text
                            key={key}
                            type={question.correct_answer.includes(key) ? 'success' : undefined}
                          >
                            {key}. {value}
                            {question.correct_answer.includes(key) ? ' · верный ответ' : ''}
                          </Text>
                        ))}
                        {question.explanation && (
                          <Text type="secondary">Пояснение: {question.explanation}</Text>
                        )}
                      </Space>
                    </Card>
                  ))}
                </Space>
              ) : (
                <Empty description="Выберите версию для просмотра." />
              )}
            </section>
          </div>
        )}
      </Modal>
    </main>
  )
}
