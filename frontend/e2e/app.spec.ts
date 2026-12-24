import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { Analytics, SuggestionDetails } from '../src/shared/api/contracts.ts'
import { enterpriseFixture } from './enterpriseFixture.ts'

const departmentId = '11111111-1111-4111-8111-111111111111'
const suggestionId = '22222222-2222-4222-8222-222222222222'
const templateId = '33333333-3333-4333-8333-333333333333'
const createdId = '44444444-4444-4444-8444-444444444444'
const otherDraftId = '55555555-5555-4555-8555-555555555555'
const version = (i: number) => i.toString(16).padStart(64, '0')
const emptyAnalytics: Analytics = {
  total: 0,
  approved: 0,
  implemented: 0,
  overdue: 0,
  supportCount: 0,
  resubmissions: 0,
  unknownSubmissionDateCount: 0,
  averageDecisionHours: null,
  decisionSampleSize: 0,
  averageImplementationHours: null,
  implementationSampleSize: 0,
  economicEffectAmount: null,
  economicEffectSampleSize: 0,
  byDepartment: [],
  byStatus: [],
  recent: [],
  implementedItems: [],
}
async function server(
  page: Page,
  options: {
    signedIn?: boolean
    manager?: boolean
    moderator?: boolean
    failSubmit?: boolean
    loseCreateResponse?: boolean
    loseSubmitResponse?: boolean
    empty?: boolean
    allowedActions?: string[]
    notifications?: {
      id: string
      suggestionId: string
      registrationNumber: string | null
      title: string
      status: string
      occurredAt: string
    }[]
  } = {},
) {
  let signedIn = options.signedIn ?? true
  const calls: { method: string; path: string; body: unknown; key?: string; count?: string }[] = []
  const seed: SuggestionDetails = {
    id: suggestionId,
    title: 'Единый чек-лист смены',
    status: 'Submitted',
    created: '2026-11-18T12:00:00Z',
    createdBy: 'colleague-1',
    authorName: 'Автор идеи',
    isMine: false,
    isAnonymous: false,
    targetDepartmentId: departmentId,
    departmentName: 'Производство',
    improvementObject: 'Рабочее место',
    currentFlaws: 'Смены проверяют оборудование по разным спискам.',
    proposedSolution: 'Ввести единый чек-лист.',
    templateId: null,
    templateName: null,
    templateIsActive: null,
    registrationNumber: '№ ППУ-0042',
    commissionNote: null,
    allowedActions: [],
    version: version(1),
    submissionCount: 1,
    history: [],
    supportCount: 0,
    supportedByMe: false,
  }
  const suggestions = [
    ...(options.empty ? [] : [seed]),
    {
      ...seed,
      id: otherDraftId,
      status: 'Draft',
      registrationNumber: null,
      submissionCount: 0,
      title: 'Чужой черновик',
    } satisfies SuggestionDetails,
  ]
  const visible = (item: SuggestionDetails) => item.isMine || item.status !== 'Draft'
  const actions = ({ isMine, status }: SuggestionDetails) => {
    if (isMine && ['Draft', 'ReturnedByManager', 'RevisionRequired'].includes(status))
      return ['edit', 'submit']
    const result: string[] = []
    if (!isMine && status !== 'Draft' && status !== 'Rejected' && settings.supportEnabled)
      result.push('support')
    if (options.manager || options.moderator) {
      if (status === 'Submitted') result.push(...(options.allowedActions ?? ['moderate']))
      if (status === 'InCommission') result.push('commission')
    }
    return result
  }
  const detail = (item: SuggestionDetails) => ({ ...item, allowedActions: actions(item) })
  const createdByKey = new Map<string, string>()
  let nextVersion = 2
  let submitAttempts = 0
  let loseNextDetailResponse = false
  let enterprise = enterpriseFixture
  let settings = {
    supportEnabled: true,
    anonymousEnabled: false,
    notificationsEnabled: true,
    boardEnabled: true,
    version: '00000000-0000-0000-0000-000000000000',
  }
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      const path = url.pathname
      const method = request.method()
      const body = request.postData() ? request.postDataJSON() : undefined
      const key = request.headers()['idempotency-key']
      const count = request.headers()['x-submission-count']
      calls.push({ method, path, body, key, count })
      const send = (data: unknown, status = 200) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
      if (path === '/api/EnterpriseSettings/public') {
        const { companyName, shortName, systemName, brandColor, textColor, fontFamily, logo } =
          enterprise
        return send({
          companyName,
          shortName,
          systemName,
          brandColor,
          textColor,
          fontFamily,
          logo,
          customFont: fontFamily === 'custom' ? enterprise.customFont : null,
          customFontName: fontFamily === 'custom' ? enterprise.customFontName : null,
        })
      }
      if (path === '/api/EnterpriseSettings/') {
        if (!signedIn) return send({}, 401)
        if (method === 'PUT') {
          if (!options.manager) return send({}, 403)
          if (body.version !== enterprise.version) return send({}, 409)
          enterprise = { ...body, version: crypto.randomUUID() }
        }
        return send(enterprise)
      }
      if (path === '/api/Users/me')
        return signedIn
          ? send({
              id: 'user-1',
              email: 'test@company.ru',
              fullName: 'Иванова Анна',
              position: 'Инженер',
              departmentId,
              roles: options.manager ? ['AdminL1'] : options.moderator ? ['AdminL2'] : [],
            })
          : send({}, 401)
      if (path === '/api/Users/login') {
        if (body.password === 'wrong') return send({}, 401)
        signedIn = true
        return route.fulfill({ status: 200, body: '' })
      }
      if (path === '/api/Users/registration-departments')
        return send([{ id: departmentId, name: 'Производство' }])
      if (
        path === '/api/Users/register' ||
        path === '/api/Users/forgotPassword' ||
        path === '/api/Users/resetPassword'
      )
        return route.fulfill({ status: 200, body: '' })
      if (path === '/api/Users/logout') {
        signedIn = false
        return route.fulfill({ status: 200, body: '' })
      }
      if (path === '/api/Users/notifications') return send(options.notifications ?? [])
      if (path === '/api/Analytics') {
        if (!options.manager) return send({}, 403)
        if (options.empty) return send(emptyAnalytics)
        return send({
          ...emptyAnalytics,
          total: 1,
          byStatus: [{ status: seed.status, count: 1 }],
          byDepartment: [
            {
              departmentId,
              departmentName: 'Производство',
              total: 1,
              approved: 0,
              implemented: 0,
              overdue: 0,
              supportCount: 0,
            },
          ],
          recent: [
            {
              id: seed.id,
              title: seed.title,
              registrationNumber: seed.registrationNumber,
              status: seed.status,
              submittedAt: '2026-11-18T23:59:59Z',
            },
          ],
        } satisfies Analytics)
      }
      if (path === '/api/Users/directory')
        return send({
          items: [
            {
              id: 'directory-employee',
              isBlocked: false,
              version: version(1),
              email: 'employee@localhost',
              fullName: 'Сотрудник IdeaHub',
              position: 'Сотрудник',
              departmentId,
              departmentName: 'Производство',
              roles: ['User'],
            },
          ],
          totalCount: 1,
          pageNumber: 1,
          pageSize: 20,
        })
      if (path === '/api/ServiceSettings/') {
        if (method === 'PUT') settings = { ...body, version: templateId }
        return send(settings)
      }
      if (path === '/api/Departments/' && method === 'GET')
        return send([
          { id: departmentId, name: 'Производство', headUserId: null, employeesCount: 12 },
        ])
      if (path === '/api/Departments/' && method === 'POST') return send(departmentId, 201)
      if (path === '/api/Templates/' && method === 'GET')
        return send([
          {
            id: templateId,
            type: 'Template',
            departmentId,
            improvementObject: 'Рабочее место',
            title: 'Улучшение процесса',
            problemHint: 'Опишите потери времени',
            solutionHint: 'Как сократить потери?',
            isActive: true,
          },
          {
            id: '77777777-7777-4777-8777-777777777777',
            type: 'Template',
            departmentId: null,
            improvementObject: 'Безопасность',
            title: 'Безопасность',
            problemHint: 'Где возникает риск?',
            solutionHint: 'Как его снизить?',
            isActive: true,
          },
        ])
      if (path === '/api/Templates/' && method === 'POST') return send(templateId, 201)
      if (path === `/api/Templates/${templateId}/archive`) return route.fulfill({ status: 204 })
      if (path === '/api/Suggestions/' && method === 'GET')
        return send(suggestions.filter(visible).map(detail))
      if (path === '/api/Suggestions/search' && url.searchParams.get('scope') === 'mine') {
        const pageNumber = Number(url.searchParams.get('pageNumber'))
        const pageSize = Number(url.searchParams.get('pageSize'))
        const status = url.searchParams.get('status')
        const term = url.searchParams.get('search') ?? ''
        const items = suggestions.filter(
          (item) =>
            item.isMine &&
            (!status || item.status === status) &&
            ((!term.startsWith('№') &&
              [item.title, item.currentFlaws, item.proposedSolution].join(' ').includes(term)) ||
              item.registrationNumber === term.replace(/^№\s*/, '')),
        )
        return send({
          items: items
            .slice((pageNumber - 1) * pageSize, pageNumber * pageSize)
            .map((item) => ({ ...detail(item), shortDescription: item.currentFlaws })),
          totalCount: items.length,
          pageNumber,
          pageSize,
        })
      }
      if (path === '/api/Suggestions/' && method === 'POST') {
        if (key && createdByKey.has(key)) return send(createdByKey.get(key), 201)
        suggestions.push({
          ...seed,
          ...body,
          id: createdId,
          status: 'Draft',
          registrationNumber: null,
          created: '2026-11-23T12:00:00Z',
          createdBy: 'user-1',
          authorName: 'Иванова Анна',
          isMine: true,
          templateName: body.templateId ? 'Улучшение процесса' : null,
          templateIsActive: body.templateId ? true : null,
          submissionCount: 0,
          version: version(nextVersion++),
        })
        if (key) createdByKey.set(key, createdId)
        if (options.loseCreateResponse && createdByKey.size === 1) return route.abort('failed')
        return send(createdId, 201)
      }
      const idea = suggestions.find((item) => path.startsWith(`/api/Suggestions/${item.id}`))
      if (idea && !visible(idea)) return send({}, 404)
      if (idea && path.endsWith('/support')) {
        idea.supportedByMe = method === 'PUT'
        idea.supportCount = idea.supportedByMe ? 1 : 0
        return route.fulfill({ status: 204 })
      }
      if (idea && path.includes('/commission/')) {
        idea.status = path.endsWith('/approve')
          ? 'ApprovedPlanning'
          : path.endsWith('/reject')
            ? 'Rejected'
            : 'RevisionRequired'
        idea.commissionNote = body.note
        return route.fulfill({ status: 204 })
      }
      if (idea && path === `/api/Suggestions/${idea.id}` && method === 'GET') {
        if (loseNextDetailResponse) {
          loseNextDetailResponse = false
          return route.abort('failed')
        }
        return send(detail(idea))
      }
      if (idea && path === `/api/Suggestions/${idea.id}` && method === 'PUT') {
        if (idea.version !== body.version) return send({ detail: 'Запись уже изменена.' }, 409)
        const updated = version(nextVersion++)
        Object.assign(idea, body, { version: updated })
        return send({ version: updated })
      }
      if (idea && path.endsWith('/submit')) {
        submitAttempts++
        if (count !== String(idea.submissionCount) || body !== undefined) return send({}, 400)
        if (options.failSubmit && submitAttempts === 1)
          return send({ detail: 'Временная ошибка отправки' }, 409)
        idea.status = 'Submitted'
        idea.registrationNumber ??= '41'
        idea.submissionCount++
        idea.version = version(nextVersion++)
        if (options.loseSubmitResponse && submitAttempts === 1) {
          idea.status = 'ReturnedByManager'
          idea.commissionNote = 'Уточните ожидаемый результат.'
          loseNextDetailResponse = true
          return route.abort('failed')
        }
        return send({ registrationNumber: idea.registrationNumber })
      }
      if (idea && (path.endsWith('/approve') || path.endsWith('/return'))) {
        if (path.endsWith('/approve') && body !== undefined) return send({}, 400)
        idea.status = path.endsWith('/approve') ? 'InCommission' : 'ReturnedByManager'
        idea.commissionNote = body?.reason ?? null
        idea.version = version(nextVersion++)
        return route.fulfill({ status: 204 })
      }
      return send({ detail: `Unexpected test API: ${method} ${path}` }, 501)
    },
  )
  return calls
}

