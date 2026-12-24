import { expect, test, type Page } from '@playwright/test'
import { enterpriseFixture } from './enterpriseFixture.ts'

const departmentId = '11111111-1111-4111-8111-111111111111'
const suggestionId = '22222222-2222-4222-8222-222222222222'
const templateId = '33333333-3333-4333-8333-333333333333'
const pattern =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

async function employee(page: Page, objectMode: 'optional' | 'hidden' | 'required') {
  const profile = {
    id: 'employee',
    email: 'employee@example.com',
    fullName: '  Смирнова   Анна  Сергеевна ',
    departmentId,
    position: 'Инженер',
    roles: ['User'],
  }
  const enterprise = {
    ...enterpriseFixture,
    welcomeText: 'Предложите улучшение для своей смены.',
    pattern,
    formHint: 'Опишите одно изменение.',
    objectMode,
    fields: {
      title: { label: 'Тема', hint: 'Краткая формулировка' },
      improvementObject: { label: 'Оборудование', hint: 'Укажите станок' },
      targetDepartmentId: { label: 'Получатель', hint: 'Выберите цех' },
      currentFlaws: { label: 'Текущее состояние', hint: 'Что мешает работе?' },
      proposedSolution: { label: 'Предлагаемое изменение', hint: 'Что изменить?' },
    },
  }
  const template = {
    id: templateId,
    type: 'Template',
    departmentId,
    isActive: true,
    title: 'Улучшение процесса',
    improvementObject: 'Станок',
    problemHint: 'Сколько времени теряется?',
    solutionHint: 'Как ускорить процесс?',
  }
  const settings = {
    supportEnabled: true,
    boardEnabled: true,
    anonymousEnabled: false,
    notificationsEnabled: true,
    version: templateId,
  }
  const writes: unknown[] = []
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      const send = (json: unknown) => route.fulfill({ json })
      switch (path) {
        case '/api/Users/me':
          return send(profile)
        case '/api/EnterpriseSettings/':
          return send(enterprise)
        case '/api/ServiceSettings/':
          return send(settings)
        case '/api/Users/notifications':
          return send([
            {
              id: templateId,
              suggestionId,
              registrationNumber: '41',
              title: 'Проверка смены',
              status: 'Submitted',
              occurredAt: '2026-03-31T23:00:00Z',
            },
          ])
        case '/api/Departments/':
          return send([
            { id: departmentId, name: 'Механический цех', headUserId: null, employeesCount: 1 },
          ])
        case '/api/Templates/':
          return send([template])
        case '/api/Suggestions/search':
          return send({ items: [], totalCount: 0, pageNumber: 1, pageSize: 20 })
        case '/api/Suggestions/':
          if (request.method() === 'GET') return send([])
          writes.push(request.postDataJSON())
          return send(suggestionId)
        case '/api/Suggestions/' + suggestionId:
          if (request.method() === 'PUT') {
            writes.push(request.postDataJSON())
            return send({ version: 'b'.repeat(64) })
          }
          return send({
            id: suggestionId,
            title: 'Проверка смены',
            registrationNumber: '41',
            created: '2026-03-31T23:00:00Z',
            createdBy: profile.id,
            authorName: profile.fullName,
            isMine: true,
            isAnonymous: false,
            status: 'RevisionRequired',
            allowedActions: ['edit', 'submit'],
            targetDepartmentId: departmentId,
            departmentName: 'Механический цех',
            improvementObject: 'Станок № 2',
            currentFlaws: 'Задержка',
            proposedSolution: 'Настроить датчик',
            templateId: null,
            templateName: null,
            templateIsActive: null,
            commissionNote: 'Дополните',
            version: 'a'.repeat(64),
            submissionCount: 1,
            history: [],
          })
        default:
          return route.fulfill({ status: 404 })
      }
    },
  )
  return { profile, writes }
}

test('employee greeting uses given name after surname and falls back without a name', async ({
  page,
}) => {
  const { profile } = await employee(page, 'required')
  await page.goto('/')
  const greeting = page.locator('.welcome h1')
  await expect(greeting).toHaveText('Добрый день, Анна!')
  await expect(page.locator('.welcome p')).toHaveText('Предложите улучшение для своей смены.')
  await expect(page.locator('.welcome-pattern')).toHaveAttribute('src', pattern)
  await expect(page.locator('#notification-items')).toContainText('1 апреля 2026')
  for (const [fullName, text] of [
    ['Смирнова Анна-Мария', 'Добрый день, Анна-Мария!'],
    ['Смирнова', 'Добрый день!'],
    ['Сотрудник IdeaHub', 'Добрый день!'],
    ['', 'Добрый день!'],
  ]) {
    profile.fullName = fullName
    await page.reload()
    await expect(greeting).toHaveText(text)
  }
})

test('custom fields keep mandatory inputs and allow an optional object in a draft', async ({
  page,
}) => {
  const { writes } = await employee(page, 'optional')
  await page.goto('/')
  await page.getByRole('button', { name: 'Предложить идею' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Опишите одно изменение.')).toBeVisible()
  await expect(dialog.getByLabel('Тема')).toHaveAttribute('placeholder', 'Краткая формулировка')
  await expect(dialog.getByLabel('Оборудование')).not.toHaveAttribute('required')
  for (const label of ['Тема', 'Получатель', 'Текущее состояние', 'Предлагаемое изменение'])
    await expect(dialog.getByLabel(label)).toHaveAttribute('required')
  await dialog.getByLabel('Тема').fill('Новая идея')
  await dialog.getByLabel('Получатель').selectOption(departmentId)
  await dialog.getByPlaceholder('Что мешает работе?').fill('Задержка')
  await dialog.getByPlaceholder('Что изменить?').fill('Улучшить процесс')
  await dialog.getByRole('button', { name: 'Сохранить черновик' }).click()
  await expect(dialog).not.toBeVisible()
  expect(writes).toEqual([expect.objectContaining({ improvementObject: '', title: 'Новая идея' })])
})

test('hidden object is omitted from a new template form but retained on editing a returned idea', async ({
  page,
}) => {
  const { writes } = await employee(page, 'hidden')
  await page.goto('/')
  await page.getByRole('button', { name: /Улучшение процесса/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Тема').fill('Изменение')
  await expect(dialog.locator('#idea-object')).toHaveCount(0)
  await dialog.getByPlaceholder('Сколько времени теряется?').fill('10 минут')
  await dialog.getByPlaceholder('Как ускорить процесс?').fill('Убрать лишний шаг')
  await dialog.getByRole('button', { name: 'Сохранить черновик' }).click()
  await expect(dialog).not.toBeVisible()
  await page.goto('/suggestions/' + suggestionId)
  await expect(dialog.getByText('Станок № 2')).toBeVisible()
  await dialog.getByRole('button', { name: 'Редактировать' }).click()
  await dialog.getByLabel('Тема').fill('Проверка после доработки')
  await expect(dialog.locator('#idea-object')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Подать повторно' })).toBeVisible()
  expect(writes).toEqual([
    expect.objectContaining({
      improvementObject: '',
      templateId,
      targetDepartmentId: departmentId,
    }),
    expect.objectContaining({ improvementObject: 'Станок № 2', title: 'Проверка после доработки' }),
  ])
})
