import { useState } from 'react'
import { Badge, Card, Typography, Space, Row, Col, Button, Tooltip, Select, Popover, Modal, Form, Input, message } from 'antd'
import {
  ReadOutlined,
  TrophyOutlined,
  BookOutlined,
  RightOutlined,
  HistoryOutlined,
  LogoutOutlined,
  SettingOutlined,
  EditOutlined,
  QuestionCircleOutlined,
  MessageOutlined,
  CalendarOutlined,
  FireOutlined,
  CrownOutlined,
  KeyOutlined,
} from '@ant-design/icons'
import SessionsDrawer from '../components/SessionsDrawer'
import type { QuestionSource } from '../types'
import type { GamificationBadge, GamificationProfile } from '../gamification'
import { apiRequest } from '../utils/api'

const { Title, Text, Paragraph } = Typography

function GamificationBadgeIcon({ icon }: { icon: string }) {
  if (icon === 'learn') return <ReadOutlined />
  if (icon === 'quiz') return <TrophyOutlined />
  if (icon === 'streak') return <FireOutlined />
  if (icon === 'week') return <CalendarOutlined />
  if (icon === 'level') return <CrownOutlined />
  return <TrophyOutlined />
}

interface Props {
  questionCount: number
  identifier: string
  tenants: { id: string; name: string }[]
  activeTenantId: string
  canManage: boolean
  canEdit: boolean
  loggingOut: boolean
  tenantSwitching: boolean
  sources: QuestionSource[]
  gamification: GamificationProfile | null
  gamificationBadges: GamificationBadge[]
  onSelectLearn: () => void
  onSelectQuiz: () => void
  onSelectTenant: (tenantId: string) => void
  onSelectAdmin: () => void
  onSelectEditor: () => void
  onSelectHelp: () => void
  onSelectFeedback: () => void
  onLogout: () => void
  feedbackCount: number
}

