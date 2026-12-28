import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Divider,
  Drawer,
  Empty,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd'
import { ArrowLeftOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { ApiError, apiRequest } from '../utils/api'
import type { TableColumnsType } from 'antd'

const { Text, Title } = Typography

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

type AdminTabKey = 'users' | 'groups' | 'tenants'
type AdminDrawerKey = 'identity' | 'cohort' | 'assignment' | 'tenant'
type IdentityRoleFilter = TenantRole | 'superadmin' | 'all'
type IdentityStatusFilter = IdentityEntry['status'] | 'all'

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

function getUserCountLabel(count: number): string {
  const category = new Intl.PluralRules('ru').select(count)
  const label = category === 'one'
    ? 'пользователь'
    : category === 'few'
      ? 'пользователя'
      : 'пользователей'
  return `${count} ${label}`
}

export default function AdminPage({ isSuperadmin, onBack }: Props) {
  const [tenantForm] = Form.useForm<TenantFormValues>()
  const [identityForm] = Form.useForm<IdentityFormValues>()
  const [cohortForm] = Form.useForm<CohortFormValues>()
  const [assignmentForm] = Form.useForm<AssignmentFormValues>()
  const [activeTab, setActiveTab] = useState<AdminTabKey>('users')
  const [activeDrawer, setActiveDrawer] = useState<AdminDrawerKey | null>(null)
  const [assignmentCohort, setAssignmentCohort] = useState<Cohort | null>(null)
  const [tenants, setTenants] = useState<TenantOption[]>([])
  const [testBanks, setTestBanks] = useState<TestBankOption[]>([])
  const [identities, setIdentities] = useState<IdentityEntry[]>([])
  const [cohorts, setCohorts] = useState<Cohort[]>([])
  const [assignmentTests, setAssignmentTests] = useState<AssignmentTest[]>([])
  const [identitySearch, setIdentitySearch] = useState('')
  const [tenantFilter, setTenantFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState<IdentityRoleFilter>('all')
  const [statusFilter, setStatusFilter] = useState<IdentityStatusFilter>('all')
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

  const filteredIdentities = useMemo(() => {
    const query = identitySearch.trim().toLocaleLowerCase()
    return identities.filter((identity) => {
      const matchesSearch =
        query.length === 0 ||
        [identity.identifier, identity.issuedFor, ...identity.memberships.map(
          (membership) => tenantNames.get(membership.tenantId) ?? membership.tenantId
        )]
          .join(' ')
          .toLocaleLowerCase()
          .includes(query)
      const matchesTenant =
        tenantFilter === 'all' ||
        identity.memberships.some((membership) => membership.tenantId === tenantFilter)
      const matchesRole =
        roleFilter === 'all' ||
        (roleFilter === 'superadmin'
          ? identity.systemRole === 'superadmin'
          : identity.memberships.some((membership) => membership.role === roleFilter))
      const matchesStatus = statusFilter === 'all' || identity.status === statusFilter
      return matchesSearch && matchesTenant && matchesRole && matchesStatus
    })
  }, [identities, identitySearch, roleFilter, statusFilter, tenantFilter, tenantNames])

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
      setActiveDrawer(null)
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
      setActiveDrawer(null)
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
      setActiveDrawer(null)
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
      setAssignmentCohort(null)
      setActiveDrawer(null)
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

  const openIdentityDrawer = () => {
    identityForm.resetFields()
    identityForm.setFieldsValue({
      memberships: [{ tenantId: tenants[0]?.id ?? '', role: 'learner' }],
    })
    setActiveDrawer('identity')
  }

  const openCohortDrawer = () => {
    cohortForm.resetFields()
    cohortForm.setFieldsValue({ tenantId: tenants[0]?.id, identityIdentifiers: [] })
    setActiveDrawer('cohort')
  }

  const openAssignmentDrawer = (cohort: Cohort) => {
    assignmentForm.resetFields()
    assignmentForm.setFieldsValue({ tenantId: cohort.tenantId, cohortId: cohort._id })
    setAssignmentCohort(cohort)
    setActiveDrawer('assignment')
  }

  const closeDrawer = () => {
    if (!savingTenant && !savingIdentity && !savingCohort && !savingAssignment) {
      setActiveDrawer(null)
      setAssignmentCohort(null)
    }
  }

  const identityRoleTags = (identity: IdentityEntry) => (
    <Space wrap size={[0, 4]} className="portal-admin-identity-roles">
      {identity.memberships.map((membership) => (
        <Tag key={`${identity.identifier}-${membership.tenantId}-${membership.role}`}>
          {tenantNames.get(membership.tenantId) ?? membership.tenantId}: {getRoleLabel(membership.role)}
        </Tag>
      ))}
      {identity.systemRole === 'superadmin' && (
        <Tag color="purple">Суперадминистратор портала</Tag>
      )}
    </Space>
  )

  const setResetKeyTarget = (identifier: string) => {
    setResetIdentifier(identifier)
    setResetAccessKey('')
  }

  const identityColumns: TableColumnsType<IdentityEntry> = [
    {
      title: 'Пользователь',
      key: 'identity',
      render: (_, identity) => (
        <div className="portal-admin-table-identity">
          <Text strong>{identity.identifier}</Text>
          {identity.issuedFor && <Text type="secondary">{identity.issuedFor}</Text>}
        </div>
      ),
    },
    {
      title: 'Организации и роли',
      key: 'memberships',
      render: (_, identity) => identityRoleTags(identity),
    },
    {
      title: 'Статус',
      dataIndex: 'status',
      key: 'status',
      render: (status: IdentityEntry['status']) => (
        <Tag color={status === 'active' ? 'green' : 'red'}>
          {status === 'active' ? 'Активен' : 'Отозван'}
        </Tag>
      ),
    },
    {
      title: 'Создан',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (createdAt: string) => new Date(createdAt).toLocaleDateString(),
    },
    {
      title: 'Действия',
      key: 'actions',
      render: (_, identity) => (
        <Button size="small" onClick={() => setResetKeyTarget(identity.identifier)}>
          Сменить ключ
        </Button>
      ),
    },
  ]

  const usersPanel = (
    <div className="portal-admin-tab-panel">
      <div className="portal-admin-tab-heading">
        <div>
          <Title level={4}>Пользователи</Title>
          <Text type="secondary">
            {identities.length} всего · {identities.filter((identity) => identity.status === 'active').length} активных
          </Text>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={openIdentityDrawer}
          disabled={tenants.length === 0}
        >
          Добавить пользователя
        </Button>
      </div>
      {tenants.length === 0 && (
        <Alert
          type="warning"
          showIcon
          message="Нет доступных организаций"
          description="Сначала настройте организацию, чтобы выдавать пользователям доступ."
        />
      )}
      <div className="portal-admin-filters">
        <Input.Search
          allowClear
          aria-label="Поиск пользователей"
          placeholder="Имя, идентификатор или организация"
          value={identitySearch}
          onChange={(event) => setIdentitySearch(event.target.value)}
        />
        <Select
          aria-label="Фильтр по организации"
          value={tenantFilter}
          onChange={setTenantFilter}
          options={[
            { value: 'all', label: 'Все организации' },
            ...tenants.map((tenant) => ({ value: tenant.id, label: tenant.name })),
          ]}
        />
        <Select
          aria-label="Фильтр по роли"
          value={roleFilter}
          onChange={(value: IdentityRoleFilter) => setRoleFilter(value)}
          options={[
            { value: 'all', label: 'Все роли' },
            ...(['learner', 'editor', 'admin'] as TenantRole[]).map((role) => ({
              value: role,
              label: getRoleLabel(role),
            })),
            ...(isSuperadmin
              ? [{ value: 'superadmin' as const, label: 'Суперадминистратор портала' }]
              : []),
          ]}
        />
        <Select
          aria-label="Фильтр по статусу"
          value={statusFilter}
          onChange={(value: IdentityStatusFilter) => setStatusFilter(value)}
          options={[
            { value: 'all', label: 'Все статусы' },
            { value: 'active', label: 'Активен' },
            { value: 'revoked', label: 'Отозван' },
          ]}
        />
      </div>
      {filteredIdentities.length === 0 ? (
        <Empty
          description={
            identities.length === 0
              ? 'Пользователей пока нет'
              : 'По выбранным фильтрам ничего не найдено'
          }
        />
      ) : (
        <>
          <div className="portal-admin-users-table">
            <Table<IdentityEntry>
              rowKey="identifier"
              columns={identityColumns}
              dataSource={filteredIdentities}
              pagination={{ pageSize: 8, showSizeChanger: false }}
              scroll={{ x: 760 }}
            />
          </div>
          <div className="portal-admin-users-cards">
            {filteredIdentities.map((identity) => (
              <article className="portal-admin-identity" key={identity.identifier}>
                <div className="portal-admin-identity-heading">
                  <div className="portal-admin-table-identity">
                    <Text strong>{identity.identifier}</Text>
                    {identity.issuedFor && <Text type="secondary">{identity.issuedFor}</Text>}
                  </div>
                  <Tag color={identity.status === 'active' ? 'green' : 'red'}>
                    {identity.status === 'active' ? 'Активен' : 'Отозван'}
                  </Tag>
                </div>
                {identityRoleTags(identity)}
                <div className="portal-admin-identity-footer">
                  <Text type="secondary" className="portal-admin-created">
                    Создан: {new Date(identity.createdAt).toLocaleDateString()}
                  </Text>
                  <Button size="small" onClick={() => setResetKeyTarget(identity.identifier)}>
                    Сменить ключ
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  )

  const groupsPanel = (
    <div className="portal-admin-tab-panel">
      <div className="portal-admin-tab-heading">
        <div>
          <Title level={4}>Группы и назначения</Title>
          <Text type="secondary">Объединяйте пользователей и назначайте им тесты.</Text>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={openCohortDrawer}
          disabled={tenants.length === 0 || identities.length === 0}
        >
          Создать группу
        </Button>
      </div>
      {assignmentTests.length === 0 && (
        <Alert
          type="info"
          showIcon
          message="Нет доступных тестов для назначения"
          description="Когда в организации появятся тесты, их можно будет назначить группе."
        />
      )}
      {cohorts.length === 0 ? (
        <Empty description="Групп пока нет">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={openCohortDrawer}
            disabled={tenants.length === 0 || identities.length === 0}
          >
            Создать первую группу
          </Button>
        </Empty>
      ) : (
        <div className="portal-admin-group-list">
          {cohorts.map((cohort) => (
            <article className="portal-admin-group" key={cohort._id}>
              <div className="portal-admin-group-info">
                <Text strong>{cohort.name}</Text>
                <Text type="secondary">
                  {tenantNames.get(cohort.tenantId) ?? cohort.tenantId}
                </Text>
                <Text type="secondary">
                  {getUserCountLabel(cohort.identityIdentifiers.length)}
                </Text>
              </div>
              <Button
                onClick={() => openAssignmentDrawer(cohort)}
                disabled={assignmentTests.length === 0}
              >
                Назначить тест
              </Button>
            </article>
          ))}
        </div>
      )}
    </div>
  )

  const tenantsPanel = (
    <div className="portal-admin-tab-panel">
      <div className="portal-admin-tab-heading">
        <div>
          <Title level={4}>Организации</Title>
          <Text type="secondary">Организации связаны с банком тестов.</Text>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            tenantForm.resetFields()
            setActiveDrawer('tenant')
          }}
          disabled={testBanks.length === 0}
        >
          Добавить организацию
        </Button>
      </div>
      {testBanks.length === 0 && (
        <Alert
          type="info"
          showIcon
          message="Нет доступных банков тестов"
          description="Сначала добавьте банк тестов в базу данных. После этого его можно будет привязать к организации."
        />
      )}
      {tenants.length === 0 ? (
        <Empty description="Организаций пока нет" />
      ) : (
        <div className="portal-admin-tenant-list">
          {tenants.map((tenant) => (
            <article className="portal-admin-tenant" key={tenant.id}>
              <div>
                <Text strong>{tenant.name}</Text>
                <Text type="secondary">{tenant.id}</Text>
              </div>
              <Tag>
                {tenant.testBankId
                  ? testBanks.find((bank) => bank.id === tenant.testBankId)?.name ?? tenant.testBankId
                  : 'Банк тестов не привязан'}
              </Tag>
            </article>
          ))}
        </div>
      )}
    </div>
  )

  const tabItems = [
    { key: 'users', label: 'Пользователи', children: usersPanel },
    { key: 'groups', label: 'Группы', children: groupsPanel },
    ...(isSuperadmin
      ? [{ key: 'tenants', label: 'Организации', children: tenantsPanel }]
      : []),
  ]

  return (
    <main className="portal-admin-page">
      <header className="portal-admin-header">
        <Button icon={<ArrowLeftOutlined />} disabled={isBusy} onClick={onBack}>
          На главную
        </Button>
        <div className="portal-admin-header-title">
          <Title level={3}>Управление доступом</Title>
          <Text type="secondary">
            Пользователи, группы и {isSuperadmin ? 'организации' : 'назначения тестов'}
          </Text>
        </div>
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
          <Tabs
            className="portal-admin-tabs"
            activeKey={activeTab}
            onChange={(key) => {
              if (key === 'users' || key === 'groups' || key === 'tenants') setActiveTab(key)
            }}
            items={tabItems}
          />
        )}
      </section>

      <Drawer
        title="Добавить пользователя"
        open={activeDrawer === 'identity'}
        onClose={closeDrawer}
        width="min(620px, 100vw)"
        destroyOnClose
        footer={
          <div className="portal-admin-drawer-footer">
            <Button onClick={closeDrawer} disabled={savingIdentity}>Отмена</Button>
            <Button
              type="primary"
              htmlType="submit"
              form="portal-admin-identity-form"
              loading={savingIdentity}
              disabled={tenants.length === 0}
            >
              Создать пользователя
            </Button>
          </div>
        }
      >
        {tenants.length === 0 ? (
          <Alert
            type="warning"
            showIcon
            message="Нет доступных организаций"
            description="Сначала настройте организацию, чтобы выдавать пользователям доступ."
          />
        ) : (
          <Form
            id="portal-admin-identity-form"
            form={identityForm}
            layout="vertical"
            disabled={isBusy}
            onFinish={createIdentity}
            className="portal-admin-drawer-form"
          >
            <Form.Item
              label="Идентификатор пользователя"
              name="identifier"
              rules={[
                { required: true, message: 'Укажите идентификатор' },
                { pattern: /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$/, message: '3–64 символа: латиница, цифры, ., _ или -' },
              ]}
            >
              <Input autoCapitalize="none" maxLength={64} placeholder="например, ivanov-i-i" />
            </Form.Item>
            <Form.Item
              label="Для кого выдан (необязательно)"
              name="issuedFor"
              rules={[{ max: 120, message: 'Не более 120 символов' }]}
            >
              <Input maxLength={120} placeholder="Фамилия Имя или группа" />
            </Form.Item>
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
            <Divider orientation="left" plain>Доступ к организациям</Divider>
            <Form.List name="memberships">
              {(fields, { add, remove }) => (
                <Space direction="vertical" className="portal-admin-memberships" size={8}>
                  {fields.map((field) => {
                    const currentTenantId = selectedMemberships[field.name]?.tenantId
                    return (
                      <div className="portal-admin-membership-row" key={field.key}>
                        <Form.Item
                          name={[field.name, 'tenantId']}
                          rules={[{ required: true, message: 'Выберите организацию' }]}
                        >
                          <Select
                            aria-label="Организация"
                            placeholder="Выберите организацию"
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
                          aria-label="Удалить организацию"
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
                      onClick={() => add({ tenantId: '', role: 'learner' satisfies TenantRole })}
                    >
                      Добавить организацию
                    </Button>
                  )}
                </Space>
              )}
            </Form.List>
          </Form>
        )}
      </Drawer>

      <Drawer
        title="Создать группу"
        open={activeDrawer === 'cohort'}
        onClose={closeDrawer}
        width="min(560px, 100vw)"
        destroyOnClose
        footer={
          <div className="portal-admin-drawer-footer">
            <Button onClick={closeDrawer} disabled={savingCohort}>Отмена</Button>
            <Button
              type="primary"
              htmlType="submit"
              form="portal-admin-cohort-form"
              loading={savingCohort}
            >
              Создать группу
            </Button>
          </div>
        }
      >
        <Form
          id="portal-admin-cohort-form"
          form={cohortForm}
          layout="vertical"
          disabled={isBusy}
          onFinish={createCohort}
          className="portal-admin-drawer-form"
        >
          <Form.Item label="Название группы" name="name" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={120} placeholder="Например, 10А" />
          </Form.Item>
          <Form.Item
            label="Идентификатор группы"
            name="id"
            extra="Короткий уникальный код, например class-10a."
            rules={[{ required: true }]}
          >
            <Input maxLength={64} placeholder="class-10a" />
          </Form.Item>
          <Form.Item label="Организация" name="tenantId" rules={[{ required: true }]}>
            <Select options={tenants.map((tenant) => ({ value: tenant.id, label: tenant.name }))} />
          </Form.Item>
          <Form.Item label="Пользователи" name="identityIdentifiers" rules={[{ required: true }]}>
            <Select
              mode="multiple"
              showSearch
              optionFilterProp="label"
              placeholder="Выберите участников группы"
              options={identities.map((identity) => ({
                value: identity.identifier,
                label: identity.issuedFor
                  ? `${identity.issuedFor} · ${identity.identifier}`
                  : identity.identifier,
              }))}
            />
          </Form.Item>
        </Form>
      </Drawer>

      <Drawer
        title="Назначить тест группе"
        open={activeDrawer === 'assignment'}
        onClose={closeDrawer}
        width="min(560px, 100vw)"
        destroyOnClose
        footer={
          <div className="portal-admin-drawer-footer">
            <Button onClick={closeDrawer} disabled={savingAssignment}>Отмена</Button>
            <Button
              type="primary"
              htmlType="submit"
              form="portal-admin-assignment-form"
              loading={savingAssignment}
              disabled={assignmentTests.length === 0}
            >
              Назначить тест
            </Button>
          </div>
        }
      >
        {assignmentCohort && (
          <Alert
            className="portal-admin-assignment-context"
            type="info"
            showIcon
            message={assignmentCohort.name}
            description={`${tenantNames.get(assignmentCohort.tenantId) ?? assignmentCohort.tenantId} · ${assignmentCohort.identityIdentifiers.length} пользователей`}
          />
        )}
        <Form
          id="portal-admin-assignment-form"
          form={assignmentForm}
          layout="vertical"
          disabled={isBusy}
          onFinish={createAssignment}
          className="portal-admin-drawer-form"
        >
          <Form.Item name="tenantId" hidden rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="cohortId" hidden rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item
            label="Идентификатор назначения"
            name="id"
            rules={[{ required: true, message: 'Укажите идентификатор назначения' }]}
          >
            <Input maxLength={64} placeholder="Например, biology-term-2" />
          </Form.Item>
          <Form.Item label="Тест" name="testId" rules={[{ required: true, message: 'Выберите тест' }]}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Выберите тест для группы"
              options={assignmentTests.map((test) => ({
                value: test._id,
                label: `${test.subject} · ${test.title}`,
              }))}
            />
          </Form.Item>
        </Form>
      </Drawer>

      {isSuperadmin && (
        <Drawer
          title="Добавить организацию"
          open={activeDrawer === 'tenant'}
          onClose={closeDrawer}
          width="min(560px, 100vw)"
          destroyOnClose
          footer={
            <div className="portal-admin-drawer-footer">
              <Button onClick={closeDrawer} disabled={savingTenant}>Отмена</Button>
              <Button
                type="primary"
                htmlType="submit"
                form="portal-admin-tenant-form"
                loading={savingTenant}
                disabled={testBanks.length === 0}
              >
                Создать организацию
              </Button>
            </div>
          }
        >
          {testBanks.length === 0 ? (
            <Alert type="info" showIcon message="Нет доступных банков тестов" />
          ) : (
            <Form
              id="portal-admin-tenant-form"
              form={tenantForm}
              layout="vertical"
              disabled={isBusy}
              onFinish={createTenant}
              className="portal-admin-drawer-form"
            >
              <Form.Item
                label="Название организации"
                name="name"
                rules={[{ required: true, whitespace: true, message: 'Укажите название' }]}
              >
                <Input maxLength={120} placeholder="Например, Школа № 12" />
              </Form.Item>
              <Form.Item
                label="Идентификатор организации"
                name="id"
                extra="3–64 символа: латиница, цифры, ., _ или -."
                rules={[
                  { required: true, message: 'Укажите идентификатор' },
                  { pattern: /^[a-z0-9][a-z0-9._-]{2,63}$/, message: 'Проверьте формат идентификатора' },
                ]}
              >
                <Input maxLength={64} placeholder="school-east" />
              </Form.Item>
              <Form.Item label="Банк тестов" name="testBankId" rules={[{ required: true, message: 'Выберите банк тестов' }]}>
                <Select
                  showSearch
                  optionFilterProp="label"
                  options={testBanks.map((bank) => ({
                    value: bank.id,
                    label: `${bank.name} (${bank.id})`,
                  }))}
                />
              </Form.Item>
            </Form>
          )}
        </Drawer>
      )}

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
