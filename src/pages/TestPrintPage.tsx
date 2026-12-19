import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Empty,
  InputNumber,
  Radio,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd'
import {
  ArrowLeftOutlined,
  DownloadOutlined,
  FilePdfOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { ApiError, apiRequest } from '../utils/api'
import {
  allocateQuestions,
  generatePrintVariants,
  type AnswerOrderMode,
  type PrintGenerationSettings,
  type PrintSourceTest,
  type QuestionAllocationMode,
  type QuestionOrderMode,
  type QuestionSourcePool,
  type QuestionSelectionMode,
} from '../utils/test-variants'

const { Text, Title } = Typography
type TestPdfFiles = import('../utils/test-pdf').TestPdfFiles

interface PrintCatalogItem {
  id: string
  subject: string
  title: string
  questionCount: number
  version: number
}

interface Props {
  onBack: () => void
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      print_test_unavailable: 'Один из выбранных опубликованных тестов больше недоступен. Обновите список.',
      invalid_print_request: 'Проверьте выбранный предмет и список тестов.',
    }
    return messages[error.status] ?? error.message
  }
  return error instanceof Error ? error.message : 'Не удалось создать PDF. Попробуйте ещё раз.'
}

function downloadFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function TestPrintPage({ onBack }: Props) {
  const [catalog, setCatalog] = useState<PrintCatalogItem[]>([])
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [subject, setSubject] = useState<string>()
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([])
  const [questionCount, setQuestionCount] = useState<number>()
  const [sheetCount, setSheetCount] = useState(1)
  const [variantCount, setVariantCount] = useState(4)
  const [allocationMode, setAllocationMode] = useState<QuestionAllocationMode>('proportional')
  const [manualPercentages, setManualPercentages] = useState<Record<string, number>>({})
  const [questionSelection, setQuestionSelection] = useState<QuestionSelectionMode>('shared')
  const [questionOrder, setQuestionOrder] = useState<QuestionOrderMode>('source')
  const [answerOrder, setAnswerOrder] = useState<AnswerOrderMode>('source')
  const [pdfFiles, setPdfFiles] = useState<TestPdfFiles | null>(null)

  const loadCatalog = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await apiRequest<{ status: string; tests: PrintCatalogItem[] }>(
        '/api/editor/export?format=print-catalog'
      )
      setCatalog(response.tests)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCatalog()
  }, [loadCatalog])

  const subjects = useMemo(
    () => [...new Set(catalog.map((test) => test.subject))].sort((left, right) =>
      left.localeCompare(right, 'ru')
    ),
    [catalog]
  )
  const subjectTests = useMemo(
    () => catalog.filter((test) => test.subject === subject),
    [catalog, subject]
  )
  const selectedTests = useMemo(
    () => subjectTests.filter((test) => selectedTestIds.includes(test.id)),
    [subjectTests, selectedTestIds]
  )
  const availableQuestionCount = selectedTests.reduce(
    (total, test) => total + test.questionCount,
    0
  )
  const sheetPlan = useMemo(() => {
    const sideCount = sheetCount * 2
    const count = questionCount ?? 0
    if (count < 1 || sideCount < 1) return null
    const baseCount = Math.floor(count / sideCount)
    const remainder = count % sideCount
    return {
      sideCount,
      density: Math.ceil(count / sideCount),
      distribution: Array.from(
        { length: sideCount },
        (_, index) => baseCount + (index < remainder ? 1 : 0)
      ),
    }
  }, [questionCount, sheetCount])

  const changeSelectedTests = (nextTestIds: string[]) => {
    setSelectedTestIds(nextTestIds)
    setPdfFiles(null)
    setManualPercentages((current) =>
      Object.fromEntries(nextTestIds.map((id) => [id, current[id] ?? 100]))
    )
    const nextAvailableCount = subjectTests
      .filter((test) => nextTestIds.includes(test.id))
      .reduce((total, test) => total + test.questionCount, 0)
    setQuestionCount((current) =>
      nextAvailableCount === 0
        ? undefined
        : Math.min(current ?? Math.min(20, nextAvailableCount), nextAvailableCount)
    )
  }

  const changeSubject = (nextSubject: string) => {
    setSubject(nextSubject)
    setSelectedTestIds([])
    setQuestionCount(undefined)
    setPdfFiles(null)
    setManualPercentages({})
  }

  const allocationPreview = useMemo((): { counts: Map<string, number> | null; error: string } => {
    if (!questionCount || selectedTests.length === 0) return { counts: null, error: '' }
    try {
      const previewSources: QuestionSourcePool[] = selectedTests.map((test) => ({
        id: test.id,
        title: test.title,
        questionCount: test.questionCount,
      }))
      return {
        counts: allocateQuestions(
          previewSources,
          questionCount,
          allocationMode,
          manualPercentages
        ),
        error: '',
      }
    } catch (allocationError) {
      return {
        counts: null,
        error: allocationError instanceof Error
          ? allocationError.message
          : 'Не удалось рассчитать распределение вопросов.',
      }
    }
  }, [allocationMode, manualPercentages, questionCount, selectedTests])

  const generatePdfs = async () => {
    if (!subject || !questionCount || selectedTestIds.length === 0) {
      setError('Выберите предмет, тесты и количество вопросов.')
      return
    }
    setGenerating(true)
    setError('')
    setPdfFiles(null)
    try {
      const params = new URLSearchParams({
        format: 'print-source',
        subject,
      })
      for (const id of selectedTestIds) params.append('testId', id)
      const response = await apiRequest<{ status: string; tests: PrintSourceTest[] }>(
        `/api/editor/export?${params.toString()}`
      )
      const settings: PrintGenerationSettings = {
        questionCount,
        variantCount,
        allocationMode,
        manualPercentages,
        questionSelection,
        questionOrder,
        answerOrder,
      }
      const variants = generatePrintVariants(response.tests, settings)
      const { createTestPdfFiles } = await import('../utils/test-pdf')
      const files = await createTestPdfFiles(
        subject,
        variants,
        questionSelection,
        sheetCount,
        'sheets'
      )
      setPdfFiles(files)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setGenerating(false)
    }
  }

  return (
    <main className="portal-print-page">
      <header className="portal-print-header">
        <Button icon={<ArrowLeftOutlined />} onClick={onBack}>
          К редактору
        </Button>
        <Title level={2}>Печатные варианты теста</Title>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadCatalog()}>
          Обновить
        </Button>
      </header>

      <section className="portal-print-content">
        {error && <Alert type="error" showIcon message={error} closable onClose={() => setError('')} />}
        <Alert
          type="info"
          showIcon
          message="В генерацию попадут только опубликованные версии тестов активного тенанта. Черновики не используются."
        />

        <Card title="1. Предмет и исходные тесты">
          {loading ? (
            <div className="portal-editor-loading"><Spin size="large" /></div>
          ) : catalog.length === 0 ? (
            <Empty description="Нет опубликованных тестов с доступными версиями." />
          ) : (
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <label className="portal-print-field">
                <Text strong>Предмет</Text>
                <Select
                  aria-label="Предмет для печатного теста"
                  placeholder="Выберите предмет"
                  value={subject}
                  options={subjects.map((value) => ({ value, label: value }))}
                  onChange={changeSubject}
                  showSearch
                  optionFilterProp="label"
                />
              </label>

              {subject && subjectTests.length > 0 && (
                <div className="portal-print-test-picker">
                  <div className="portal-print-test-picker-header">
                    <Text strong>Опубликованные тесты по предмету</Text>
                    <Space wrap>
                      <Button size="small" onClick={() => changeSelectedTests(subjectTests.map((test) => test.id))}>
                        Выбрать все
                      </Button>
                      <Button size="small" onClick={() => changeSelectedTests([])}>
                        Снять выбор
                      </Button>
                    </Space>
                  </div>
                  <Checkbox.Group
                    value={selectedTestIds}
                    onChange={(values) =>
                      changeSelectedTests(values.filter((value): value is string => typeof value === 'string'))
                    }
                    className="portal-print-test-list"
                  >
                    {subjectTests.map((test) => (
                      <Checkbox key={test.id} value={test.id} className="portal-print-test-option">
                        <span className="portal-print-test-info">
                          <span>{test.title}</span>
                          <span className="portal-print-test-meta">
                            {test.questionCount} вопр. · версия {test.version}
                          </span>
                        </span>
                      </Checkbox>
                    ))}
                  </Checkbox.Group>
                  {selectedTests.length > 0 && (
                    <Text type="secondary">
                      Выбрано тестов: {selectedTests.length}; вопросов в пулах: {availableQuestionCount}.
                    </Text>
                  )}
                </div>
              )}
              {subject && subjectTests.length === 0 && (
                <Empty description="Для этого предмета нет опубликованных тестов." />
              )}
            </Space>
          )}
        </Card>

        <Card title="2. Размер и распределение вопросов">
          <div className="portal-print-number-fields">
            <label className="portal-print-field">
              <Text strong>Вопросов в каждом варианте (N)</Text>
              <InputNumber
                aria-label="Количество вопросов в варианте"
                min={1}
                max={availableQuestionCount || undefined}
                precision={0}
                value={questionCount}
                disabled={selectedTests.length === 0}
                onChange={(value) => {
                  setQuestionCount(value ?? undefined)
                  setPdfFiles(null)
                }}
                style={{ width: '100%' }}
              />
              <Text type="secondary">Не больше {availableQuestionCount} выбранных вопросов.</Text>
            </label>
            <label className="portal-print-field">
              <Text strong>Количество разных вариантов (M)</Text>
              <InputNumber
                aria-label="Количество разных вариантов"
                min={1}
                max={100}
                precision={0}
                value={variantCount}
                onChange={(value) => {
                  setVariantCount(value ?? 1)
                  setPdfFiles(null)
                }}
                style={{ width: '100%' }}
              />
            </label>
            <label className="portal-print-field">
              <Text strong>Количество листов при двусторонней печати</Text>
              <InputNumber
                aria-label="Количество листов при двусторонней печати"
                min={1}
                max={100}
                precision={0}
                value={sheetCount}
                onChange={(value) => {
                  setSheetCount(value ?? 1)
                  setPdfFiles(null)
                }}
                style={{ width: '100%' }}
              />
              <Text type="secondary">
                1 лист даёт 2 печатные стороны. Распределение вопросов по сторонам рассчитывается автоматически.
              </Text>
            </label>
          </div>
          {sheetPlan && (
            <Alert
              type="info"
              showIcon
              message={`План размещения: ${sheetPlan.sideCount} сторон, рассчитанная плотность — ${sheetPlan.density} вопросов на сторону. Распределение: ${sheetPlan.distribution.join(', ')}.`}
            />
          )}
          <Alert
            type="info"
            showIcon
            message="Поля PDF — 10 мм с каждой стороны. Вопросы размещаются в две колонки на листе A4 горизонтально."
          />

          <div className="portal-print-setting">
            <Text strong>Распределение вопросов между выбранными тестами</Text>
            <Radio.Group
              value={allocationMode}
              onChange={(event) => {
                setAllocationMode(event.target.value)
                setPdfFiles(null)
              }}
            >
              <Space direction="vertical">
                <Radio value="proportional">Пропорционально количеству вопросов в каждом тесте</Radio>
                <Radio value="equal">Поровну из каждого теста</Radio>
                <Radio value="manual">Указать процент для каждого теста</Radio>
              </Space>
            </Radio.Group>
          </div>

          {allocationMode === 'manual' && selectedTests.length > 0 && (
            <div className="portal-print-manual-weights">
              <Text type="secondary">
                Процент задаёт вес от пула исходного теста. Количества будут пропорционально
                подстроены под N; если тест исчерпается, остаток распределится между другими.
              </Text>
              {selectedTests.map((test) => (
                <div className="portal-print-weight-row" key={test.id}>
                  <span>{test.title} <Text type="secondary">({test.questionCount})</Text></span>
                  <InputNumber
                    aria-label={`Процент вопросов теста ${test.title}`}
                    min={0}
                    max={100}
                    precision={0}
                    addonAfter="%"
                    value={manualPercentages[test.id] ?? 100}
                    onChange={(value) => {
                      setManualPercentages((current) => ({
                        ...current,
                        [test.id]: value ?? 0,
                      }))
                      setPdfFiles(null)
                    }}
                  />
                </div>
              ))}
            </div>
          )}
          {allocationPreview.error && (
            <Alert type="warning" showIcon message={allocationPreview.error} />
          )}
          {allocationPreview.counts && selectedTests.length > 0 && (
            <div className="portal-print-allocation-preview">
              {selectedTests.map((test) => (
                <Tag key={test.id}>
                  {test.title}: {allocationPreview.counts?.get(test.id) ?? 0} из {test.questionCount}
                </Tag>
              ))}
            </div>
          )}
        </Card>

        <Card title="3. Перемешивание вариантов">
          <div className="portal-print-setting">
            <Text strong>Набор вопросов</Text>
            <Radio.Group
              value={questionSelection}
              onChange={(event) => {
                setQuestionSelection(event.target.value)
                setPdfFiles(null)
              }}
            >
              <Space direction="vertical">
                <Radio value="shared">Один случайно выбранный набор вопросов для всех вариантов</Radio>
                <Radio value="independent">Заново выбирать вопросы для каждого варианта</Radio>
              </Space>
            </Radio.Group>
          </div>

          <div className="portal-print-setting">
            <Text strong>Порядок вопросов</Text>
            <Radio.Group
              value={questionOrder}
              onChange={(event) => {
                setQuestionOrder(event.target.value)
                setPdfFiles(null)
              }}
            >
              <Space direction="vertical">
                <Radio value="source">Сохранять порядок исходных тестов и вопросов</Radio>
                <Radio value="shuffle">Перемешивать отдельно в каждом варианте</Radio>
              </Space>
            </Radio.Group>
          </div>

          <div className="portal-print-setting">
            <Text strong>Порядок вариантов ответа</Text>
            <Radio.Group
              value={answerOrder}
              onChange={(event) => {
                setAnswerOrder(event.target.value)
                setPdfFiles(null)
              }}
            >
              <Space direction="vertical">
                <Radio value="source">Оставить одинаковым, как в исходных тестах</Radio>
                <Radio value="shuffle">Перемешать в каждом вопросе каждого варианта</Radio>
              </Space>
            </Radio.Group>
          </div>
        </Card>

        <Card title="4. Создание файлов">
          <Space wrap>
            <Button
              type="primary"
              icon={<FilePdfOutlined />}
              loading={generating}
              disabled={
                loading ||
                selectedTests.length === 0 ||
                !questionCount ||
                questionCount > availableQuestionCount
              }
              onClick={() => void generatePdfs()}
            >
              Сформировать PDF
            </Button>
            {pdfFiles && (
              <>
                <Button
                  icon={<DownloadOutlined />}
                  onClick={() => downloadFile(pdfFiles.student, pdfFiles.studentFileName)}
                >
                  Скачать тесты
                </Button>
                <Button
                  icon={<DownloadOutlined />}
                  onClick={() => downloadFile(pdfFiles.answerKey, pdfFiles.answerKeyFileName)}
                >
                  Скачать ключ и статистику
                </Button>
              </>
            )}
          </Space>
          {pdfFiles && (
            <Alert
              className="portal-print-success"
              type="success"
              showIcon
              message="Файлы готовы. Ключи ответов сохранены отдельно от тестов."
            />
          )}
        </Card>
      </section>
    </main>
  )
}