export default function HomePage({
  questionCount,
  identifier,
  tenants,
  activeTenantId,
  canManage,
  canEdit,
  loggingOut,
  tenantSwitching,
  sources,
  gamification,
  gamificationBadges,
  onSelectLearn,
  onSelectQuiz,
  onSelectTenant,
  onSelectAdmin,
  onSelectEditor,
  onSelectHelp,
  onSelectFeedback,
  onLogout,
  feedbackCount,
}: Props) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [changeKeyOpen, setChangeKeyOpen] = useState(false)
  const [changingKey, setChangingKey] = useState(false)
  const isBusy = loggingOut || tenantSwitching
  const canStartMode = questionCount > 0 && !isBusy

  const changeOwnKey = async (values: { currentAccessKey: string; newAccessKey: string }) => {
    setChangingKey(true)
    try {
      await apiRequest('/api/auth/change-key', {
        method: 'POST',
        body: JSON.stringify(values),
      })
      setChangeKeyOpen(false)
      message.success('Ключ изменён. Войдите снова.')
      onLogout()
    } catch {
      message.error('Не удалось изменить ключ. Проверьте текущий ключ.')
    } finally {
      setChangingKey(false)
    }
  }

  return (
    <div
      className="portal-home"
      style={{
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #1a237e 0%, #1565c0 50%, #0277bd 100%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        position: 'relative',
      }}
    >
      <div className="portal-home-actions">
        {tenants.length > 1 && (
          <Select
            aria-label="Активный тенант"
            className="portal-home-tenant-select"
            value={activeTenantId}
            loading={tenantSwitching}
            disabled={isBusy}
            onChange={onSelectTenant}
            options={tenants.map((tenant) => ({
              value: tenant.id,
              label: tenant.name,
            }))}
          />
        )}
        <Text className="portal-home-identity">{identifier}</Text>
        {canManage && (
          <Tooltip title="Управление доступом" placement="left">
            <Button
              shape="circle"
              aria-label="Управление доступом"
              icon={<SettingOutlined />}
              disabled={isBusy}
              onClick={onSelectAdmin}
              className="portal-home-action"
            />
          </Tooltip>
        )}
        {canEdit && (
          <Tooltip title="Редактор тестов" placement="left">
            <Button
              shape="circle"
              aria-label="Редактор тестов"
              icon={<EditOutlined />}
              disabled={isBusy}
              onClick={onSelectEditor}
              className="portal-home-action"
            />
          </Tooltip>
        )}
        <Tooltip title="Справка" placement="left">
          <Button
            shape="circle"
            aria-label="Справка"
            icon={<QuestionCircleOutlined />}
            disabled={isBusy}
            onClick={onSelectHelp}
            className="portal-home-action"
          />
        </Tooltip>
        <Tooltip title="Сменить личный ключ" placement="left">
          <Button
            shape="circle"
            aria-label="Сменить личный ключ"
            icon={<KeyOutlined />}
            disabled={isBusy}
            onClick={() => setChangeKeyOpen(true)}
            className="portal-home-action"
          />
        </Tooltip>
        <Tooltip title="Комментарии к вопросам" placement="left">
          <Badge count={feedbackCount} size="small" overflowCount={99}>
            <Button
              shape="circle"
              aria-label="Комментарии к вопросам"
              icon={<MessageOutlined />}
              disabled={isBusy}
              onClick={onSelectFeedback}
              className="portal-home-action"
            />
          </Badge>
        </Tooltip>
        <Tooltip title="История попыток" placement="left">
          <Button
            shape="circle"
            aria-label="История попыток"
            icon={<HistoryOutlined />}
            disabled={isBusy}
            onClick={() => setDrawerOpen(true)}
            className="portal-home-action"
          />
        </Tooltip>
        <Tooltip title="Выйти" placement="left">
          <Button
            shape="circle"
            aria-label="Выйти"
            icon={<LogoutOutlined />}
            loading={loggingOut}
            disabled={tenantSwitching}
            aria-busy={loggingOut}
            onClick={onLogout}
            className="portal-home-action"
          />
        </Tooltip>
      </div>

      {/* App title */}
      <Space direction="vertical" align="center" size={4} style={{ marginBottom: 48 }}>
        <BookOutlined style={{ fontSize: 52, color: '#fff' }} />
        <Title level={1} style={{ color: '#fff', margin: 0, fontWeight: 800, letterSpacing: -0.5 }}>
          Портал тестирования
        </Title>
        <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 15 }}>
          Учебное тестирование · {questionCount} вопросов
        </Text>
      </Space>

      {gamification && (
        <Card
          className="portal-gamification-summary"
          size="small"
          style={{ width: '100%', maxWidth: 760, marginBottom: 18, borderRadius: 12 }}
        >
          <div className="portal-gamification-summary-grid">
            <div>
              <Text type="secondary">Уровень</Text>
              <Title level={4} style={{ margin: 0 }}>{gamification.level}</Title>
            </div>
            <div>
              <Text type="secondary">XP</Text>
              <Title level={4} style={{ margin: 0 }}>{gamification.xp}</Title>
            </div>
            <div>
              <Text type="secondary">Дневная цель</Text>
              <Title level={4} style={{ margin: 0 }}>
                {gamification.dailyActions}/{gamification.dailyGoal}
              </Title>
            </div>
            <div>
              <Text type="secondary">Серия</Text>
              <Title level={4} style={{ margin: 0 }}>{gamification.streak} дн.</Title>
            </div>
          </div>
          {gamificationBadges.length > 0 && (
            <div className="portal-gamification-badges" aria-label="Бейджи">
              {gamificationBadges.map((badge) => (
                <Popover
                  key={badge.id}
                  trigger={['hover', 'focus', 'click']}
                  placement="top"
                  title={badge.title}
                  content={
                    <div className="portal-gamification-badge-popover">
                      <Text>{badge.description}</Text>
                      <Text type={badge.earned ? undefined : 'secondary'}>
                        {badge.earned ? 'Получен' : 'Пока не получен'}
                      </Text>
                    </div>
                  }
                >
                  <div
                    className={`portal-gamification-badge ${badge.earned ? 'earned' : 'locked'}`}
                    tabIndex={0}
                    role="group"
                    aria-label={`${badge.title}: ${badge.description}. ${badge.earned ? 'Получен' : 'Не получен'}`}
                  >
                    <div className="portal-gamification-badge-medal" aria-hidden="true">
                      <GamificationBadgeIcon icon={badge.icon} />
                    </div>
                    <div className="portal-gamification-badge-ribbon" aria-hidden="true" />
                    <Text strong className="portal-gamification-badge-title">{badge.title}</Text>
                    <Text type="secondary" className="portal-gamification-badge-description">
                      {badge.description}
                    </Text>
                  </div>
                </Popover>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Mode cards */}
      <Row gutter={[24, 24]} justify="center" style={{ width: '100%', maxWidth: 760 }}>
        {/* Learn mode */}
        <Col xs={24} sm={12}>
          <Card
            hoverable
            onClick={canStartMode ? onSelectLearn : undefined}
            aria-disabled={!canStartMode}
            style={{
              borderRadius: 14,
              border: '2px solid transparent',
              cursor: canStartMode ? 'pointer' : 'not-allowed',
              opacity: canStartMode ? 1 : 0.6,
              transition: 'all 0.25s',
              overflow: 'hidden',
            }}
            styles={{ body: { padding: 'clamp(22px, 5vw, 36px)' } }}
            onMouseEnter={(e) => {
              ;(e.currentTarget as HTMLDivElement).style.borderColor = '#1677ff'
              ;(e.currentTarget as HTMLDivElement).style.boxShadow = '0 8px 32px rgba(22,119,255,0.25)'
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLDivElement).style.borderColor = 'transparent'
              ;(e.currentTarget as HTMLDivElement).style.boxShadow = ''
            }}
          >
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 14,
                  background: '#e6f4ff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ReadOutlined style={{ fontSize: 28, color: '#1677ff' }} />
              </div>
              <div>
                <Title level={3} style={{ margin: 0, marginBottom: 8 }}>
                  Режим обучения
                </Title>
                <Paragraph type="secondary" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
                  Просматривайте вопросы и открывайте ответы по одному. Подходит для изучения.
                </Paragraph>
              </div>
              <Text style={{ color: '#1677ff', fontWeight: 600, fontSize: 14 }}>
                Посмотреть все вопросы <RightOutlined />
              </Text>
            </Space>
          </Card>
        </Col>

        {/* Quiz mode */}
        <Col xs={24} sm={12}>
          <Card
            hoverable
            onClick={canStartMode ? onSelectQuiz : undefined}
            aria-disabled={!canStartMode}
            style={{
              borderRadius: 14,
              border: '2px solid transparent',
              cursor: canStartMode ? 'pointer' : 'not-allowed',
              opacity: canStartMode ? 1 : 0.6,
              transition: 'all 0.25s',
              overflow: 'hidden',
            }}
            styles={{ body: { padding: 'clamp(22px, 5vw, 36px)' } }}
            onMouseEnter={(e) => {
              ;(e.currentTarget as HTMLDivElement).style.borderColor = '#722ed1'
              ;(e.currentTarget as HTMLDivElement).style.boxShadow = '0 8px 32px rgba(114,46,209,0.25)'
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLDivElement).style.borderColor = 'transparent'
              ;(e.currentTarget as HTMLDivElement).style.boxShadow = ''
            }}
          >
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 14,
                  background: '#f9f0ff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <TrophyOutlined style={{ fontSize: 28, color: '#722ed1' }} />
              </div>
              <div>
                <Title level={3} style={{ margin: 0, marginBottom: 8 }}>
                  Режим тестирования
                </Title>
                <Paragraph type="secondary" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
                  Пройдите случайный тест; результат рассчитывается на сервере после отправки ответов.
                </Paragraph>
              </div>
              <Text style={{ color: '#722ed1', fontWeight: 600, fontSize: 14 }}>
                Начать тест <RightOutlined />
              </Text>
            </Space>
          </Card>
        </Col>
      </Row>

      {questionCount === 0 && (
        <Text className="portal-home-empty">
          Для этого банка пока не загружены тесты.
        </Text>
      )}
      <SessionsDrawer
        open={drawerOpen}
        sources={sources}
        onClose={() => setDrawerOpen(false)}
      />
      <Modal
        title="Сменить личный ключ"
        open={changeKeyOpen}
        onCancel={() => !changingKey && setChangeKeyOpen(false)}
        footer={null}
        destroyOnHidden
      >
        <Form layout="vertical" onFinish={changeOwnKey} disabled={changingKey}>
          <Form.Item name="currentAccessKey" label="Текущий ключ" rules={[{ required: true }]}>
            <Input.Password autoComplete="current-password" maxLength={256} />
          </Form.Item>
          <Form.Item
            name="newAccessKey"
            label="Новый ключ"
            rules={[
              { required: true },
              { min: 8, message: 'Минимум 8 символов' },
              { max: 256, message: 'Не более 256 символов' },
            ]}
          >
            <Input.Password autoComplete="new-password" maxLength={256} />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit" loading={changingKey}>
              Сменить ключ
            </Button>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
