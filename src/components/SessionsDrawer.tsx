import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Drawer,
  Empty,
  Grid,
  List,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  DownloadOutlined,
  TrophyOutlined,
} from '@ant-design/icons'
import type { QuestionSource } from '../types'
import { apiRequest } from '../utils/api'
import { formatDuration, formatDateTime } from '../utils/sessions'

const { Text } = Typography
const { useBreakpoint } = Grid

interface AttemptHistory {
  id: string
  sourceKey: string
  startedAt: string
  durationSeconds?: number
  feedbackMode: 'live' | 'end'
  questionCount: number
  result: { correct: number; total: number; percent: number } | null
  status: 'submitted' | 'abandoned'
}

interface HistoryResponse {
  status: string
  attempts: AttemptHistory[]
}

interface Props {
  open: boolean
  sources: QuestionSource[]
  onClose: () => void
}

export default function SessionsDrawer({ open, sources, onClose }: Props) {
  const screens = useBreakpoint()
  const [attempts, setAttempts] = useState<AttemptHistory[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const sourceLabels = useMemo(
    () => new Map(sources.map((source) => [source.key, source.label])),
    [sources]
  )

  useEffect(() => {
    if (!open) return
    let active = true
    setLoading(true)
    setError('')
    apiRequest<HistoryResponse>('/api/attempts/history')
      .then((response) => {
        if (active) setAttempts(response.attempts)
      })
      .catch(() => {
        if (active) setError('Не удалось загрузить историю попыток.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [open])

  const downloadHistory = () => {
    const text = attempts
      .map((attempt) => {
        const date = new Date(attempt.startedAt).toISOString().replace('T', ' ').slice(0, 19)
        const result = attempt.result
          ? `${attempt.result.correct}/${attempt.result.total} (${attempt.result.percent}%)`
          : 'прервано'
        return `${date} | ${sourceLabels.get(attempt.sourceKey) ?? attempt.sourceKey} | ${attempt.questionCount} вопросов | ${result} | ${formatDuration(attempt.durationSeconds)}`
      })
      .reverse()
      .join('\n')
    const url = URL.createObjectURL(new Blob([`${text}\n`], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'attempts.log'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Drawer
      title={
        <Space>
          <ClockCircleOutlined style={{ color: '#1677ff' }} />
          <span>История попыток</span>
          {attempts.length > 0 && <Tag color="blue">{attempts.length}</Tag>}
        </Space>
      }
      open={open}
      onClose={() => {
        if (!loading) onClose()
      }}
      closable={!loading}
      keyboard={!loading}
      maskClosable={!loading}
      width={screens.sm ? 440 : '100vw'}
      extra={
        attempts.length > 0 ? (
          <Tooltip title="Скачать attempts.log">
            <Button
              icon={<DownloadOutlined />}
              size="small"
              disabled={loading}
              onClick={downloadHistory}
            >
              Скачать
            </Button>
          </Tooltip>
        ) : null
      }
    >
      {error && <Alert type="error" showIcon message={error} />}
      {loading ? (
        <div className="portal-loading"><Spin /></div>
      ) : attempts.length === 0 ? (
        <Empty description="Пока нет завершённых попыток" style={{ marginTop: 72 }} />
      ) : (
        <List
          dataSource={attempts}
          renderItem={(attempt) => (
            <List.Item key={attempt.id}>
              <Space direction="vertical" size={8} style={{ width: '100%' }}>
                <Space wrap style={{ justifyContent: 'space-between', width: '100%' }}>
                  <Space>
                    <TrophyOutlined style={{ color: '#722ed1' }} />
                    <Text strong>Тест</Text>
                    {attempt.status === 'abandoned' && <Tag color="warning">Прервано</Tag>}
                  </Space>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {formatDateTime(new Date(attempt.startedAt).getTime())}
                  </Text>
                </Space>
                <Text>{sourceLabels.get(attempt.sourceKey) ?? attempt.sourceKey}</Text>
                <Space wrap>
                  <Text type="secondary">{attempt.questionCount} вопросов</Text>
                  {attempt.result ? (
                    <Space size={4}>
                      {attempt.result.percent >= 60
                        ? <CheckCircleOutlined style={{ color: '#52c41a' }} />
                        : <CloseCircleOutlined style={{ color: '#ff4d4f' }} />}
                      <Text strong>{attempt.result.correct}/{attempt.result.total}</Text>
                      <Text type="secondary">({attempt.result.percent}%)</Text>
                    </Space>
                  ) : null}
                  <Text type="secondary">
                    {formatDuration(attempt.durationSeconds)}
                  </Text>
                </Space>
              </Space>
            </List.Item>
          )}
        />
      )}
    </Drawer>
  )
}