test('cookie login keeps its tab session through reload and logs out', async ({ page }) => {
  const calls = await server(page, { signedIn: false })
  await page.goto('/suggestions')
  await expect(page).toHaveURL(/login/)
  await page.getByLabel('Рабочая почта').fill('test@company.ru')
  await page.getByLabel('Пароль', { exact: true }).fill('wrong')
  await page.getByRole('button', { name: 'Войти в IdeaHub' }).click()
  await expect(page.getByRole('alert')).toContainText('Неверная почта или пароль')
  await expect.poll(() => calls.some((c) => c.path === '/api/EnterpriseSettings/public')).toBe(true)
  expect(calls.some((c) => c.path === '/api/EnterpriseSettings/')).toBe(false)
  await page.getByLabel('Пароль', { exact: true }).fill('Correct123!')
  const [login] = await Promise.all([
    page.waitForRequest((request) => new URL(request.url()).pathname === '/api/Users/login'),
    page.getByRole('button', { name: 'Войти в IdeaHub' }).click(),
  ])
  await expect(page.getByRole('heading', { name: 'Добрый день, Анна!' })).toBeVisible()
  const [profile] = await Promise.all([
    page.waitForRequest((request) => request.url().endsWith('/api/Users/me')),
    page.reload(),
  ])
  expect(login.headers()['x-ideahub-tab']).toMatch(/^[\da-f-]{36}$/)
  expect(profile.headers()['x-ideahub-tab']).toBe(login.headers()['x-ideahub-tab'])
  await expect(page.getByRole('heading', { name: /Добрый день/ })).toBeVisible()
  await page.getByRole('button', { name: /^Выйти/ }).click()
  await expect(page).toHaveURL(/login/)
  expect(calls.filter((c) => c.path === '/api/Users/logout')).toHaveLength(1)
  expect(await page.evaluate(() => Object.keys(localStorage))).not.toContain('accessToken')
})

test('registration validates an employee profile and sends only the chosen department and profile', async ({
  page,
}) => {
  const calls = await server(page, { signedIn: false })
  await page.goto('/login')
  await expect(page.getByLabel('ФИО')).toHaveCount(0)
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click()
  await page.getByLabel('Рабочая почта').fill('new@company.ru')
  await page.getByLabel('ФИО').fill('Иванов')
  await page.getByLabel('Должность').fill('   ')
  const submit = page.getByRole('button', { name: 'Создать аккаунт →' })
  await expect(submit).toBeDisabled()
  await page.getByLabel('Подразделение').selectOption(departmentId)
  await page.getByLabel('Пароль', { exact: true }).fill('NewPassword123!')
  await page.getByLabel('Повторите пароль').fill('Different123!')
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('фамилию и имя')
  await page.getByLabel('ФИО').fill('  Иванов Николай  ')
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('должность')
  await page.getByLabel('Должность').fill('  Инженер  ')
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('Пароли не совпадают.')
  expect(calls.some((c) => c.path.endsWith('/register'))).toBe(false)
  await page.getByLabel('Повторите пароль').fill('NewPassword123!')
  await submit.click()
  await expect(page.getByRole('status')).toContainText('Аккаунт создан')
  expect(calls.some((c) => c.path === '/api/Departments/')).toBe(false)
  expect(calls.filter((c) => c.method === 'POST')).toEqual([
    {
      method: 'POST',
      path: '/api/Users/register',
      body: {
        email: 'new@company.ru',
        password: 'NewPassword123!',
        fullName: 'Иванов Николай',
        position: 'Инженер',
        departmentId,
      },
    },
  ])
})

test('registration recovers from failed, empty and stale department lists', async ({ page }) => {
  await server(page, { signedIn: false })
  let state = 'failed'
  await page.route('**/api/Users/registration-departments', (route) => {
    if (state === 'failed') return route.fulfill({ status: 500, json: {} })
    if (state === 'empty') return route.fulfill({ json: [] })
    return route.fulfill({
      json: [
        state === 'stale'
          ? { id: departmentId, name: 'Производство' }
          : { id: templateId, name: 'Логистика' },
      ],
    })
  })
  await page.route('**/api/Users/register', (route) => {
    if (route.request().postDataJSON().departmentId === departmentId) {
      state = 'current'
      return route.fulfill({
        status: 400,
        json: { errors: { DepartmentId: ['Подразделение удалено.'] } },
      })
    }
    return route.fulfill({ status: 204 })
  })
  await page.goto('/login')
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click()
  const submit = page.getByRole('button', { name: 'Создать аккаунт →' })
  const refresh = page.getByRole('button', { name: 'Обновить список подразделений' })
  await expect(page.getByRole('alert')).toContainText('Ошибка сервера')
  await expect(submit).toBeDisabled()
  state = 'empty'
  await refresh.click()
  await expect(page.getByText(/Подразделений пока нет/)).toBeVisible()
  await expect(submit).toBeDisabled()
  state = 'stale'
  await refresh.click()
  await page.getByLabel('Рабочая почта').fill('new@company.ru')
  await page.getByLabel('ФИО').fill('Иванов Николай Сергеевич')
  await page.getByLabel('Должность').fill('Инженер')
  await page.getByLabel('Подразделение').selectOption(departmentId)
  await page.getByLabel('Пароль', { exact: true }).fill('NewPassword123!')
  await page.getByLabel('Повторите пароль').fill('NewPassword123!')
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('Подразделение удалено')
  await expect(submit).toBeDisabled()
  await page.getByLabel('Подразделение').selectOption(templateId)
  await submit.click()
  await expect(page.getByRole('status')).toContainText('Аккаунт создан')
})

