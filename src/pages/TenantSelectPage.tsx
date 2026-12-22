import { useState } from 'react'
import { Alert, Button, Card, Select, Space, Typography } from 'antd'
import {
  ApartmentOutlined,
  BookOutlined,
  EditOutlined,
  QuestionCircleOutlined,
  SettingOutlined,
} from '@ant-design/icons'

const { Paragraph, Text, Title } = Typography

interface TenantOption {
  id: string
  name: string
}

interface Props {
  identifier: string
  tenants: TenantOption[]
  canManage: boolean
  canEdit: boolean
  loading: boolean
  loggingOut: boolean
  onSelectTenant: (tenantId: string) => void
  onOpenAdmin: () => void
  onOpenEditor: () => void
  onOpenHelp: () => void
  onLogout: () => void
}

export default function TenantSelectPage({
  identifier,
  tenants,
  canManage,
  canEdit,
  loading,
  loggingOut,
  onSelectTenant,
  onOpenAdmin,
  onOpenEditor,
  onOpenHelp,
  onLogout,
}: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id)
  const isBusy = loading || loggingOut

  return (
    <main className="portal-tenant-picker">
      <Card className="portal-tenant-picker-card">
        <Space direction="vertical" size={20} style={{ width: '100%' }}>
          <div className="portal-tenant-picker-heading">
            <BookOutlined className="portal-login-icon" aria-hidden="true" />
            <Title level={2}>Портал тестирования</Title>
            <Text type="secondary">Выполнен вход: {identifier}</Text>
          </div>

          {tenants.length > 0 ? (
            <>
              <Paragraph>Выберите организацию, чтобы открыть соответствующий банк тестов.</Paragraph>
              <Select
                size="large"
                aria-label="Выберите тенант"
                value={selectedTenantId}
                disabled={isBusy}
                onChange={setSelectedTenantId}
                options={tenants.map((tenant) => ({
                  value: tenant.id,
                  label: `${tenant.name} (${tenant.id})`,
                }))}
              />
              <Button
                type="primary"
                size="large"
                icon={<ApartmentOutlined />}
                loading={loading}
                disabled={!selectedTenantId || isBusy}
                onClick={() => selectedTenantId && onSelectTenant(selectedTenantId)}
              >
                Продолжить
              </Button>
            </>
          ) : (
            <Alert
              type="warning"
              showIcon
              message="К аккаунту пока не привязаны тенанты"
              description="Обратитесь к администратору портала, чтобы настроить доступ."
            />
          )}

          <div className="portal-tenant-picker-actions">
            {canManage && (
              <Button icon={<SettingOutlined />} disabled={isBusy} onClick={onOpenAdmin}>
                Управление доступом
              </Button>
            )}
            {canEdit && (
              <Button icon={<EditOutlined />} disabled={isBusy} onClick={onOpenEditor}>
                Редактор тестов
              </Button>
            )}
            <Button icon={<QuestionCircleOutlined />} disabled={isBusy} onClick={onOpenHelp}>
              Справка
            </Button>
            <Button loading={loggingOut} disabled={loading} onClick={onLogout}>Выйти</Button>
          </div>
        </Space>
      </Card>
    </main>
  )
}
