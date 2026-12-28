import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Divider,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd'
import { ArrowLeftOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { ApiError, apiRequest } from '../utils/api'

const { Paragraph, Text, Title } = Typography

type TenantRole = 'learner' | 'editor' | 'admin'

interface TenantMembership {
  tenantId: string
  role: TenantRole
}

interface TenantOption {
  id: string
  name: string
  testBankId: string | null
}

interface TestBankOption {
  id: string
  name: string
}

interface IdentityEntry {
  identifier: string
  systemRole: string | null
  issuedFor: string
  memberships: TenantMembership[]
  status: 'active' | 'revoked'
  createdAt: string
}

interface TenantResponse {
  status: string
  tenants: TenantOption[]
  testBanks: TestBankOption[]
}

interface IdentityResponse {
  status: string
  identities: IdentityEntry[]
}

interface IdentityFormValues {
  identifier: string
  accessKey: string
  issuedFor?: string
  memberships: TenantMembership[]
}

interface TenantFormValues {
  id: string
  name: string
  testBankId: string
}

interface Cohort {
  _id: string
  tenantId: string
  name: string
  identityIdentifiers: string[]
}

interface AssignmentTest {
  _id: string
  tenantId: string
  title: string
  subject: string
}

interface CohortFormValues {
  id: string
  name: string
  tenantId: string
  identityIdentifiers: string[]
}

interface AssignmentFormValues {
  id: string
  tenantId: string
  cohortId: string
  testId: string
}

interface Props {
  isSuperadmin: boolean
  onBack: () => void
}

function getRequestError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Не удалось связаться с сервером. Попробуйте ещё раз.'

  const messages: Record<string, string> = {
    identifier_exists: 'Такой идентификатор уже существует.',
    tenant_exists: 'Тенант с таким идентификатором уже существует.',
    tenant_not_configured: 'Для одного из выбранных тенантов не настроен банк тестов.',
    test_bank_not_found: 'Выбранный банк тестов не найден.',
    membership_not_allowed: 'У вас нет прав назначать выбранную роль для этого тенанта.',
    unavailable: 'Сервис временно недоступен. Попробуйте позже.',
  }
  return messages[error.status] ?? 'Не удалось выполнить запрос. Проверьте данные и повторите попытку.'
}

function getRoleLabel(role: TenantRole): string {
  if (role === 'admin') return 'Администратор'
  if (role === 'editor') return 'Редактор'
  return 'Обучающийся'
}