test('department names stay aligned across directory rows with different roles and name lengths', async ({
  page,
}) => {
  await server(page, { manager: true })
  const items = [
    { fullName: 'Иван Ли', departmentName: 'IT', roles: ['User'] },
    {
      fullName: 'Воскресенская Александра Константиновна',
      departmentName: 'Контроль качества',
      roles: ['AdminL2'],
    },
    { fullName: 'Анна Орлова', departmentName: null, roles: ['AdminL1'] },
  ].map((user, index) => ({
    ...user,
    id: String(index),
    version: version(1),
    isBlocked: index === 1,
    position: index === 1 ? 'Ведущий специалист по производственным процессам' : '',
    email: index === 1 ? 'aleksandra.voskresenskaya@company.test' : 'user@company.test',
    departmentId: user.departmentName ? departmentId : null,
  }))
  await page.route('**/api/Users/directory?*', (route) =>
    route.fulfill({ json: { items, totalCount: items.length, pageNumber: 1, pageSize: 20 } }),
  )
  await page.goto('/users')
  const departments = page
    .getByRole('article')
    .getByText(/^(IT|Контроль качества|Подразделение не указано)$/)
  await expect(departments).toHaveCount(items.length)
  await page.evaluate(() => document.fonts.ready)
  const left = await departments.evaluateAll((cells) =>
    cells.map((cell) => cell.getBoundingClientRect().left),
  )
  expect(Math.max(...left) - Math.min(...left)).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('leader explicitly confirms a department and promotes only a regular employee', async ({
  page,
}) => {
  await server(page, { manager: true })
  const employee = {
    id: 'employee',
    isBlocked: false,
    version: version(1),
    fullName: 'Иванов Николай',
    position: 'Инженер',
    email: 'n@company.ru',
    departmentId: templateId,
    departmentName: 'Логистика',
    roles: ['User'],
  }
  await page.route('**/api/Users/directory?*', (route) =>
    route.fulfill({
      json: {
        items: [
          employee,
          { ...employee, id: 'leader', fullName: 'Руководитель', roles: ['AdminL1'] },
          { ...employee, id: 'moderator', fullName: 'Модератор', roles: ['AdminL2'] },
          { ...employee, id: 'legacy', fullName: 'Без роли', roles: [] },
        ],
        totalCount: 4,
        pageNumber: 1,
        pageSize: 20,
      },
    }),
  )
  const requests: unknown[] = []
  await page.route('**/api/Users/employee/moderator', (route) => {
    const request = route.request()
    requests.push({ method: request.method(), body: request.postDataJSON() })
    if (requests.length === 1)
      return route.fulfill({
        status: 400,
        json: { errors: { DepartmentId: ['Выберите подразделение заново.'] } },
      })
    employee.departmentId = departmentId
    employee.departmentName = 'Производство'
    employee.roles = ['AdminL2']
    return route.fulfill({ status: 204 })
  })
  await page.goto('/users')
  await expect(page.getByRole('button', { name: /^Управление —/ })).toHaveCount(3)
  const open = page.getByRole('button', { name: 'Управление — Иванов Николай' })
  await open.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Действие').selectOption('assign')
  const confirm = dialog.getByRole('button', { name: 'Подтвердить назначение' })
  await expect(confirm).toBeDisabled()
  await expect(dialog).toContainText('Иванов Николай')
  await expect(dialog).toContainText('Логистика')
  await dialog.getByLabel('Подразделение').selectOption(departmentId)
  await expect(dialog).toContainText('изменится на «Производство»')
  await expect(dialog).toContainText('повторный вход')
  await dialog.getByRole('button', { name: 'Отмена' }).click()
  expect(requests).toHaveLength(0)
  await open.click()
  await dialog.getByLabel('Действие').selectOption('assign')
  await dialog.getByLabel('Подразделение').selectOption(departmentId)
  await confirm.click()
  await expect(dialog.getByRole('alert')).toContainText('Выберите подразделение заново.')
  await expect(confirm).toBeDisabled()
  await dialog.getByLabel('Подразделение').selectOption(departmentId)
  await confirm.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('«Производство» — Иванов Николай')
  await expect(page.getByRole('article').filter({ hasText: 'Иванов Николай' })).toContainText(
    'Модератор',
  )
  await open.click()
  await expect(dialog.getByRole('option', { name: 'Назначить модератором' })).toHaveCount(0)
  expect(requests).toEqual([
    { method: 'PUT', body: { departmentId, version: version(1) } },
    { method: 'PUT', body: { departmentId, version: version(1) } },
  ])
})

test('only access changes are available before a legacy account receives a role', async ({
  page,
}) => {
  await server(page, { manager: true })
  const legacy = {
    id: 'legacy',
    email: 'legacy@example.test',
    fullName: '',
    position: '',
    roles: [],
    departmentId: null,
    departmentName: null,
    isBlocked: false,
    version: version(1),
  }
  await page.route('**/api/Users/directory?*', (route) =>
    route.fulfill({ json: { items: [legacy], totalCount: 1, pageNumber: 1, pageSize: 20 } }),
  )
  const changes: unknown[] = []
  await page.route('**/api/Users/legacy/access', (route) => {
    const body = route.request().postDataJSON()
    changes.push(body)
    legacy.isBlocked = body.isBlocked
    legacy.version = version(changes.length + 1)
    return route.fulfill({ status: 204 })
  })
  await page.goto('/users')
  const dialog = page.getByRole('dialog')
  const action = dialog.getByLabel('Действие')
  for (const label of ['Заблокировать', 'Разблокировать']) {
    await page.getByRole('button', { name: 'Управление — legacy@example.test' }).click()
    await expect(dialog).toContainText('Без роли')
    await expect(action.getByRole('option')).toHaveCount(2)
    await action.selectOption({ label })
    await dialog.getByRole('button', { name: /^Подтвердить/ }).click()
    await expect(dialog).toHaveCount(0)
  }
  expect(changes).toEqual([
    { isBlocked: true, version: version(1) },
    { isBlocked: false, version: version(2) },
  ])
})

test('leader transfers a moderator, blocks access, removes the role and restores employee access', async ({
  page,
}) => {
  await server(page, { manager: true })
  const employee = {
    id: 'moderator',
    fullName: 'Ким Анна',
    email: 'anna@example.test',
    position: 'Инженер',
    departmentId: templateId,
    departmentName: 'Логистика',
    roles: ['AdminL2'],
    isBlocked: false,
    version: version(1),
  }
  await page.route('**/api/Users/directory?*', (route) =>
    route.fulfill({ json: { items: [employee], totalCount: 1, pageNumber: 1, pageSize: 20 } }),
  )
  const changes: unknown[] = []
  await page.route('**/api/Users/moderator/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.split('/').pop()
    const body = request.postData() ? request.postDataJSON() : undefined
    changes.push({ path, method: request.method(), body, query: url.search })
    if (path === 'profile') {
      employee.departmentId = body.departmentId
      employee.departmentName = 'Производство'
      employee.position = body.position
    }
    if (path === 'access') employee.isBlocked = body.isBlocked
    if (path === 'moderator') employee.roles = ['User']
    employee.version = version(changes.length + 1)
    return route.fulfill({ status: 204 })
  })
  await page.goto('/users')
  const open = page.getByRole('button', { name: 'Управление — Ким Анна' })
  const dialog = page.getByRole('dialog')
  const action = dialog.getByLabel('Действие')
  const row = page.getByRole('article')
  await open.click()
  await action.selectOption('profile')
  const position = dialog.getByLabel('Должность')
  const save = dialog.getByRole('button', { name: 'Сохранить изменения' })
  await expect(position).toHaveValue('Инженер')
  await dialog.getByLabel('Подразделение').selectOption(departmentId)
  await expect(dialog).toContainText('только нового подразделения')
  await position.fill('   ')
  await expect(save).toBeDisabled()
  await position.fill('  Старший инженер  ')
  expect(changes).toHaveLength(0)
  await save.click()
  await expect(row).toContainText('Старший инженер')
  await expect(row).toContainText('Производство')
  await open.click()
  await action.selectOption('access')
  await dialog.getByRole('button', { name: 'Отмена' }).click()
  expect(changes).toHaveLength(1)
  await open.click()
  await action.selectOption('access')
  await dialog.getByRole('button', { name: 'Подтвердить блокировку' }).click()
  await expect(row).toContainText('Заблокирован')
  await open.click()
  await expect(action.getByRole('option', { name: 'Изменить профиль' })).toHaveCount(0)
  await action.selectOption('remove')
  await expect(dialog).toContainText('останется заблокированным')
  await dialog.getByRole('button', { name: 'Подтвердить снятие роли' }).click()
  await expect(row).toContainText('Сотрудник')
  await expect(row).toContainText('Заблокирован')
  await open.click()
  await expect(action.getByRole('option')).toHaveCount(2)
  await action.selectOption('access')
  await dialog.getByRole('button', { name: 'Подтвердить разблокировку' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row).not.toContainText('Заблокирован')
  await expect(row).toContainText('Производство')
  expect(changes).toEqual([
    {
      path: 'profile',
      method: 'PUT',
      body: { position: 'Старший инженер', departmentId, version: version(1) },
      query: '',
    },
    { path: 'access', method: 'PUT', body: { isBlocked: true, version: version(2) }, query: '' },
    { path: 'moderator', method: 'DELETE', body: undefined, query: '?version=' + version(3) },
    { path: 'access', method: 'PUT', body: { isBlocked: false, version: version(4) }, query: '' },
  ])
})

test('a concurrent role change refreshes the directory and blocks resubmission', async ({
  page,
}) => {
  const calls = await server(page, { manager: true })
  await page.route('**/api/Users/directory-employee/moderator', (route) =>
    route.fulfill({ status: 409 }),
  )
  await page.goto('/users')
  await page.getByRole('button', { name: /^Управление —/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Действие').selectOption('assign')
  await dialog.getByLabel('Подразделение').selectOption(departmentId)
  await expect(dialog.getByText(/в профиле изменится/)).toHaveCount(0)
  const before = calls.filter((c) => c.path === '/api/Users/directory').length
  const confirm = dialog.getByRole('button', { name: 'Подтвердить назначение' })
  await confirm.click()
  await expect(dialog.getByRole('alert')).toContainText('проверьте актуальную роль')
  await expect(confirm).toBeDisabled()
  await expect
    .poll(() => calls.filter((c) => c.path === '/api/Users/directory').length)
    .toBeGreaterThan(before)
})

for (const moderator of [false, true]) {
  test(`${moderator ? 'moderator' : 'employee'} cannot open the assignment screen`, async ({
    page,
  }) => {
    const calls = await server(page, { moderator })
    await page.goto('/users')
    await expect(page).toHaveURL(moderator ? /\/incoming$/ : /\/$/)
    await expect(page.getByRole('button', { name: /^Управление —/ })).toHaveCount(0)
    expect(
      calls.some((c) => c.path === '/api/Users/directory' || c.path.endsWith('/moderator')),
    ).toBe(false)
  })
}

test('retrying submit uses the saved draft instead of creating a duplicate', async ({ page }) => {
  const calls = await server(page, { failSubmit: true, empty: true })
  await page.goto('/')
  await page.getByRole('button', { name: 'Предложить идею' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Название идеи').fill('Новый процесс')
  await dialog.getByLabel('Объект улучшения').fill('Смена')
  await dialog.getByLabel('Подразделение').selectOption(departmentId)
  await dialog.getByLabel('Какую проблему').fill('Теряем время')
  await dialog.getByLabel('Как предлагаете').fill('Создать чек-лист')
  await dialog.getByRole('button', { name: 'Отправить предложение' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Временная ошибка отправки')
  await expect(page.getByText(/Подача подтверждена/)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).last().click()
  await page.getByRole('button', { name: 'Предложить идею', exact: false }).click()
  await expect(dialog.getByLabel('Название идеи')).toBeDisabled()
  await dialog.getByRole('button', { name: 'Повторить отправку' }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Подача подтверждена' })).toContainText(
    '№ 41',
  )
  await expect(page.locator('#my-suggestions .idea-num')).toHaveText('№ 41')
  await expect(page.locator('#board .idea-num')).toHaveText('№ 41')
  expect(calls.filter((c) => c.path === '/api/Suggestions/' && c.method === 'POST')).toHaveLength(1)
  expect(calls.filter((c) => c.path.endsWith('/submit')).map((c) => c.count)).toEqual(['0', '0'])
})

test('a lost create response reuses the same key and payload after reloading the tab', async ({
  page,
}) => {
  const calls = await server(page, { empty: true, loseCreateResponse: true })
  await page.goto('/my-suggestions')
  await page.getByRole('button', { name: 'Предложить идею' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Название идеи').fill('Черновик после обрыва')
  await dialog.getByLabel('Шаблон', { exact: true }).selectOption(templateId)
  await dialog.getByLabel('Какую проблему').fill('Теряем время')
  await dialog.getByLabel('Как предлагаете').fill('Создать чек-лист')
  await dialog.getByRole('button', { name: 'Сохранить черновик' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Не удалось связаться')
  await page.reload()
  await page.getByRole('button', { name: 'Предложить идею' }).click()
  await expect(dialog.getByLabel('Название идеи')).toBeDisabled()
  await dialog.getByRole('button', { name: 'Сохранить черновик' }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.getByRole('heading', { name: 'Черновик после обрыва' })).toHaveCount(1)
  const createCalls = calls.filter((c) => c.path === '/api/Suggestions/' && c.method === 'POST')
  expect(createCalls).toHaveLength(2)
  expect(createCalls[0].key).toMatch(/^[\da-f-]{36}$/)
  expect(createCalls[1]).toEqual(createCalls[0])
  expect(createCalls[0].body).toMatchObject({ templateId })
  expect(calls.some((c) => c.path.endsWith('/submit'))).toBe(false)
})

test('the direct card opens after login and a foreign draft stays hidden', async ({ page }) => {
  await server(page, { signedIn: false })
  await page.goto(`/suggestions/${suggestionId}`)
  await expect(page).toHaveURL(/login/)
  await page.getByLabel('Рабочая почта').fill('test@company.ru')
  await page.getByLabel('Пароль', { exact: true }).fill('Correct123!')
  await page.getByRole('button', { name: 'Войти в IdeaHub' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Единый чек-лист смены' })).toBeVisible()
  await expect(dialog.getByText('№ ППУ-0042', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Ввести единый чек-лист.')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(suggestionId))
  await page.goto(`/suggestions/${otherDraftId}`)
  await expect(dialog.getByText('Предложение недоступно или не найдено')).toBeVisible()
  await expect(dialog.getByText('Чужой черновик')).toHaveCount(0)
  await page.goto('/my-suggestions')
  await expect(page.getByText('Чужой черновик')).toHaveCount(0)
})

test('a version conflict keeps typed edits until the author explicitly resolves it', async ({
  page,
}, testInfo) => {
  const calls = await server(page, { empty: true })
  await page.goto('/my-suggestions')
  const input = {
    title: 'Исходная версия',
    currentFlaws: 'Проблема смены',
    proposedSolution: 'Составить инструкцию',
    improvementObject: 'Оборудование',
    targetDepartmentId: departmentId,
    templateId: null,
  }
  await page.evaluate(async (body) => {
    await fetch('/api/Suggestions/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }, input)
  await page.goto(`/suggestions/${createdId}`)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Редактировать' }).click()
  await dialog.getByLabel('Название идеи').fill('Мой текст')
  expect(
    await page.evaluate(
      async ({ id, body }) => {
        const response = await fetch(`/api/Suggestions/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        return response.status
      },
      { id: createdId, body: { ...input, title: 'Версия из другой вкладки', version: version(2) } },
    ),
  ).toBe(200)
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await dialog.getByRole('button', { name: 'Загрузить актуальную карточку' }).click()
  await expect(dialog.getByText('Версия из другой вкладки')).toBeVisible()
  await expect(dialog.getByLabel('Название идеи')).toHaveValue('Мой текст')
  await page.screenshot({ path: testInfo.outputPath('mvp01-conflict.png') })
  await dialog.getByRole('button', { name: 'Продолжить с моим текстом' }).click()
  await expect(dialog.getByLabel('Название идеи')).toHaveValue('Мой текст')
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(dialog.getByRole('heading', { name: 'Мой текст' })).toBeVisible()
  await expect(dialog.getByText('Черновик', { exact: true })).toBeVisible()
  const edits = calls.filter((c) => c.method === 'PUT')
  expect(edits.map((c) => c.body)).toEqual([
    { ...input, title: 'Версия из другой вкладки', version: version(2) },
    { ...input, title: 'Мой текст', version: version(2) },
    { ...input, title: 'Мой текст', version: version(3) },
  ])
  expect(calls.some((c) => c.path.endsWith('/submit'))).toBe(false)
})

test('a lost submit response is confirmed even after return and the next submission uses the same id', async ({
  page,
}, testInfo) => {
  const calls = await server(page, { empty: true, loseSubmitResponse: true })
  await page.goto('/my-suggestions')
  await page.getByRole('button', { name: 'Предложить идею' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Название идеи').fill('Новая инструкция')
  await dialog.getByLabel('Шаблон', { exact: true }).selectOption(templateId)
  await dialog.getByLabel('Какую проблему').fill('Инструкция устарела')
  await dialog.getByLabel('Как предлагаете').fill('Обновить шаги')
  await dialog.getByRole('button', { name: 'Сохранить черновик' }).click()
  await page.getByRole('button', { name: 'Открыть: Новая инструкция' }).click()
  await expect(dialog.getByText('Регистрационный номер')).toHaveCount(0)
  await expect(page.locator('.suggestion-row .idea-num')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Отправить предложение' }).click()
  await expect(dialog.getByText(/Подача подтверждена/)).toContainText('№ 41')
  await expect(dialog.getByRole('heading', { name: 'Причина возврата' })).toBeVisible()
  await expect(dialog.getByText('Уточните ожидаемый результат.')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('mvp01-return.png') })
  await dialog.getByRole('button', { name: 'Подать повторно' }).click()
  await expect(dialog.getByText('На проверке у модератора')).toBeVisible()
  await expect(dialog.getByText(/Подача подтверждена/)).toContainText('№ 41')
  await expect(dialog.getByText('№ 41', { exact: true })).toBeVisible()
  expect(calls.filter((c) => c.path.endsWith('/submit')).map((c) => c.count)).toEqual(['0', '1'])
  expect(calls.filter((c) => c.path.endsWith('/submit')).map((c) => c.path)).toEqual([
    `/api/Suggestions/${createdId}/submit`,
    `/api/Suggestions/${createdId}/submit`,
  ])
  expect(calls.filter((c) => c.path === '/api/Suggestions/' && c.method === 'POST')).toHaveLength(1)
  await dialog.getByRole('button', { name: 'Закрыть' }).click()
  await page.getByRole('searchbox').fill('№ 41')
  await expect(page.locator('.suggestion-row .idea-num')).toHaveText('№ 41')
  await page.getByRole('searchbox').fill('№ 4')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await page.getByRole('searchbox').fill('устарела')
  await expect(page.locator('.suggestion-row .idea-num')).toHaveText('№ 41')
})

test('filtering and empty results preserve the original list', async ({ page }) => {
  await server(page)
  await page.goto('/suggestions')
  await expect(page.getByRole('heading', { name: 'Единый чек-лист смены' })).toBeVisible()
  await expect(page.locator('.idea-num')).toHaveText('№ ППУ-0042')
  await page.getByRole('searchbox').fill('№ППУ-004')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await page.getByRole('searchbox').fill('ППУ-0042')
  await expect(page.locator('.idea-num')).toHaveText('№ ППУ-0042')
  await page.getByRole('searchbox').fill('не существует')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await page.getByRole('searchbox').fill('')
  await page.getByLabel('Статус предложения').selectOption('Implemented')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await page.getByLabel('Статус предложения').selectOption('Submitted')
  await expect(page.getByRole('heading', { name: 'Единый чек-лист смены' })).toBeVisible()
})

test('a numbered search is exact and a plain query also matches titles in queues', async ({
  page,
}) => {
  await server(page, { moderator: true })
  const data = ['41', '141', '0041'].map((registrationNumber, i) => ({
    id: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`,
    registrationNumber,
    title: i === 1 ? 'Пост № 41' : 'Обновление инструкции',
    status: 'Submitted',
    created: '2026-11-18T12:00:00Z',
  }))
  await page.route('**/api/Suggestions/', (route) => route.fulfill({ json: data }))
  await page.goto('/incoming')
  const search = page.getByRole('searchbox')
  await search.fill('41')
  await expect(page.locator('.idea-num')).toHaveText(['№ 41', '№ 141'])
  await search.fill('№ 41')
  await expect(page.locator('.idea-num')).toHaveText(['№ 41'])
  await search.fill('№0041')
  await expect(page.locator('.idea-num')).toHaveText(['№ 0041'])
})

test('an empty submit response without a confirmed submission cannot produce a receipt', async ({
  page,
}) => {
  await server(page, { empty: true })
  await page.route('**/api/Suggestions/*/submit', (route) => route.fulfill({ status: 204 }))
  await page.goto('/templates')
  await page.getByRole('button', { name: 'Предложить идею' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Название идеи').fill('Проверка отправки')
  await dialog.getByLabel('Какую проблему').fill('Теряем время')
  await dialog.getByLabel('Как предлагаете').fill('Создать чек-лист')
  await dialog.getByRole('button', { name: 'Отправить предложение' }).click()
  await expect(dialog.getByRole('alert')).toContainText('не соответствует согласованному формату')
  await expect(page.getByText(/Подача подтверждена/)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).first().click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(/Подача подтверждена/)).toHaveCount(0)
})

test('manager sees the assigned number and forwards the suggestion without a request body', async ({
  page,
}) => {
  const calls = await server(page, { manager: true })
  await page.goto('/')
  await expect(page.locator('.overview-panels .my-item')).toContainText('№ ППУ-0042')
  await page.goto('/suggestions')
  await page.getByRole('button', { name: 'Открыть:' }).click()
  await expect(page.getByLabel('Регистрационный номер')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toContainText('№ ППУ-0042')
  await page.getByLabel('Решение по предложению').selectOption('return')
  await expect(page.getByLabel('Причина возврата')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Подтвердить решение' })).toBeDisabled()
  await page.getByLabel('Решение по предложению').selectOption('approve')
  await page.getByRole('button', { name: 'Подтвердить решение' }).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await expect(page.locator('.suggestion-row .status')).toHaveText('На комиссии')
  await expect(page.locator('.suggestion-row .idea-num')).toHaveText('№ ППУ-0042')
  expect(calls.find((c) => c.path.endsWith('/approve'))).toMatchObject({
    method: 'POST',
    body: undefined,
  })
})

test('leader filters the report by first submission and recipient and retains filters across screens', async ({
  page,
}) => {
  await server(page, { manager: true })
  const requests: string[] = []
  const totals = { total: 4, approved: 3, implemented: 1, overdue: 1, supportCount: 12 }
  const item = {
    id: suggestionId,
    title: 'Единый чек-лист смены',
    registrationNumber: 'ППУ-0042',
    status: 'Implemented',
    submittedAt: '2026-11-18T23:59:59Z',
  } as const
  await page.route(/\/api\/Analytics(\?|$)/, (route) => {
    const url = new URL(route.request().url())
    requests.push(url.search)
    if (!url.searchParams.has('departmentId')) return route.fulfill({ json: emptyAnalytics })
    return route.fulfill({
      json: {
        ...emptyAnalytics,
        ...totals,
        resubmissions: 5,
        unknownSubmissionDateCount: 2,
        averageDecisionHours: 25.5,
        decisionSampleSize: 3,
        averageImplementationHours: 1.5,
        implementationSampleSize: 1,
        economicEffectAmount: 0,
        economicEffectSampleSize: 1,
        byDepartment: [{ departmentId, departmentName: 'Цех' + 'А'.repeat(120), ...totals }],
        byStatus: [
          { status: 'Submitted', count: 1 },
          { status: 'ApprovedPlanning', count: 2 },
          { status: 'Implemented', count: 1 },
        ],
        recent: [item],
        implementedItems: [item],
      } satisfies Analytics,
    })
  })
  await page.goto('/')
  await expect(page.getByText('Нет предложений по выбранным условиям')).toBeVisible()
  await page.getByLabel('Подача с').fill('2026-11-18')
  await page.getByLabel('Подача по').fill('2026-11-15')
  await expect(page.getByRole('alert')).toContainText('Дата начала')
  await page.getByLabel('Подача по').fill('2026-11-18')
  await page.getByLabel('Подразделение-получатель').selectOption(departmentId)
  const filters = `?from=2026-11-18&to=2026-11-18&departmentId=${departmentId}`
  await expect(page.locator('.report-note')).toContainText('2 идеи')
  expect(requests).toContain(filters)
  await expect(page.locator('.report-departments dd')).toHaveText(['4', '3', '1', '1', '12'])
  await expect(page.locator('.overview-panels .my-item')).toContainText('18 нояб')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('link', { name: /Эффективность/ }).click()
  await expect(page.locator('.report-stats strong')).toHaveText(['1', '25 %', '12', '5'])
  await expect(page.locator('.report-measures strong')).toHaveText([
    '1 дн. 1 ч 30 мин',
    '1 ч 30 мин',
    '0',
  ])
  expect(new URL(page.url()).search).toBe(filters)
  await page.getByRole('button', { name: /Открыть: Единый/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(new URL(page.url()).search).toBe(filters)
  await page.getByRole('button', { name: 'Сбросить' }).click()
  await expect(page.locator('.report-measures strong')).toHaveText(['—', '—', '—'])
  await expect(page.locator('.report-stats strong')).toHaveText(['0', '—', '0', '0'])
})

test('leader can retry analytics and browse implemented pages without losing the period', async ({
  page,
}) => {
  await server(page, { manager: true })
  let unavailable = true
  await page.route(/\/api\/Analytics(\?|$)/, (route) => {
    if (unavailable) return route.fulfill({ status: 500, json: {} })
    const next = new URL(route.request().url()).searchParams.get('implementedPage') === '2'
    const items = Array.from({ length: next ? 1 : 10 }, (_, i) => ({
      id: `22222222-2222-4222-8222-${String(i + 1).padStart(12, '0')}`,
      title: next ? 'Последняя идея' : `Идея ${i + 1}`,
      registrationNumber: null,
      status: 'Implemented' as const,
      submittedAt: '2026-11-20T10:00:00Z',
    }))
    return route.fulfill({
      json: {
        ...emptyAnalytics,
        total: 11,
        approved: 11,
        implemented: 11,
        implementedItems: items,
      },
    })
  })
  await page.goto('/effectiveness?from=2026-11-18')
  await expect(page.getByRole('alert')).toBeVisible()
  unavailable = false
  await page.getByRole('button', { name: 'Обновить' }).click()
  await expect(page.locator('.report-stats strong').first()).toHaveText('11')
  await page.getByRole('button', { name: 'Далее' }).click()
  await expect(page.getByText('Последняя идея')).toBeVisible()
  expect(new URL(page.url()).search).toBe('?from=2026-11-18&implementedPage=2')
  await page.getByLabel('Подача с').fill('2026-11-19')
  await expect(page.locator('.my-item')).toHaveCount(10)
  expect(new URL(page.url()).search).toBe('?from=2026-11-19')
})

test('employee has no management actions or analytics access', async ({ page }) => {
  const calls = await server(page)
  await page.goto('/departments')
  await expect(page.getByRole('heading', { name: 'Производство' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Добавить подразделение' })).toHaveCount(0)
  await page.goto('/analytics')
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/export')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('group', { name: 'Скачать предложения' })).toHaveCount(0)
  await page.goto('/effectiveness')
  await expect(page).toHaveURL(/\/$/)
  expect(calls.some((c) => c.path === '/api/Analytics')).toBe(false)
  await page.goto('/suggestions')
  await page.getByRole('button', { name: 'Открыть:' }).click()
  await expect(page.getByLabel('Решение по предложению')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).not.toBeVisible()
})

test('moderator has no decision form when the server denies moderation for a suggestion', async ({
  page,
}) => {
  await server(page, { moderator: true, allowedActions: [] })
  await page.goto('/incoming')
  await page.getByRole('button', { name: 'Единый чек-лист смены' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Подтвердить решение' })).toHaveCount(0)
})

test('manager creates a department and a template with real command shapes', async ({ page }) => {
  const calls = await server(page, { manager: true })
  await page.goto('/departments')
  await page.getByRole('button', { name: 'Добавить подразделение' }).click()
  await page.getByLabel('Название').fill('Логистика')
  await page.getByLabel('Количество сотрудников').fill('7')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  expect(calls.find((c) => c.path === '/api/Departments/' && c.method === 'POST')?.body).toEqual({
    name: 'Логистика',
    employeesCount: 7,
    headUserId: null,
  })
  await page.goto('/templates')
  await page.getByRole('button', { name: 'Создать шаблон' }).click()
  await page.getByLabel('Название').fill('Безопасность')
  await page.getByLabel('Объект улучшения').fill('Проходы')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  expect(
    calls.find((c) => c.path === '/api/Templates/' && c.method === 'POST')?.body,
  ).toMatchObject({ title: 'Безопасность', type: 'Template', departmentId: null })
})

test('unauthorized API response clears the session and redirects to login', async ({ page }) => {
  await server(page)
  await page.route('**/api/Suggestions/', (route) => route.fulfill({ status: 401, body: '{}' }))
  await page.goto('/suggestions')
  await expect(page).toHaveURL(/login/)
  await expect(page.getByRole('button', { name: 'Войти в IdeaHub' })).toBeVisible()
})

test('401 on a repeat profile check clears stale session data and permits a fresh login', async ({
  page,
}) => {
  await page.clock.install()
  await server(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Предложить идею' })).toBeVisible()
  await page.route('**/api/Users/me', (route) => route.fulfill({ status: 401, body: '{}' }))
  // A stale profile is revalidated by TanStack Query when the connection resumes.
  await page.clock.fastForward(65_000)
  const rejected = page.waitForResponse(
    (response) => response.url().endsWith('/api/Users/me') && response.status() === 401,
  )
  await page.evaluate(() => {
    window.dispatchEvent(new Event('offline'))
    window.dispatchEvent(new Event('online'))
  })
  await rejected
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('button', { name: 'Войти в IdeaHub' })).toBeVisible()
  await page.unroute('**/api/Users/me')
  await page.getByLabel('Рабочая почта').fill('test@company.ru')
  await page.getByLabel('Пароль', { exact: true }).fill('Correct123!')
  await page.getByRole('button', { name: 'Войти в IdeaHub' }).click()
  await expect(page.getByRole('button', { name: 'Предложить идею' })).toBeVisible()
})

test('invalid server enum shows a contract error', async ({ page }) => {
  await server(page)
  await page.route('**/api/Suggestions/', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([{ id: suggestionId, title: 'Unknown', status: 'MadeUp', created: '' }]),
    }),
  )
  await page.goto('/suggestions')
  await expect(page.getByRole('alert')).toContainText('не соответствует согласованному формату')
})

test('theme persists and pages fit the viewport', async ({ page }, testInfo) => {
  await server(page, { manager: true })
  await page.goto('/')
  await page.getByRole('button', { name: 'Включить тёмную тему' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Включить светлую тему' }).click()
  for (const path of [
    '/',
    '/suggestions',
    '/incoming',
    '/review',
    '/rework',
    '/processed',
    '/templates',
    '/departments',
    '/effectiveness',
    '/export',
    '/users',
    '/enterprise',
    '/form',
    '/company',
    '/settings',
  ]) {
    await page.goto(path)
    await expect(page.locator('.loading-state')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({
      path: testInfo.outputPath(`${path.replaceAll('/', '') || 'dashboard'}.png`),
      fullPage: true,
    })
  }
})

test('moderator has four queues and cannot access leader settings', async ({ page }, testInfo) => {
  const calls = await server(page, { moderator: true })
  await page.goto('/')
  await expect(page).toHaveURL(/incoming/)
  await expect(page.getByLabel('Модератор', { exact: true })).toBeVisible()
  await expect(page.locator('.sidebar .nav-btn')).toHaveCount(5)
  await expect(page.getByRole('link', { name: 'Мои предложения' })).toBeVisible()
  await page.getByRole('link', { name: /На доработке/ }).click()
  await expect(
    page.getByRole('heading', { name: 'В этом разделе пока нет предложений' }),
  ).toBeVisible()
  await page.goto('/settings')
  await expect(page).toHaveURL(/incoming/)
  await page.goto('/effectiveness')
  await expect(page).toHaveURL(/incoming/)
  expect(calls.some((c) => c.path === '/api/Analytics')).toBe(false)
  for (const path of ['/enterprise', '/company', '/form', '/export', '/analytics']) {
    await page.goto(path)
    await expect(page).toHaveURL(/incoming/)
  }
  expect(
    calls.some(
      (c) =>
        c.path.includes('Settings') &&
        (c.method !== 'GET' || c.path !== '/api/EnterpriseSettings/'),
    ),
  ).toBe(false)
  await page.screenshot({ path: testInfo.outputPath('moderator.png'), fullPage: true })
})

test('employee layout follows the template and has one support action per card', async ({
  page,
}, testInfo) => {
  const calls = await server(page)
  await page.goto('/')
  await expect(page.locator('.sidebar')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Мои предложения' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Поддержать/ })).toHaveCount(1)
  await page.getByRole('button', { name: /^Поддержать/ }).click()
  const supported = page.getByRole('button', { name: /^Отменить поддержку/ })
  await expect(supported).toHaveAttribute('aria-pressed', 'true')
  await supported.click()
  await expect(page.getByRole('button', { name: /^Поддержать/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await expect(
    page.getByRole('button', {
      name: /Оригинально|Просто и эффективно|Легко внедрить|Нравится результат/,
    }),
  ).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Безопасность' })).toBeVisible()
  await page.getByRole('button', { name: 'Безопасность' }).click()
  await expect(page.getByLabel('Объект улучшения')).toHaveValue('Безопасность')
  await expect(page.getByLabel('Шаблон', { exact: true })).toHaveValue(
    '77777777-7777-4777-8777-777777777777',
  )
  await page.getByRole('button', { name: 'Закрыть', exact: true }).last().click()
  expect(calls.filter((c) => c.path.endsWith('/support')).map((c) => c.method)).toEqual([
    'PUT',
    'DELETE',
  ])
  await page.screenshot({ path: testInfo.outputPath('employee.png'), fullPage: true })
})

test('queue filters survive reload and all matching rows are exported with selected columns', async ({
  page,
}) => {
  await server(page, { manager: true })
  const data = Array.from({ length: 23 }, (_, i) => ({
    id: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`,
    title: `Идея ${i}`,
    registrationNumber: String(100 + i),
    status: i === 22 ? 'Implemented' : 'Submitted',
    created: '2026-11-18T12:00:00Z',
  }))
  await page.route('**/api/Suggestions/', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  await page.goto('/incoming?q=Идея&size=10&page=2')
  await expect(page.locator('.suggestion-row')).toHaveCount(10)
  await expect(page.locator('.pagination-summary')).toContainText('11–20 из 22')
  await page.reload()
  await expect(page.locator('.pagination-summary')).toContainText('11–20 из 22')
  await page.getByRole('link', { name: 'Экспорт данных', exact: true }).click()
  await expect(page.getByLabel('Регистрационный номер', { exact: true })).toBeChecked()
  await expect(page.getByLabel('ID', { exact: true })).toBeChecked()
  await page.getByLabel('ID', { exact: true }).uncheck()
  await page.getByLabel('Дата', { exact: true }).uncheck()
  await expect(page.locator('.export-summary')).toContainText('22 предложения · 3 поля')
  async function download(format: string) {
    const pending = page.waitForEvent('download')
    await page.getByRole('button', { name: `Скачать ${format}`, exact: true }).click()
    const file = await pending
    const extension = format === 'Excel' ? 'xlsx' : format.toLowerCase()
    expect(file.suggestedFilename()).toMatch(/^ideahub-\d{4}-\d{2}-\d{2}\./)
    expect(file.suggestedFilename().endsWith('.' + extension)).toBe(true)
    return readFile(await file.path())
  }
  const csv = (await download('CSV')).toString('utf8')
  expect(csv.split('\r\n')).toHaveLength(23)
  expect(csv).toContain('"Регистрационный номер";"Название";"Статус"')
  expect(csv).toContain('"100";"Идея 0"')
  expect(csv).not.toContain('Идея 22')
  expect(csv).not.toContain('"ID"')
  const excel = await download('Excel')
  expect(excel.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
  expect(excel.includes(Buffer.from('xl/workbook.xml'))).toBe(true)
  expect(excel.includes(Buffer.from('xl/worksheets/sheet1.xml'))).toBe(true)
  const pdf = await download('PDF')
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  expect(pdf.subarray(-32).toString()).toContain('%%EOF')
})

test('leader exports all 15 fields in batches and in the original order', async ({ page }) => {
  await server(page, { manager: true })
  const data = Array.from({ length: 101 }, (_, i) => ({
    id: '22222222-2222-4222-8222-' + String(i).padStart(12, '0'),
    title: 'Идея ' + i,
    registrationNumber: String(100 + i),
    status: 'Implemented',
    created: '2026-03-31T22:30:00Z',
  }))
  const batches: string[][] = []
  await page.route('**/api/Suggestions/', (route) => route.fulfill({ json: data }))
  await page.route('**/api/Suggestions/export', (route) => {
    const { ids, fields } = route.request().postDataJSON() as { ids: string[]; fields: string[] }
    batches.push(ids)
    expect(fields).toEqual([
      'authorName',
      'departmentName',
      'improvementObject',
      'currentFlaws',
      'proposedSolution',
      'expectedEffect',
      'commissionNote',
      'economicEffectAmount',
      'history',
      'supportCount',
    ])
    return route.fulfill({
      json: ids.toReversed().map((id) => ({
        id,
        authorName: 'Анонимно',
        departmentName: 'Механика',
        improvementObject: 'Станок',
        currentFlaws: '=1+1',
        proposedSolution: 'Щиток ' + Number(id.slice(-3)),
        expectedResultBefore: 'Простой',
        expectedResultAfter: 'Без остановки',
        commissionNote: 'Согласовано',
        economicEffectAmount: id === data[0].id ? 0 : null,
        history: [
          {
            occurredAt: '2026-03-31T22:30:00Z',
            fromStatus: 'Draft',
            toStatus: 'Submitted',
            note: 'Принято',
          },
        ],
        supportCount: 0,
      })),
    })
  })
  await page.goto('/export')
  await page.getByRole('button', { name: 'Выбрать все поля' }).click()
  await expect(page.locator('.export-summary')).toContainText('101 предложение · 15 полей')
  await expect(page.getByLabel('Фактический результат')).toBeDisabled()
  await expect(page.getByLabel('Затраты')).toBeDisabled()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать CSV' }).click()
  const csv = await readFile(await (await pending).path(), 'utf8')
  expect(batches.map((batch) => batch.length)).toEqual([100, 1])
  const first = csv.split('\r\n')[1]
  expect(csv).toContain('Экономия / эффект, RUB')
  expect(first).toContain('"Анонимно";"Механика";"Станок";"\'=1+1";"Щиток 0"')
  expect(first).toContain('"До: Простой\nПосле: Без остановки";"Согласовано";"0"')
  expect(first).toContain('01.04.')
  expect(first).toContain('01:30 · из «Черновик» в «На проверке у модератора» — Принято";"0"')
  expect(csv).toContain('"Щиток 100"')
  expect(csv).not.toContain('Затраты')
  expect(csv).not.toContain('Фактический результат')
})

test('partial export requests only selected details and stops on a missing row', async ({
  page,
}) => {
  await server(page, { manager: true })
  let complete = false
  await page.route('**/api/Suggestions/export', (route) => {
    const { ids, fields } = route.request().postDataJSON() as { ids: string[]; fields: string[] }
    expect(fields).toEqual(['authorName'])
    return route.fulfill({
      json: complete ? ids.map((id) => ({ id, authorName: 'Анонимно' })) : [],
    })
  })
  await page.goto('/export')
  await page.getByRole('button', { name: 'Выбрать все поля' }).click()
  await page.getByRole('button', { name: 'Снять все отметки' }).click()
  await page.getByLabel('Автор', { exact: true }).check()
  const downloaded: string[] = []
  page.on('download', (file) => downloaded.push(file.suggestedFilename()))
  await page.getByRole('button', { name: 'Скачать CSV' }).click()
  await expect(page.getByRole('alert')).toContainText('Не удалось подготовить полный файл')
  expect(downloaded).toHaveLength(0)
  complete = true
  for (const format of ['CSV', 'Excel', 'PDF']) {
    const pending = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Скачать ' + format }).click()
    const file = await readFile(await (await pending).path())
    if (format === 'CSV') expect(file.toString('utf8').trim()).toMatch(/^"Автор"(\r\n"Анонимно")+$/)
    else expect(file.length).toBeGreaterThan(500)
  }
})

test('all export formats need matching rows and at least one selected field', async ({ page }) => {
  await server(page, { manager: true })
  await page.goto('/analytics?filtered=1&q=БезСовпадений')
  const actions = page.getByRole('group', { name: 'Скачать предложения' })
  await expect(
    page.getByText('По текущему фильтру предложений нет.', { exact: false }),
  ).toBeVisible()
  await expect(actions.locator('button:disabled')).toHaveCount(3)
  await page.getByLabel('Текущий фильтр раздела').uncheck()
  await expect(actions.locator('button:enabled')).toHaveCount(3)
  for (const label of ['ID', 'Регистрационный номер', 'Название', 'Статус', 'Дата'])
    await page.getByLabel(label, { exact: true }).uncheck()
  await expect(page.getByText('Выберите хотя бы одно поле для выгрузки.')).toBeVisible()
  await expect(actions.locator('button:disabled')).toHaveCount(3)
  await page.getByLabel('Название', { exact: true }).check()
  await expect(actions.locator('button:enabled')).toHaveCount(3)
})

test('exports with a date require the enterprise time zone and use it after retry', async ({
  page,
}) => {
  await server(page, { manager: true })
  let available = false
  await page.route('**/api/EnterpriseSettings/', (route) =>
    available
      ? route.fulfill({ json: { ...enterpriseFixture, timeZone: 'Asia/Vladivostok' } })
      : route.fulfill({ status: 503, json: {} }),
  )
  await page.route('**/api/Suggestions/', (route) =>
    route.fulfill({
      json: [
        {
          id: suggestionId,
          title: 'Проверка смены',
          registrationNumber: '41',
          status: 'Submitted',
          created: '2026-03-31T16:00:00Z',
        },
      ],
    }),
  )
  await page.goto('/export')
  const actions = page.getByRole('group', { name: 'Скачать предложения' })
  const date = page.getByLabel('Дата', { exact: true })
  const warning = page.getByText('Не удалось загрузить часовой пояс и валюту предприятия.', {
    exact: false,
  })
  await expect(warning).toBeVisible()
  await expect(actions.locator('button:disabled')).toHaveCount(3)
  await date.uncheck()
  await expect(warning).not.toBeVisible()
  await expect(actions.locator('button:enabled')).toHaveCount(3)
  for (const label of ['История', 'Экономия / эффект']) {
    const field = page.getByLabel(label, { exact: true })
    await field.check()
    await expect(actions.locator('button:disabled')).toHaveCount(3)
    await field.uncheck()
  }
  await date.check()
  await expect(actions.locator('button:disabled')).toHaveCount(3)
  available = true
  await page.getByRole('button', { name: 'Повторить загрузку настроек' }).click()
  await expect(actions.locator('button:enabled')).toHaveCount(3)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать CSV' }).click()
  const file = await pending
  expect(await readFile(await file.path(), 'utf8')).toContain('1 апреля 2026')
})

test('unfinished form text is restored in the same tab and never sent implicitly', async ({
  page,
}) => {
  const calls = await server(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Предложить идею', exact: false }).click()
  await page.getByLabel('Название идеи').fill('Незавершённая идея')
  await page.getByRole('button', { name: 'Закрыть', exact: true }).last().click()
  await page.reload()
  await page.getByRole('button', { name: 'Предложить идею', exact: false }).click()
  await expect(page.getByLabel('Название идеи')).toHaveValue('Незавершённая идея')
  await expect(page.getByLabel('Ожидаемый эффект', { exact: true })).toBeDisabled()
  expect(calls.some((c) => c.path === '/api/Suggestions/' && c.method === 'POST')).toBe(false)
})

test('leader saves and resets one enterprise section without overwriting the others', async ({
  page,
}) => {
  const calls = await server(page, { manager: true })
  await page.goto('/enterprise')
  await expect(page.locator('.sidebar a[href="/enterprise"]')).toHaveCount(1)
  await page.getByLabel('Полное название').fill('Завод тестовых данных')
  await page.getByLabel('Приветствие в кабинете').fill('Тестовое приветствие')
  await page.getByLabel('Валюта отчётов').selectOption('KZT')
  await page.getByLabel('Часовой пояс').selectOption('Asia/Omsk')
  await expect(page.locator('.brand-preview')).toContainText('Тестовое приветствие')
  await page.getByRole('button', { name: 'Сохранить сведения' }).click()
  await expect(page.getByRole('status')).toHaveText('Настройки сохранены.')
  await page.goto('/company')
  await expect(page.locator('.brand-preview')).toContainText('Завод тестовых данных')
  await page.getByLabel('Фирменный цвет').fill('#205d73')
  await page.getByLabel('Шрифт интерфейса').selectOption('system-ui')
  await page.locator('#company-logo').setInputFiles({
    name: 'logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg></svg>'),
  })
  await expect(page.getByRole('alert')).toContainText('PNG')
  await page.locator('#company-logo').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await expect(page.getByRole('button', { name: 'Убрать логотип' })).toBeVisible()
  await page.getByRole('button', { name: 'Сохранить оформление' }).click()
  await expect(page.getByRole('status')).toHaveText('Настройки сохранены.')
  await page.reload()
  await expect(page.getByLabel('Фирменный цвет')).toHaveValue('#205d73')
  await expect(page.getByLabel('Шрифт интерфейса')).toHaveValue('system-ui')
  await expect(page.locator('.brand-preview img')).toHaveAttribute(
    'src',
    /^data:image\/png;base64,/,
  )
  await page.goto('/form')
  await page.getByLabel('Как показывать поле').selectOption('hidden')
  await expect(page.locator('.preview-field')).toHaveCount(4)
  await page.getByRole('button', { name: /Проблема/ }).click()
  await page.getByLabel('Название для сотрудника').fill('Текущее состояние')
  await page.getByLabel('Подсказка поля').fill('Опишите рабочее место')
  await expect(
    page.locator('.preview-field').filter({ hasText: 'Текущее состояние' }),
  ).toContainText('Опишите рабочее место')
  await page.getByRole('button', { name: 'Сохранить настройки' }).click()
  await expect(page.getByRole('status')).toHaveText('Настройки сохранены.')
  await page.reload()
  await expect(page.getByLabel('Как показывать поле')).toHaveValue('hidden')
  await page.getByRole('button', { name: 'Сбросить раздел' }).click()
  await expect(page.locator('.preview-field')).toHaveCount(5)
  await page.getByRole('button', { name: 'Сохранить настройки' }).click()
  await expect(page.getByRole('status')).toHaveText('Настройки сохранены.')
  const writes = calls.filter((c) => c.method === 'PUT')
  expect(writes).toHaveLength(4)
  expect(writes.at(-1)?.body).toMatchObject({
    companyName: 'Завод тестовых данных',
    welcomeText: 'Тестовое приветствие',
    brandColor: '#205d73',
    timeZone: 'Asia/Omsk',
    currency: 'KZT',
    objectMode: 'required',
    fields: enterpriseFixture.fields,
  })
})

test('enterprise edit keeps the draft on conflict and requires a fresh version', async ({
  page,
}) => {
  await server(page, { manager: true })
  let stale = false
  await page.route('**/api/EnterpriseSettings/', (route) => {
    if (route.request().method() === 'PUT') {
      stale = true
      return route.fulfill({ status: 409, json: { detail: 'Версия устарела.' } })
    }
    if (stale)
      return route.fulfill({
        json: { ...enterpriseFixture, shortName: 'Новое значение', version: departmentId },
      })
    return route.fallback()
  })
  await page.goto('/enterprise')
  const name = page.getByLabel('Краткое название')
  await name.fill('Мой вариант')
  const save = page.getByRole('button', { name: 'Сохранить сведения' })
  await save.click()
  await expect(page.getByRole('alert')).toContainText('Настройки изменились')
  await expect(save).toBeDisabled()
  await expect(name).toHaveValue('Мой вариант')
  await page.getByRole('button', { name: 'Загрузить актуальные настройки' }).click()
  await expect(name).toHaveValue('Новое значение')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('leader saves service settings and sees employee directory', async ({ page }) => {
  const calls = await server(page, { manager: true })
  await page.goto('/settings')
  await page.getByRole('checkbox', { name: 'Анонимная подача' }).check()
  await page.getByRole('button', { name: 'Сохранить настройки' }).click()
  await expect(page.getByRole('status')).toHaveText('Настройки сохранены.')
  await page.reload()
  await expect(page.getByRole('checkbox', { name: 'Анонимная подача' })).toBeChecked()
  await page.goto('/users')
  await page.getByRole('searchbox', { name: 'Поиск пользователей' }).fill('Сотрудник')
  await page.getByRole('combobox', { name: 'Роль пользователя' }).selectOption('User')
  await expect(page.getByText('employee@localhost')).toBeVisible()
  expect(calls.filter((c) => c.method !== 'GET').map((c) => c.path)).toEqual([
    '/api/ServiceSettings/',
  ])
})

test('moderator rejects an idea from the commission queue with a reason and version', async ({
  page,
}) => {
  const calls = await server(page, { moderator: true })
  await page.goto('/incoming')
  await page.getByRole('button', { name: 'Единый чек-лист смены' }).click()
  await expect(page.getByRole('dialog')).toContainText('№ ППУ-0042')
  await page.getByRole('button', { name: 'Подтвердить решение' }).click()
  await page.getByRole('link', { name: /На рассмотрении/ }).click()
  await page.getByRole('button', { name: 'Единый чек-лист смены' }).click()
  await expect(page.getByLabel('Комментарий к решению')).toBeVisible()
  await page.getByLabel('Решение по предложению').selectOption('reject')
  await page.getByLabel('Причина отклонения').fill('Решение уже внедрено')
  await page.getByRole('button', { name: 'Подтвердить решение' }).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  expect(calls.find((c) => c.path.endsWith('/commission/reject'))?.body).toEqual({
    version: version(2),
    note: 'Решение уже внедрено',
  })
})

test('notifications show the three latest and return to the expanded list after closing a card', async ({
  page,
}) => {
  await server(page, {
    notifications: [5, 4, 3, 2, 1].map((day) => ({
      id: `66666666-6666-4666-8666-00000000000${day}`,
      suggestionId,
      registrationNumber: '№ ППУ-0042',
      title: `Идея ${day}`,
      status: 'Submitted',
      occurredAt: `2026-11-0${day}T09:00:00Z`,
    })),
  })
  await page.goto('/')
  const shortcut = page.getByRole('link', { name: 'Уведомления', exact: true })
  await expect(shortcut.locator('use')).toHaveAttribute('href', '/ideahub-icons.svg#bell')
  await shortcut.click()
  await expect(page).toHaveURL(/#notifications$/)

  const section = page.getByRole('region', { name: 'Уведомления' })
  const items = section.getByRole('link')
  await expect(items).toHaveCount(3)
  await expect(items).toHaveText([/^Идея 5/, /^Идея 4/, /^Идея 3/])
  await expect(items.first()).toContainText('№ ППУ-0042')
  const expand = section.getByRole('button', { name: 'Показать ещё уведомления' })
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  await expand.click()
  await expect(items).toHaveCount(5)
  const cardLink = section.getByRole('link', { name: /^Идея 1/ })
  // Measure after the fonts have settled and the entire link is clear of the sticky header.
  await page.evaluate(() => document.fonts.ready)
  await cardLink.evaluate((link) => link.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const scrollBefore = await page.evaluate(() => window.scrollY)
  await cardLink.click()
  const card = page.getByRole('dialog')
  await expect(card.getByRole('heading', { name: 'Единый чек-лист смены' })).toBeVisible()
  await card.getByRole('button', { name: 'Закрыть' }).click()

  await expect(page).toHaveURL(/#notifications$/)
  await expect(items).toHaveCount(5)
  await expect
    .poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore))
    .toBeLessThanOrEqual(1)
  const collapse = section.getByRole('button', { name: 'Свернуть уведомления' })
  await expect(collapse).toHaveAttribute('aria-expanded', 'true')
  await collapse.click()
  await expect(items).toHaveCount(3)
})

test('dragging a selection from the title to the backdrop keeps the idea form open', async ({
  page,
}) => {
  await server(page)
  await page.goto('/')
  await page.getByRole('button', { name: /Предложить идею/ }).click()
  const form = page.getByRole('dialog')
  const title = form.getByLabel('Название идеи')
  await title.fill('Предложение об улучшении передачи смены')
  const inputBounds = (await title.boundingBox())!
  const formBounds = (await form.boundingBox())!
  const y = inputBounds.y + inputBounds.height / 2
  const backdropX = formBounds.x / 2
  await page.mouse.move(inputBounds.x + inputBounds.width - 8, y)
  await page.mouse.down()
  await page.mouse.move(backdropX, y, { steps: 10 })
  await page.mouse.up()

  await expect(form).toBeVisible()
  await expect(title).toHaveValue('Предложение об улучшении передачи смены')
  expect(
    await title.evaluate((input: HTMLInputElement) => input.selectionStart !== input.selectionEnd),
  ).toBe(true)
  await page.mouse.click(backdropX, y)
  await expect(form).not.toBeVisible()
})
