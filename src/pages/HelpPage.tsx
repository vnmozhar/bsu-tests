import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeftOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Card, Input, Typography } from 'antd'

const { Paragraph, Title } = Typography

interface Props {
  onBack: () => void
}

interface HelpSection {
  id: string
  title: string
  summary: string
  keywords: string[]
  content: ReactNode
}

const sections: HelpSection[] = [
  {
    id: 'quick-start',
    title: 'Быстрый старт',
    summary: 'Вход, выбор организации и основные сценарии работы.',
    keywords: ['вход', 'тенант', 'организация', 'главная', 'быстрый старт'],
    content: (
      <>
        <ol>
          <li>Войдите по идентификатору и личному ключу доступа.</li>
          <li>Выберите организацию (тенант), если их доступно несколько.</li>
          <li>На главной выберите обучение, тестирование или доступный вам инструмент управления.</li>
          <li>Используйте кнопку «Справка» для поиска инструкции в любое время.</li>
        </ol>
        <Paragraph>Доступные кнопки зависят от роли и прав аккаунта. Для обучения и тестирования специальная роль редактора или администратора не обязательна.</Paragraph>
      </>
    ),
  },
  {
    id: 'learning',
    title: 'Режим обучения',
    summary: 'Просмотр вопросов и пояснений без прохождения попытки.',
    keywords: ['обучение', 'ответ', 'пояснение', 'вопросы'],
    content: (
      <>
        <ol>
          <li>На главной выберите «Режим обучения».</li>
          <li>Выберите предмет или тест из списка источников.</li>
          <li>Просматривайте вопросы и открывайте правильный ответ и пояснение.</li>
          <li>Используйте навигацию или выбор источника для перехода к другому набору вопросов.</li>
        </ol>
      </>
    ),
  },
  {
    id: 'testing',
    title: 'Прохождение теста',
    summary: 'Настройка тестирования, навигация, проверка и завершение попытки.',
    keywords: ['тест', 'попытка', 'таймер', 'ответ', 'результат'],
    content: (
      <>
        <ol>
          <li>На главной выберите «Режим тестирования».</li>
          <li>Выберите источник вопросов, количество вопросов и режим обратной связи.</li>
          <li>На странице вопроса выберите ответ или заполните все поля dropdown/Cloze.</li>
          <li>Переходите по навигации, отмечайте вопросы и следите за таймером.</li>
          <li>Нажмите «Завершить попытку», когда все обязательные ответы заполнены.</li>
        </ol>
        <Paragraph>Если попытка прервана или таймер истёк, состояние и доступные действия зависят от настроек конкретного теста.</Paragraph>
      </>
    ),
  },
  {
    id: 'editor',
    title: 'Редактор тестов',
    summary: 'Создание тестов, типов вопросов, черновиков и публикации.',
    keywords: ['редактор', 'создать тест', 'предмет', 'черновик', 'опубликовать', 'вопрос'],
    content: (
      <>
        <ol>
          <li>Откройте редактор через кнопку на главной или на странице выбора организации.</li>
          <li>Выберите предмет или создайте тест с существующим или новым предметом.</li>
          <li>Добавьте вопросы и заполните варианты, правильные ответы и пояснение.</li>
          <li>Для группы dropdown настройте для каждого подвопроса собственный набор вариантов и правильный ответ.</li>
          <li>Для Cloze выделите фрагмент текста и сделайте его пропуском, затем задайте варианты и ответ каждого пропуска.</li>
          <li>Сохраните черновик. Публикация меняет опубликованную версию только после успешной проверки теста.</li>
        </ol>
      </>
    ),
  },
  {
    id: 'print',
    title: 'Печатные варианты',
    summary: 'Подготовка PDF-вариантов и ключей для распечатки.',
    keywords: ['pdf', 'печать', 'лист', 'дуплекс', 'ключ', 'вариант'],
    content: (
      <>
        <ol>
          <li>Откройте печатные варианты из редактора тестов.</li>
          <li>Выберите предмет и опубликованные тесты.</li>
          <li>Задайте количество вопросов в варианте и количество вариантов.</li>
          <li>Для двусторонней печати задайте число листов: один лист даёт две печатные стороны.</li>
          <li>Проверьте рассчитанное распределение и сформируйте PDF.</li>
          <li>Скачайте PDF вариантов и отдельный PDF с ключами ответов и статистикой.</li>
        </ol>
        <Paragraph>Если вопросы не помещаются в рассчитанное количество листов, система сообщит об этом; увеличьте число листов или сократите текст/варианты.</Paragraph>
      </>
    ),
  },
  {
    id: 'admin',
    title: 'Администрирование и доступ',
    summary: 'Управление организациями, доступами и ролями для пользователей с соответствующими правами.',
    keywords: ['админ', 'организация', 'тенант', 'роль', 'доступ', 'пользователь'],
    content: (
      <>
        <ol>
          <li>Откройте управление доступом, если кнопка доступна вашей роли.</li>
          <li>Проверьте организацию, пользователя и назначенную роль.</li>
          <li>Изменяйте права только после подтверждения назначения ответственным администратора.</li>
          <li>Для возврата в банк тестов используйте выбор организации и кнопку «На главную».</li>
        </ol>
      </>
    ),
  },
]

export default function HelpPage({ onBack }: Props) {
  const [query, setQuery] = useState('')
  const normalizedQuery = query.trim().toLocaleLowerCase('ru')
  const visibleSections = useMemo(() => {
    if (!normalizedQuery) return sections
    return sections.filter((section) =>
      [section.title, section.summary, ...section.keywords]
        .join(' ')
        .toLocaleLowerCase('ru')
        .includes(normalizedQuery)
    )
  }, [normalizedQuery])

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <main className="portal-help">
      <header className="portal-help-header">
        <Button icon={<ArrowLeftOutlined />} onClick={onBack}>На главную</Button>
        <Title level={2}>Справка по порталу</Title>
      </header>
      <div className="portal-help-layout">
        <aside className="portal-help-toc">
          <Title level={4}>Разделы</Title>
          {sections.map((section) => (
            <button type="button" key={section.id} onClick={() => scrollToSection(section.id)}>
              {section.title}
            </button>
          ))}
        </aside>
        <div className="portal-help-main">
          <Input
            size="large"
            prefix={<SearchOutlined />}
            aria-label="Поиск по справке"
            placeholder="Найти функцию или действие"
            value={query}
            allowClear
            onChange={(event) => setQuery(event.target.value)}
          />
          {visibleSections.length === 0 && (
            <Card>По запросу «{query}» ничего не найдено. Попробуйте другое слово.</Card>
          )}
          {visibleSections.map((section) => (
            <Card id={section.id} key={section.id} className="portal-help-section">
              <Title level={3}>{section.title}</Title>
              <Paragraph type="secondary">{section.summary}</Paragraph>
              {section.content}
              <div className="portal-help-screenshot-placeholder">
                Скриншот этого раздела будет добавлен после снятия актуальных экранов портала.
              </div>
            </Card>
          ))}
        </div>
      </div>
    </main>
  )
}
