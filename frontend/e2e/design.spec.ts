import { test, expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { contrastRatio } from '../src/shared/lib/colors.ts'
import { enterpriseFixture } from './enterpriseFixture.ts'

async function checkContrast(locator: Locator) {
  const colors = await locator.evaluateAll((elements) =>
    elements
      .filter((element) => element.getBoundingClientRect().width > 0)
      .map((element) => {
        const style = getComputedStyle(element)
        let parent: Element | null = element
        let background = 'rgb(255, 255, 255)'
        while (parent) {
          const color = getComputedStyle(parent).backgroundColor
          if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') {
            background = color
            break
          }
          parent = parent.parentElement
        }
        return {
          text: element.textContent?.trim().slice(0, 70),
          foreground: style.color,
          background,
        }
      }),
  )
  const hex = (color: string) =>
    '#' +
    color
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map((channel) => Math.round(Number(channel)).toString(16).padStart(2, '0'))
      .join('')
  for (const color of colors)
    expect(
      contrastRatio(hex(color.foreground), hex(color.background)),
      JSON.stringify(color),
    ).toBeGreaterThanOrEqual(4.5)
}
async function app(page: Page, leader = false) {
  let settings = enterpriseFixture
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/api/EnterpriseSettings/public') {
        const { companyName, shortName, systemName, brandColor, textColor, fontFamily, logo } =
          settings
        return route.fulfill({
          json: { companyName, shortName, systemName, brandColor, textColor, fontFamily, logo },
        })
      }
      if (path === '/api/EnterpriseSettings/') {
        if (route.request().method() === 'PUT') {
          settings = { ...route.request().postDataJSON(), version: crypto.randomUUID() }
        }
        return route.fulfill({ json: settings })
      }
      if (path === '/api/Suggestions/search')
        return route.fulfill({
          json: { items: [], totalCount: 0, pageNumber: 1, pageSize: 20 },
        })
      const data =
        path === '/api/Users/me'
          ? {
              id: 'design-user',
              email: 'design@example.test',
              fullName: 'Анна Иванова',
              position: '',
              departmentId: null,
              roles: leader ? ['AdminL1'] : [],
            }
          : path === '/api/Templates/'
            ? [
                'Модернизация',
                'Сокращение времени',
                'Безопасность',
                'Качество',
                'Экономия ресурсов',
                'Другое',
                'Особый шаблон',
              ].map((title, index) => ({
                id: `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`,
                type: 'Template',
                departmentId: null,
                improvementObject: 'Процесс',
                title,
                problemHint: '',
                solutionHint: '',
                isActive: true,
              }))
            : path === '/api/Suggestions/'
              ? [
                  'Draft',
                  'Submitted',
                  'ReturnedByManager',
                  'InCommission',
                  'RevisionRequired',
                  'Rejected',
                  'ApprovedPlanning',
                  'InImplementation',
                  'Implemented',
                ].map((status, i) => ({
                  id: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`,
                  title: `Предложение ${i}`,
                  registrationNumber: status === 'Draft' ? null : String(i),
                  status,
                  created: '2026-11-23T10:00:00Z',
                }))
              : []
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
    },
  )
}
for (const theme of ['light', 'dark'] as const) {
  test(`standalone reference keeps icons and text visible in ${theme}`, async ({
    page,
  }, testInfo) => {
    await page.goto(pathToFileURL(resolve('../docs/design/ideahub.html')).href, {
      waitUntil: 'domcontentloaded',
    })
    await page.evaluate(`demoLogin('employee');applyTheme('${theme}')`)
    const icons = page.locator('.template .emoji .ui-icon')
    await expect(icons).toHaveCount(6)
    const shapes = await icons
      .locator('use')
      .evaluateAll((elements) => elements.map((e) => e.getAttribute('href')))
    expect(new Set(shapes).size).toBe(6)
    expect(
      await icons.evaluateAll((elements) =>
        elements.every((e) => (e as SVGGraphicsElement).getBBox().width > 0),
      ),
    ).toBe(true)
    for (const status of await page.locator('.idea .status').all()) {
      await expect(status.locator('.ui-icon')).toHaveCount(1)
      expect(await status.evaluate((e) => getComputedStyle(e, '::before').content)).toBe('none')
    }
    await checkContrast(
      page.locator(
        '.template .emoji,.template b,.template span:not(.arrow),.idea p,.idea-author,.idea .status,.empty',
      ),
    )
    await page
      .locator('.template-grid')
      .screenshot({ path: testInfo.outputPath(`reference-templates-${theme}.png`) })
    await page
      .locator('#employeeBoard')
      .screenshot({ path: testInfo.outputPath(`reference-ideas-${theme}.png`) })
    await page.evaluate(`demoLogin('chief');goAdmin('company');applyTheme('${theme}')`)
    for (const color of ['#f3f6ec', '#ffff00', '#000000', '#0000ff', '#39775b']) {
      await page.evaluate(`brandColor='${color}';applyBrand();updateBrandPreview()`)
      await checkContrast(
        page.locator(
          '.btn-primary,.nav-btn.active,.avatar,.brandmark,.dark-preview b,.brand-preview p',
        ),
      )
    }
  })
  test(`application shares readable template and status icons in ${theme}`, async ({
    page,
  }, testInfo) => {
    await app(page)
    await page.addInitScript((theme) => localStorage.setItem('ideahub-theme', theme), theme)
    await page.goto('/')
    await expect(page.locator('.template .ui-icon')).toHaveCount(7)
    await expect
      .poll(() =>
        page
          .locator('.template .ui-icon')
          .evaluateAll((elements) =>
            elements.every((e) => (e as SVGGraphicsElement).getBBox().width > 0),
          ),
      )
      .toBe(true)
    expect(await page.locator('.template .ui-icon use').last().getAttribute('href')).toContain(
      '#file',
    )
    for (const status of await page.locator('.idea .status').all()) {
      await expect(status.locator('.ui-icon')).toHaveCount(1)
      expect(await status.evaluate((e) => getComputedStyle(e, '::before').content)).toBe('none')
    }
    await checkContrast(
      page.locator(
        '.template .emoji,.template b,.template span:not(.arrow),.idea-author,.idea .status,.availability-note,.empty p',
      ),
    )
    await page
      .locator('.template-grid')
      .first()
      .screenshot({ path: testInfo.outputPath(`app-templates-${theme}.png`) })
  })
}

test('branding preview stays readable for pale and dark colors and a white image', async ({
  page,
}) => {
  await app(page, true)
  await page.goto('/company')
  await page.locator('#company-pattern').setInputFiles({
    name: 'white.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6iVAAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await expect(page.locator('.brand-preview .welcome-pattern')).toBeVisible()
  for (const color of ['#f3f6ec', '#ffff00', '#000000', '#0000ff']) {
    await page.locator('#company-color').fill(color)
    await checkContrast(
      page.locator(
        '.brand-preview .welcome-copy,.brand-preview .welcome p,.brand-preview .brandmark,.brand-preview .btn-primary',
      ),
    )
  }
})

test('enterprise and styling previews switch independently of the app theme and replace the wordmark', async ({
  page,
}) => {
  await app(page, true)
  await page.addInitScript(() => localStorage.setItem('ideahub-theme', 'light'))
  await page.goto('/enterprise')
  const preview = page.locator('.brand-preview')
  const viewer = page.getByRole('region', { name: 'Предпросмотр' })
  await page.getByLabel('Краткое название').fill('Контур')
  await expect(page.locator('.topbar .brand')).not.toContainText('Контур')
  for (const path of ['/enterprise', '/company']) {
    if (path === '/company') await page.goto(path)
    await expect(preview.locator('.brand > span')).toHaveText('Контур')
    await viewer.getByRole('button', { name: 'Тёмная тема предпросмотра' }).click()
    await expect(preview).toHaveAttribute('data-preview-theme', 'dark')
    await expect(preview).toHaveCSS('background-color', 'rgb(16, 23, 19)')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    for (const [screen, content] of [
      ['Вход', 'Войти в IdeaHub'],
      ['Форма', 'Название идеи'],
      ['Кабинет', 'Добрый день, Анна!'],
    ]) {
      await viewer.getByRole('button', { name: screen, exact: true }).click()
      await expect(preview).toContainText(content)
      await expect(preview.locator('.brand > span')).toHaveText('Контур')
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true)
    }
    await viewer.getByRole('button', { name: 'Светлая тема предпросмотра' }).click()
    if (path === '/enterprise') {
      await page.getByRole('button', { name: 'Сохранить сведения' }).click()
      await expect(page.locator('.topbar .brand > span')).toHaveText('Контур')
      await expect(page.locator('.topbar .brand > span')).toHaveCSS('font-weight', '800')
      await expect(page.locator('.topbar .company-label')).toHaveCount(0)
    }
  }
})

for (const theme of ['light', 'dark']) {
  test(`preview and saved sign-in and proposal fields share their colors in ${theme}`, async ({
    page,
  }) => {
    await app(page, true)
    await page.addInitScript((theme) => localStorage.setItem('ideahub-theme', theme), theme)
    await page.goto('/company')
    await page.getByLabel('Фирменный цвет').fill('#1054a8')
    await page.getByLabel('Цвет текста', { exact: true }).fill('#442255')
    await page.getByRole('button', { name: 'Вход', exact: true }).click()
    const background = await page
      .locator('.preview-login-art')
      .evaluate((el) => getComputedStyle(el).backgroundColor)
    const label = await page
      .locator('.preview-field strong')
      .first()
      .evaluate((el) => getComputedStyle(el).color)
    await page.getByRole('button', { name: 'Форма', exact: true }).click()
    await expect(page.locator('.preview-field strong').first()).toHaveCSS('color', label)
    await page.getByRole('button', { name: 'Сохранить оформление' }).click()
    await expect(page.getByRole('status')).toHaveText('Настройки сохранены.')
    await page.route('**/api/Users/me', (route) =>
      route.fulfill({
        json: {
          id: 'employee',
          email: 'example@example.test',
          fullName: 'Тест Анна',
          position: '',
          departmentId: null,
          roles: [],
        },
      }),
    )
    await page.goto('/')
    await page.getByRole('button', { name: 'Предложить идею' }).click()
    await expect(page.locator('label[for="idea-title"]')).toHaveCSS('color', label)
    await page.route('**/api/Users/me', (route) => route.fulfill({ status: 401, json: {} }))
    await page.goto('/login')
    await expect(page.locator('label[for="email"]')).toHaveCSS('color', label)
    await expect(page.locator('.login-art')).toHaveCSS('background-color', background)
  })
}

test('the preview isolates a custom typeface and colors until saving, then supports removal', async ({
  page,
}) => {
  await app(page, true)
  await page.addInitScript(() => localStorage.setItem('ideahub-theme', 'light'))
  await page.goto('/company')
  const preview = page.locator('.brand-preview')
  const header = page.locator('.topbar .brand')
  const save = page.getByRole('button', { name: 'Сохранить оформление' })
  await page.getByLabel('Фирменный цвет').fill('#1054a8')
  await page.getByLabel('Цвет текста', { exact: true }).fill('#442255')
  await expect(preview.locator('.brand')).toHaveCSS('color', 'rgb(68, 34, 85)')
  await expect(preview.locator('.welcome')).toHaveCSS('background-color', 'rgb(16, 84, 168)')
  await expect(preview.locator('.welcome .btn-primary')).toHaveCSS('color', 'rgb(68, 34, 85)')
  await page
    .locator('#company-font-file')
    .setInputFiles({ name: 'invalid.ttf', mimeType: 'font/ttf', buffer: Buffer.from('abc') })
  await expect(page.getByRole('alert')).toContainText('шрифт')
  const { default: fonts } = await import('pdfmake/build/vfs_fonts.js')
  const roboto = fonts['Roboto-Regular.ttf']
  const bytes = typeof roboto === 'string' ? roboto : roboto.data
  await page.locator('#company-font-file').setInputFiles({
    name: 'Roboto.ttf',
    mimeType: 'font/ttf',
    buffer: typeof bytes === 'string' ? Buffer.from(bytes, 'base64') : Buffer.from(bytes),
  })
  const font = page.getByLabel('Шрифт интерфейса')
  await expect(font).toHaveValue('custom')
  await expect(preview).toHaveCSS('font-family', /EnterprisePreviewFont/)
  await expect(header).not.toHaveCSS('font-family', /Enterprise/)
  await font.selectOption('system-ui')
  await expect(preview).toHaveCSS('font-family', /system-ui/)
  await font.selectOption({ label: 'Roboto.ttf' })
  await save.click()
  await expect(header).toHaveCSS('font-family', /EnterpriseFont/)
  await page.reload()
  await expect(font).toHaveValue('custom')
  await expect(header).toHaveCSS('color', 'rgb(68, 34, 85)')
  await expect(header.locator('.brandmark')).toHaveCSS('background-color', 'rgb(16, 84, 168)')
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(document.fonts).some(
          (face) => face.family === 'EnterpriseFont' && face.status === 'loaded',
        ),
      ),
    )
    .toBe(true)
  await page.getByRole('button', { name: 'Удалить шрифт' }).click()
  await expect(font).toHaveValue('Manrope')
  await expect(header).toHaveCSS('font-family', /EnterpriseFont/)
  await page.getByRole('button', { name: 'Стандартный стиль' }).click()
  await expect(preview.locator('.welcome')).toHaveCSS('background-image', /linear-gradient/)
  await save.click()
  await expect(header).toHaveCSS('font-family', /Manrope/)
  await expect(header).toHaveCSS('color', 'rgb(23, 35, 29)')
})