export default function AdminPage({ isSuperadmin, onBack }: Props) {
  const [tenantForm] = Form.useForm<TenantFormValues>()
  const [identityForm] = Form.useForm<IdentityFormValues>()
  const [cohortForm] = Form.useForm<CohortFormValues>()
  const [assignmentForm] = Form.useForm<AssignmentFormValues>()
  const [tenants, setTenants] = useState<TenantOption[]>([])
  const [testBanks, setTestBanks] = useState<TestBankOption[]>([])
  const [identities, setIdentities] = useState<IdentityEntry[]>([])
  const [cohorts, setCohorts] = useState<Cohort[]>([])
  const [assignmentTests, setAssignmentTests] = useState<AssignmentTest[]>([])
  const [loading, setLoading] = useState(true)
  const [savingTenant, setSavingTenant] = useState(false)
  const [savingIdentity, setSavingIdentity] = useState(false)
  const [resetIdentifier, setResetIdentifier] = useState<string | null>(null)
  const [resetAccessKey, setResetAccessKey] = useState('')
  const [resettingKey, setResettingKey] = useState(false)
  const [savingCohort, setSavingCohort] = useState(false)
  const [savingAssignment, setSavingAssignment] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const selectedMemberships = Form.useWatch('memberships', identityForm) ?? []
  const isBusy = loading || savingTenant || savingIdentity || savingCohort || savingAssignment

  const tenantNames = useMemo(
    () => new Map(tenants.map((tenant) => [tenant.id, tenant.name])),
    [tenants]
  )

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [tenantData, identityData] = await Promise.all([
        apiRequest<TenantResponse>('/api/admin/tenants'),
        apiRequest<IdentityResponse>('/api/admin/identities'),
      ])
      const [cohortData, assignmentData] = await Promise.all([
        apiRequest<{ status: string; cohorts: Cohort[] }>('/api/admin/cohorts'),
        apiRequest<{ status: string; tests: AssignmentTest[] }>('/api/admin/assignments'),
      ])
      setTenants(tenantData.tenants)
      setTestBanks(tenantData.testBanks)
      setIdentities(identityData.identities)
      setCohorts(cohortData.cohorts)
      setAssignmentTests(assignmentData.tests)
      identityForm.setFieldsValue({
        memberships: [{ tenantId: tenantData.tenants[0]?.id ?? '', role: 'learner' }],
      })
    } catch (requestError) {
      setError(getRequestError(requestError))
    } finally {
      setLoading(false)
    }
  }, [identityForm])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const createTenant = async (values: TenantFormValues) => {
    setSavingTenant(true)
    try {
      await apiRequest('/api/admin/tenants', {
        method: 'POST',
        body: JSON.stringify(values),
      })
      setNotice('Тенант создан.')
      tenantForm.resetFields()
      await loadData()
    } catch (requestError) {
      setError(getRequestError(requestError))
    } finally {
      setSavingTenant(false)
    }
  }

  const createIdentity = async (values: IdentityFormValues) => {
    setSavingIdentity(true)
    try {
      await apiRequest('/api/admin/identities', {
        method: 'POST',
        body: JSON.stringify({
          ...values,
          identifier: values.identifier.trim(),
          issuedFor: values.issuedFor?.trim() ?? '',
        }),
      })
      setNotice('Идентификатор создан. Открытый ключ не сохраняется в базе данных.')
      identityForm.resetFields()
      await loadData()
    } catch (requestError) {
      setError(getRequestError(requestError))
    } finally {
      setSavingIdentity(false)
    }
  }

  const resetIdentityKey = async () => {
    if (!resetIdentifier || resetAccessKey.length < 8) return
    setResettingKey(true)
    try {
      await apiRequest('/api/admin/identities', {
        method: 'PATCH',
        body: JSON.stringify({ identifier: resetIdentifier, accessKey: resetAccessKey }),
      })
      setNotice(`Ключ идентификатора ${resetIdentifier} изменён. Активные сессии отозваны.`)
      setResetIdentifier(null)
      setResetAccessKey('')
    } catch (requestError) {
      setError(getRequestError(requestError))
    } finally {
      setResettingKey(false)
    }
  }

  const createCohort = async (values: CohortFormValues) => {
    setSavingCohort(true)
    try {
      await apiRequest('/api/admin/cohorts', { method: 'POST', body: JSON.stringify(values) })
      setNotice('Группа создана.')
      cohortForm.resetFields()
      await loadData()
    } catch (requestError) {
      setError(getRequestError(requestError))
    } finally {
      setSavingCohort(false)
    }
  }

  const createAssignment = async (values: AssignmentFormValues) => {
    setSavingAssignment(true)
    try {
      await apiRequest('/api/admin/assignments', { method: 'POST', body: JSON.stringify(values) })
      setNotice('Назначение теста создано.')
      assignmentForm.resetFields()
      await loadData()
    } catch (requestError) {
      setError(getRequestError(requestError))
    } finally {
      setSavingAssignment(false)
    }
  }

  const availableRoles: TenantRole[] = isSuperadmin
    ? ['learner', 'editor', 'admin']
    : ['learner', 'editor']

  return (
    <main className="portal-admin-page">
      <header className="portal-admin-header">
        <Button icon={<ArrowLeftOutlined />} disabled={isBusy} onClick={onBack}>
          На главную
        </Button>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => void loadData()}
          loading={loading}
          disabled={isBusy && !loading}
        >
          Обновить
        </Button>
      </header>

      <section className="portal-admin-content">
        <div className="portal-admin-title">
          <Text type="secondary">Управление доступом</Text>
          <Title level={2}>Идентификаторы и тенанты</Title>
          <Paragraph type="secondary">
            Создавайте доступы с вручную заданным ключом и назначайте им тенанты и роли.
          </Paragraph>
        </div>

        {error && (
          <Alert
            type="error"
            showIcon
            message={error}
            action={
              <Button loading={loading} disabled={isBusy && !loading} onClick={() => void loadData()}>
                Повторить
              </Button>
            }
          />
        )}
        {notice && (
          <Alert
            type="success"
            showIcon
            closable
            message={notice}
            onClose={() => setNotice('')}
          />
        )}

        {loading ? (
          <div className="portal-admin-loading"><Spin size="large" /></div>
        ) : (
          <>
            {isSuperadmin && (
              <Card title="Создать тенант" className="portal-admin-card">
                {testBanks.length === 0 ? (
                  <Alert
                    type="info"
                    showIcon
                    message="Нет доступных банков тестов"
                    description="Сначала добавьте банк тестов в базу данных. После этого его можно будет привязать к тенанту."
                  />
                ) : (
                  <Form
                    form={tenantForm}
                    layout="vertical"
                    disabled={isBusy}
                    onFinish={createTenant}
                    className="portal-admin-form"
                  >
                    <Row gutter={[16, 0]}>
                      <div className="portal-admin-field">
                        <Form.Item
                          label="Идентификатор тенанта"
                          name="id"
                          rules={[
                            { required: true, message: 'Укажите идентификатор' },
                            { pattern: /^[a-z0-9][a-z0-9._-]{2,63}$/, message: '3–64 символа: латиница, цифры, ., _ или -' },
                          ]}
                        >
                          <Input maxLength={64} placeholder="например, school-east" />
                        </Form.Item>
                      </div>
                      <div className="portal-admin-field">
                        <Form.Item
                          label="Название"
                          name="name"
                          rules={[{ required: true, whitespace: true, message: 'Укажите название' }]}
                        >
                          <Input maxLength={120} placeholder="Название организации" />
                        </Form.Item>
                      </div>
                      <div className="portal-admin-field portal-admin-field-wide">
                        <Form.Item
                          label="Банк тестов"
                          name="testBankId"
                          rules={[{ required: true, message: 'Выберите банк тестов' }]}
                        >
                          <Select
                            showSearch
                            optionFilterProp="label"
                            options={testBanks.map((bank) => ({
                              value: bank.id,
                              label: `${bank.name} (${bank.id})`,
                            }))}
                          />
                        </Form.Item>
                      </div>
                    </Row>
                    <Button
                      type="primary"
                      htmlType="submit"
                      loading={savingTenant}
                      disabled={isBusy && !savingTenant}
                      icon={<PlusOutlined />}
                    >
                      Создать тенант
                    </Button>
                  </Form>
                )}
              </Card>
            )}

            <Card title="Группы аккаунтов" className="portal-admin-card">
              <Form form={cohortForm} layout="vertical" disabled={isBusy} onFinish={createCohort}>
                <Row gutter={[16, 0]}>
                  <div className="portal-admin-field">
                    <Form.Item label="Идентификатор группы" name="id" rules={[{ required: true }]}>
                      <Input />
                    </Form.Item>
                  </div>
                  <div className="portal-admin-field">
                    <Form.Item label="Название" name="name" rules={[{ required: true }]}>
                      <Input />
                    </Form.Item>
                  </div>
                  <div className="portal-admin-field portal-admin-field-wide">
                    <Form.Item label="Тенант" name="tenantId" rules={[{ required: true }]}>
                      <Select options={tenants.map((tenant) => ({ value: tenant.id, label: tenant.name }))} />
                    </Form.Item>
                  </div>
                  <div className="portal-admin-field portal-admin-field-wide">
                    <Form.Item label="Аккаунты" name="identityIdentifiers" rules={[{ required: true }]}>
                      <Select
                        mode="multiple"
                        showSearch
                        optionFilterProp="label"
                        options={identities.map((identity) => ({
                          value: identity.identifier,
                          label: identity.issuedFor ? `${identity.identifier} · ${identity.issuedFor}` : identity.identifier,
                        }))}
                      />
                    </Form.Item>
                  </div>
                </Row>
                <Button type="primary" htmlType="submit" icon={<PlusOutlined />} loading={savingCohort}>
                  Создать группу
                </Button>
              </Form>
              {cohorts.length > 0 && (
                <Space wrap style={{ marginTop: 16 }}>
                  {cohorts.map((cohort) => (
                    <Tag key={cohort._id}>{cohort.name}: {cohort.identityIdentifiers.length}</Tag>
                  ))}
                </Space>
              )}
            </Card>

            <Card title="Назначить тест группе" className="portal-admin-card">
              <Form form={assignmentForm} layout="vertical" disabled={isBusy} onFinish={createAssignment}>
                <Row gutter={[16, 0]}>
                  <div className="portal-admin-field">
                    <Form.Item label="Идентификатор назначения" name="id" rules={[{ required: true }]}>
                      <Input />
                    </Form.Item>
                  </div>
                  <div className="portal-admin-field">
                    <Form.Item label="Тенант" name="tenantId" rules={[{ required: true }]}>
                      <Select options={tenants.map((tenant) => ({ value: tenant.id, label: tenant.name }))} />
                    </Form.Item>
                  </div>
                  <div className="portal-admin-field portal-admin-field-wide">
                    <Form.Item label="Группа" name="cohortId" rules={[{ required: true }]}>
                      <Select options={cohorts.map((cohort) => ({ value: cohort._id, label: cohort.name }))} />
                    </Form.Item>
                  </div>
                  <div className="portal-admin-field portal-admin-field-wide">
                    <Form.Item label="Тест" name="testId" rules={[{ required: true }]}>
                      <Select
                        showSearch
                        optionFilterProp="label"
                        options={assignmentTests.map((test) => ({
                          value: test._id,
                          label: `${test.subject} · ${test.title}`,
                        }))}
                      />
                    </Form.Item>
                  </div>
                </Row>
                <Button type="primary" htmlType="submit" icon={<PlusOutlined />} loading={savingAssignment}>
                  Назначить тест
                </Button>
              </Form>
            </Card>

            <Card title="Создать идентификатор" className="portal-admin-card">
              {tenants.length === 0 ? (
                <Alert
                  type="warning"
                  showIcon
                  message="Сначала создайте или настройте тенант"
                  description="Для каждого идентификатора необходимо назначить как минимум один тенант с привязанным банком тестов."
                />
              ) : (
                <Form
                  form={identityForm}
                  layout="vertical"
                  disabled={isBusy}
                  initialValues={{ memberships: [{ tenantId: tenants[0]?.id, role: 'learner' }] }}
                  onFinish={createIdentity}
                  className="portal-admin-form"
                >
                  <Row gutter={[16, 0]}>
                    <div className="portal-admin-field">
                      <Form.Item
                        label="Идентификатор"
                        name="identifier"
                        rules={[
                          { required: true, message: 'Укажите идентификатор' },
                          { pattern: /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$/, message: '3–64 символа: латиница, цифры, ., _ или -' },
                        ]}
                      >
                        <Input autoCapitalize="none" maxLength={64} placeholder="например, ivanov-i-i" />
                      </Form.Item>
                    </div>
                    <div className="portal-admin-field">
                      <Form.Item
                        label="Для кого выдан (необязательно)"
                        name="issuedFor"
                        rules={[{ max: 120, message: 'Не более 120 символов' }]}
                      >
                        <Input maxLength={120} placeholder="Фамилия Имя или группа" />
                      </Form.Item>
                    </div>
                  </Row>

                  <Form.Item
                    label="Личный ключ доступа"
                    name="accessKey"
                    extra="Минимум 8 символов. Ключ хранится только как криптографический хеш и не может быть восстановлен."
                    rules={[
                      { required: true, message: 'Введите личный ключ доступа' },
                      { min: 8, message: 'Ключ должен содержать не менее 8 символов' },
                      { max: 256, message: 'Ключ должен содержать не более 256 символов' },
                    ]}
                  >
                    <Input.Password
                      autoComplete="new-password"
                      maxLength={256}
                      placeholder="Задайте ключ вручную"
                    />
                  </Form.Item>

                  <Divider orientation="left" plain>Доступ к тенантам</Divider>
                  <Form.List name="memberships">
                    {(fields, { add, remove }) => (
                      <Space direction="vertical" className="portal-admin-memberships" size={8}>
                        {fields.map((field) => {
                          const currentTenantId = selectedMemberships[field.name]?.tenantId
                          return (
                            <div className="portal-admin-membership-row" key={field.key}>
                              <Form.Item
                                name={[field.name, 'tenantId']}
                                rules={[{ required: true, message: 'Выберите тенант' }]}
                              >
                                <Select
                                  aria-label="Тенант"
                                  placeholder="Выберите тенант"
                                  options={tenants.map((tenant) => ({
                                    value: tenant.id,
                                    label: `${tenant.name} (${tenant.id})`,
                                    disabled:
                                      tenant.id !== currentTenantId &&
                                      selectedMemberships.some(
                                        (membership, index) =>
                                          index !== field.name && membership?.tenantId === tenant.id
                                      ),
                                  }))}
                                />
                              </Form.Item>
                              <Form.Item
                                name={[field.name, 'role']}
                                rules={[{ required: true, message: 'Выберите роль' }]}
                              >
                                <Select
                                  aria-label="Роль"
                                  options={availableRoles.map((role) => ({
                                    value: role,
                                    label: getRoleLabel(role),
                                  }))}
                                />
                              </Form.Item>
                              <Button
                                aria-label="Удалить тенант"
                                disabled={fields.length === 1}
                                onClick={() => remove(field.name)}
                              >
                                Удалить
                              </Button>
                            </div>
                          )
                        })}
                        {fields.length < tenants.length && (
                          <Button
                            type="dashed"
                            icon={<PlusOutlined />}
                            onClick={() =>
                              add({ tenantId: '', role: 'learner' satisfies TenantRole })
                            }
                          >
                            Добавить тенант
                          </Button>
                        )}
                      </Space>
                    )}
                  </Form.List>

                  <Button
                    type="primary"
                    htmlType="submit"
                    loading={savingIdentity}
                    disabled={isBusy && !savingIdentity}
                    icon={<PlusOutlined />}
                  >
                    Создать идентификатор
                  </Button>
                </Form>
              )}
            </Card>

            <Card title={`Выданные идентификаторы (${identities.length})`} className="portal-admin-card">
              {identities.length === 0 ? (
                <Text type="secondary">Пока нет созданных идентификаторов.</Text>
              ) : (
                <div className="portal-admin-identity-list">
                  {identities.map((identity) => (
                    <article className="portal-admin-identity" key={identity.identifier}>
                      <div className="portal-admin-identity-heading">
                        <div>
                          <Text strong>{identity.identifier}</Text>
                          {identity.issuedFor && <Text type="secondary"> · {identity.issuedFor}</Text>}
                        </div>
                        <Tag color={identity.status === 'active' ? 'green' : 'red'}>
                          {identity.status === 'active' ? 'Активен' : 'Отозван'}
                        </Tag>
                      </div>
                      <div className="portal-admin-identity-roles">
                        {identity.memberships.map((membership) => (
                          <Tag key={`${identity.identifier}-${membership.tenantId}-${membership.role}`}>
                            {tenantNames.get(membership.tenantId) ?? membership.tenantId}: {getRoleLabel(membership.role)}
                          </Tag>
                        ))}
                        {identity.systemRole === 'superadmin' && <Tag color="purple">Суперадминистратор портала</Tag>}
                      </div>
                      <Button
                        size="small"
                        onClick={() => {
                          setResetIdentifier(identity.identifier)
                          setResetAccessKey('')
                        }}
                      >
                        Сменить ключ
                      </Button>
                      <Text type="secondary" className="portal-admin-created">
                        Создан: {new Date(identity.createdAt).toLocaleString()}
                      </Text>
                    </article>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </section>
      <Modal
        title={`Сменить ключ: ${resetIdentifier ?? ''}`}
        open={resetIdentifier !== null}
        onCancel={() => !resettingKey && setResetIdentifier(null)}
        onOk={() => void resetIdentityKey()}
        okText="Сменить ключ"
        confirmLoading={resettingKey}
        okButtonProps={{ disabled: resetAccessKey.length < 8 }}
      >
        <Input.Password
          aria-label="Новый ключ"
          value={resetAccessKey}
          maxLength={256}
          placeholder="Минимум 8 символов"
          onChange={(event) => setResetAccessKey(event.target.value)}
        />
      </Modal>
    </main>
  )
}
