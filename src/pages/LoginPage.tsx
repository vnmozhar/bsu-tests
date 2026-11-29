import { useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Space,
  Typography,
} from 'antd'
import { BookOutlined, KeyOutlined, UserOutlined } from '@ant-design/icons'
import { ApiError } from '../utils/api'

const { Paragraph, Text, Title } = Typography

interface LoginValues {
  identifier: string
  accessKey: string
}

interface Props {
  onLogin: (identifier: string, accessKey: string) => Promise<void>
  initialError?: string
}

function getErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Не удалось выполнить вход. Попробуйте ещё раз.'
  if (error.statusCode === 401) return 'Неверный идентификатор или ключ доступа.'
  if (error.statusCode === 429) return 'Слишком много попыток. Подождите и попробуйте снова.'
  return 'Сервис временно недоступен. Попробуйте позже.'
}

export default function LoginPage({ onLogin, initialError }: Props) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(initialError ?? '')

  const handleSubmit = async ({ identifier, accessKey }: LoginValues) => {
    setLoading(true)
    setError('')
    try {
      await onLogin(identifier.trim(), accessKey)
    } catch (loginError) {
      setError(getErrorMessage(loginError))
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="portal-login">
      <Card className="portal-login-card">
        <Space direction="vertical" size={20} style={{ width: '100%' }}>
          <div className="portal-login-heading">
            <BookOutlined className="portal-login-icon" aria-hidden="true" />
            <Title level={2}>Портал тестирования</Title>
            <Text type="secondary">Войдите, чтобы открыть доступный вам банк тестов</Text>
          </div>

          {error && <Alert type="error" showIcon message={error} />}

          <Form<LoginValues>
            layout="vertical"
            requiredMark={false}
            onFinish={handleSubmit}
            autoComplete="on"
          >
            <Form.Item
              label="Ваш идентификатор"
              name="identifier"
              rules={[{ required: true, message: 'Введите идентификатор доступа' }]}
            >
              <Input
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                prefix={<UserOutlined />}
                size="large"
                maxLength={64}
                placeholder="Например, portal-user"
              />
            </Form.Item>

            <Form.Item
              label="Личный ключ доступа"
              name="accessKey"
              rules={[{ required: true, message: 'Введите личный ключ доступа' }]}
            >
              <Input.Password
                autoComplete="current-password"
                prefix={<KeyOutlined />}
                size="large"
                maxLength={256}
                placeholder="Введите ваш личный ключ"
              />
            </Form.Item>

            <Button
              type="primary"
              htmlType="submit"
              size="large"
              block
              loading={loading}
            >
              Войти
            </Button>
          </Form>

          <Paragraph className="portal-login-help">
            <Text strong>Нет доступа?</Text>
            <br />
            Если у вас нет идентификатора и личного ключа доступа, обратитесь к создателю
            портала.
          </Paragraph>
        </Space>
      </Card>
    </main>
  )
}
