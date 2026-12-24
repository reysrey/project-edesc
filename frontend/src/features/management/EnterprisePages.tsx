import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { ApiError } from '../../shared/api/client'
import {
  currencies,
  defaultEnterpriseSettings as defaults,
  formDefaults,
  formFields,
  timeZones,
  useEnterpriseSettings,
  useSaveEnterpriseSettings,
  type EnterpriseSettings,
  type FormField,
} from '../../shared/api/enterprise'
import { Brand, BrandSurface } from '../../app/Theme'
import { Welcome } from '../suggestions/Welcome'
import { ErrorMessage, Loading, PageHead } from '../../shared/ui/Feedback'
import './enterprise.css'

const sections = {
  enterprise: {
    title: 'Предприятие',
    subtitle: 'Название, приветствие и контакты для сотрудников.',
    save: 'Сохранить сведения',
    reset: {
      companyName: defaults.companyName,
      shortName: defaults.shortName,
      systemName: defaults.systemName,
      welcomeText: defaults.welcomeText,
      supportContact: defaults.supportContact,
      supportEmail: defaults.supportEmail,
      timeZone: defaults.timeZone,
      currency: defaults.currency,
    },
  },
  company: {
    title: 'Оформление предприятия',
    subtitle: 'Выберите стиль страницы входа и кабинетов всех сотрудников.',
    save: 'Сохранить оформление',
    reset: {
      brandColor: defaults.brandColor,
      textColor: null,
      fontFamily: defaults.fontFamily,
      customFont: null,
      customFontName: null,
      logo: null,
      pattern: null,
    },
  },
  form: {
    title: 'Настройка формы',
    subtitle: 'Поля и подсказки при создании и доработке предложения.',
    save: 'Сохранить настройки',
    reset: {
      fields: defaults.fields,
      formHint: defaults.formHint,
      objectMode: defaults.objectMode,
    },
  },
}
type Section = keyof typeof sections
type FileKey = 'logo' | 'pattern' | 'customFont'
type EditorProps = {
  form: EnterpriseSettings
  update: (changes: Partial<EnterpriseSettings>) => void
}

export function CompanyPage() {
  return <SettingsPage section="company" />
}
export function EnterprisePage() {
  return <SettingsPage section="enterprise" />
}
export function FormSettingsPage() {
  return <SettingsPage section="form" />
}

function SettingsPage({ section }: { section: Section }) {
  const settings = useEnterpriseSettings()
  const { title, subtitle } = sections[section]
  return (
    <>
      <PageHead title={title} subtitle={subtitle} />
      {settings.isPending ? (
        <Loading />
      ) : settings.data ? (
        <SettingsEditor
          section={section}
          initial={settings.data}
          reload={async () => (await settings.refetch({ throwOnError: true })).data!}
        />
      ) : (
        <>
          <ErrorMessage error={settings.error} />
          <button className="btn btn-line" onClick={() => void settings.refetch()}>
            Повторить загрузку
          </button>
        </>
      )}
    </>
  )
}

function SettingsEditor({
  section,
  initial,
  reload,
}: {
  section: Section
  initial: EnterpriseSettings
  reload: () => Promise<EnterpriseSettings>
}) {
  const [draft, setDraft] = useState<EnterpriseSettings>()
  const form = draft ?? initial
  const save = useSaveEnterpriseSettings()
  const refresh = useMutation({
    mutationFn: reload,
    onSuccess: () => {
      setDraft(undefined)
      save.reset()
    },
  })
  const upload = useMutation({
    mutationFn: async ({
      file,
      key,
    }: {
      file: File
      key: FileKey
    }): Promise<Partial<EnterpriseSettings>> =>
      key === 'customFont' ? readFont(file) : { [key]: await readImage(file) },
    onSuccess: (changes) => update(changes),
  })
  const busy = save.isPending || refresh.isPending || upload.isPending
  const conflict =
    form.version !== initial.version ||
    (save.error instanceof ApiError && save.error.status === 409)
  function update(changes: Partial<EnterpriseSettings>) {
    setDraft({ ...form, ...changes })
    if (!conflict) save.reset()
    if (upload.isError) upload.reset()
  }
  const editorProps = { form, update }
  return (
    <div className="two-col enterprise-settings">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !conflict && draft)
            save.mutate(draft, { onSuccess: () => setDraft(undefined) })
        }}
      >
        <fieldset disabled={busy}>
          {section === 'enterprise' ? (
            <Information {...editorProps} />
          ) : section === 'form' ? (
            <Fields {...editorProps} />
          ) : (
            <Branding {...editorProps} onFile={(file, key) => upload.mutate({ file, key })} />
          )}
          {upload.isPending && <p role="status">Проверяем файл…</p>}
          {save.isSuccess && form.version === save.data.version && (
            <p className="success-message" role="status">
              Настройки сохранены.
            </p>
          )}
          {conflict && (
            <>
              <p role="alert" className="error-message">
                Настройки изменились. Загрузите актуальные значения, чтобы заменить несохранённые
                правки.
              </p>
              <button type="button" className="btn btn-line" onClick={() => refresh.mutate()}>
                Загрузить актуальные настройки
              </button>
            </>
          )}
          <ErrorMessage error={upload.error ?? refresh.error ?? (conflict ? null : save.error)} />
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-line"
              onClick={() => update(sections[section].reset)}
            >
              {section === 'company' ? 'Стандартный стиль' : 'Сбросить раздел'}
            </button>
            <button className="btn btn-primary" disabled={conflict || !draft}>
              {save.isPending ? 'Сохраняем…' : sections[section].save}
            </button>
          </div>
        </fieldset>
      </form>
      {section === 'form' ? (
        <FormPreview form={form} />
      ) : (
        <BrandPreview form={form} showRegion={section === 'enterprise'} />
      )}
    </div>
  )
}

function Information({ form, update }: EditorProps) {
  const text = (
    key: 'companyName' | 'shortName' | 'systemName' | 'supportContact' | 'supportEmail',
    label: string,
    maxLength: number,
  ) => (
    <div className="field">
      <label htmlFor={key}>{label}</label>
      <input
        id={key}
        type={key === 'supportEmail' ? 'email' : 'text'}
        maxLength={maxLength}
        value={form[key]}
        onChange={(e) => update({ [key]: e.target.value })}
        required={key === 'systemName'}
        pattern={key === 'systemName' ? '.*\\S.*' : undefined}
      />
    </div>
  )
  return (
    <>
      <h2>Сведения о предприятии</h2>
      <p>Названия предприятия и системы видны до входа.</p>
      {text('companyName', 'Полное название', 100)}
      <div className="enterprise-pair">
        {text('shortName', 'Краткое название', 42)}
        {text('systemName', 'Название системы', 32)}
      </div>
      <p>В шапке показывается краткое название. Если его нет, используется название системы.</p>
      <div className="field">
        <label htmlFor="welcome">Приветствие в кабинете</label>
        <textarea
          id="welcome"
          rows={2}
          placeholder="Ваши наблюдения могут сделать работу предприятия лучше."
          maxLength={135}
          value={form.welcomeText}
          onChange={(e) => update({ welcomeText: e.target.value })}
        />
      </div>
      <div className="enterprise-pair">
        {text('supportContact', 'Служба поддержки', 64)}
        {text('supportEmail', 'Почта поддержки', 100)}
      </div>
      <div className="enterprise-pair">
        <div className="field">
          <label htmlFor="time-zone">Часовой пояс</label>
          <select
            id="time-zone"
            value={form.timeZone}
            onChange={(e) => update({ timeZone: e.target.value as EnterpriseSettings['timeZone'] })}
          >
            {Object.entries(timeZones).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="currency">Валюта отчётов</label>
          <select
            id="currency"
            value={form.currency}
            onChange={(e) => update({ currency: e.target.value as EnterpriseSettings['currency'] })}
          >
            {currencies.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </div>
      </div>
      <small>При смене валюты суммы не пересчитываются.</small>
    </>
  )
}

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

async function readFont(file: File): Promise<Partial<EnterpriseSettings>> {
  const name = file.name.trim()
  const extension = name.match(/\.(woff2|ttf|otf)$/i)?.[1].toLowerCase()
  if (!extension || !file.size || file.size > 1024 * 1024)
    throw new Error('Выберите WOFF2, TTF или OTF размером до 1 МиБ.')
  if (name.length > 80 || /[\\/:\p{Cc}]/u.test(name))
    throw new Error('Укажите имя файла до 80 символов без пути и управляющих символов.')
  try {
    const bytes = await file.arrayBuffer()
    const signature = new DataView(bytes).getUint32(0)
    const expected =
      extension === 'woff2' ? 0x774f4632 : extension === 'otf' ? 0x4f54544f : 0x00010000
    if (
      signature !== expected ||
      (extension === 'woff2' && new DataView(bytes).getUint32(16) > 8 * 1024 * 1024)
    )
      throw new Error()
    await new FontFace('EnterpriseUpload', bytes).load()
    return {
      customFont: await dataUrl(new Blob([bytes], { type: 'font/' + extension })),
      customFontName: name,
      fontFamily: 'custom',
    }
  } catch {
    throw new Error('Не удалось прочитать шрифт. Проверьте формат и целостность файла.')
  }
}

async function readImage(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024)
    throw new Error('Выберите PNG, JPEG или WebP размером до 2 МиБ.')
  try {
    const url = await dataUrl(file)
    const image = new Image()
    image.src = url
    await image.decode()
    if (image.naturalWidth * image.naturalHeight > 25000000) throw new Error()
    return url
  } catch {
    throw new Error('Не удалось прочитать изображение. Выберите другой файл до 25 Мп.')
  }
}

function Branding({
  form,
  update,
  onFile,
}: EditorProps & { onFile: (file: File, key: FileKey) => void }) {
  function upload(key: 'logo' | 'pattern', title: string, remove: string) {
    return (
      <div className="field settings-hint">
        <label htmlFor={'company-' + key}>{title}</label>
        <input
          type="file"
          id={'company-' + key}
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) onFile(file, key)
          }}
        />
        {form[key] && (
          <button type="button" className="link-button" onClick={() => update({ [key]: null })}>
            {remove}
          </button>
        )}
      </div>
    )
  }
  return (
    <>
      <h2>Фирменный стиль</h2>
      <Link to="/enterprise" className="text-link">
        Изменить название предприятия
      </Link>
      <div className="enterprise-pair settings-hint">
        <div className="field">
          <label htmlFor="company-color">Фирменный цвет</label>
          <input
            id="company-color"
            type="color"
            value={form.brandColor}
            onChange={(e) => update({ brandColor: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="company-text-color">Цвет текста</label>
          <input
            id="company-text-color"
            type="color"
            value={form.textColor ?? '#17231d'}
            onChange={(e) => update({ textColor: e.target.value })}
          />
          {form.textColor && (
            <button
              type="button"
              className="link-button"
              onClick={() => update({ textColor: null })}
            >
              Вернуть автоцвет
            </button>
          )}
        </div>
      </div>
      <small>
        Цвет основного текста подстраивается под фон каждой темы для читаемости. На кнопках и
        баннере цвет надписей выбирается автоматически.
      </small>
      <div className="enterprise-pair settings-hint">
        <div className="field">
          <label htmlFor="company-font">Шрифт интерфейса</label>
          <select
            id="company-font"
            value={form.fontFamily}
            onChange={(e) =>
              update({ fontFamily: e.target.value as EnterpriseSettings['fontFamily'] })
            }
          >
            <option value="Manrope">Manrope</option>
            <option value="system-ui">Системный</option>
            {form.customFont && <option value="custom">{form.customFontName}</option>}
          </select>
        </div>
        <div className="field">
          <label htmlFor="company-font-file">
            {form.customFont ? 'Заменить шрифт' : 'Загрузить шрифт'}
          </label>
          <input
            id="company-font-file"
            type="file"
            accept=".woff2,.ttf,.otf"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) onFile(file, 'customFont')
            }}
          />
          {form.customFont && (
            <button
              type="button"
              className="link-button"
              onClick={() =>
                update({
                  customFont: null,
                  customFontName: null,
                  fontFamily: form.fontFamily === 'custom' ? defaults.fontFamily : form.fontFamily,
                })
              }
            >
              Удалить шрифт
            </button>
          )}
        </div>
      </div>
      <small>
        Один файл WOFF2, TTF или OTF до 1 МиБ. Выбранный шрифт и имя файла доступны до входа.
        Используйте шрифт с кириллицей и правом на размещение в интернете.
      </small>
      <h3 className="settings-hint">Изображения</h3>
      <small>
        Статичные PNG, JPEG или WebP до 2 МиБ и 25 Мп. Логотип и метаданные файла доступны до входа.
        Выбирайте файл без личных данных.
      </small>
      {upload('logo', 'Логотип предприятия', 'Убрать логотип')}
      <div className="logo-preview-grid">
        {['light', 'dark'].map((surface) => (
          <div key={surface}>
            <small>{surface === 'light' ? 'На светлом фоне' : 'На тёмном фоне'}</small>
            <div className={'logo-surface ' + surface}>
              {form.logo ? (
                <img src={form.logo} alt="Предпросмотр логотипа" />
              ) : (
                <span aria-hidden="true">✳</span>
              )}
            </div>
          </div>
        ))}
      </div>
      {upload('pattern', 'Фон приветственного баннера', 'Убрать фон')}
    </>
  )
}

const previewScreens = ['Вход', 'Кабинет', 'Форма'] as const
function BrandPreview({ form, showRegion }: { form: EnterpriseSettings; showRegion: boolean }) {
  const [screen, setScreen] = useState<(typeof previewScreens)[number]>('Кабинет')
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')
  return (
    <section className="panel enterprise-viewer" aria-label="Предпросмотр">
      <h2>Предпросмотр</h2>
      <div className="preview-toolbar">
        <div className="preview-pages" role="group" aria-label="Экран предпросмотра">
          {previewScreens.map((item) => (
            <button
              type="button"
              key={item}
              aria-pressed={screen === item}
              onClick={() => setScreen(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="theme-toggle"
          aria-label={dark ? 'Светлая тема предпросмотра' : 'Тёмная тема предпросмотра'}
          title={dark ? 'Светлая тема' : 'Тёмная тема'}
          onClick={() => setDark(!dark)}
        >
          {dark ? '☀' : '☾'}
        </button>
      </div>
      <BrandSurface branding={form} previewTheme={dark ? 'dark' : 'light'}>
        {screen === 'Вход' ? (
          <div className="preview-card preview-login">
            <div className="preview-login-art">
              <Brand />
            </div>
            <div className="eyebrow">
              {form.companyName.trim() || form.shortName.trim() || 'РАБОЧЕЕ ПРОСТРАНСТВО'}
            </div>
            <h3>С возвращением</h3>
            <div className="preview-field">
              <strong>Рабочая почта</strong>
              <div>name@company.ru</div>
            </div>
            <div className="preview-field">
              <strong>Пароль</strong>
              <div>••••••••</div>
            </div>
            <span className="btn btn-primary">Войти в {form.systemName.trim() || 'IdeaHub'} →</span>
            <div className="text-link">Забыли пароль?</div>
          </div>
        ) : (
          <>
            <div className="preview-bar">
              <Brand />
              {!form.shortName.trim() && form.companyName.trim() && (
                <small>{form.companyName}</small>
              )}
              <div className="avatar">АС</div>
            </div>
            {screen === 'Кабинет' ? (
              <>
                <Welcome
                  greeting="Добрый день, Анна!"
                  pattern={form.pattern}
                  welcomeText={form.welcomeText}
                >
                  <span className="btn btn-light">Мои предложения</span>
                  <span className="btn btn-primary">＋ Предложить идею</span>
                </Welcome>
                <div className="preview-card preview-summary">
                  <b>Картотека шаблонов и узких мест</b>
                  <span className="text-link">Все шаблоны</span>
                </div>
              </>
            ) : (
              <div className="preview-card">
                <h3>Новое предложение</h3>
                <PreviewFields form={form} />
                <span className="btn btn-primary">Отправить предложение →</span>
              </div>
            )}
            {(form.supportContact.trim() || form.supportEmail.trim()) && (
              <div className="support-contacts">
                <strong>{form.supportContact.trim() || 'Поддержка'}</strong>
                <span>{form.supportEmail}</span>
              </div>
            )}
          </>
        )}
      </BrandSurface>
      {showRegion && (
        <div className="settings-hint">
          <h3>Часовой пояс и валюта</h3>
          <p>
            Даты в карточках и выгрузках указаны по времени предприятия. Период в аналитике
            по-прежнему определяется по UTC.
          </p>
          <p>
            Пример ·{' '}
            {new Intl.DateTimeFormat('ru-RU', {
              timeZone: form.timeZone,
              timeStyle: 'short',
            }).format(new Date('2026-01-10T09:00:00Z'))}{' '}
            ·{' '}
            {new Intl.NumberFormat('ru-RU', { style: 'currency', currency: form.currency }).format(
              15000,
            )}
          </p>
        </div>
      )}
    </section>
  )
}

const labels = {
  title: 'Название идеи',
  improvementObject: 'Объект улучшения',
  targetDepartmentId: 'Подразделение',
  currentFlaws: 'Проблема',
  proposedSolution: 'Решение',
}
const keys = Object.keys(labels) as FormField[]
const modes = { required: 'Обязательное', optional: 'Необязательное', hidden: 'Скрыть из формы' }

function Fields({ form, update }: EditorProps) {
  const [key, select] = useState<FormField>('improvementObject')
  const item = form.fields[key]
  function change(value: Partial<typeof item>) {
    update({ fields: { ...form.fields, [key]: { ...item, ...value } } })
  }
  return (
    <>
      <h2>Поля формы</h2>
      <div className="field">
        <label htmlFor="form-hint">Подсказка в начале формы</label>
        <textarea
          id="form-hint"
          rows={2}
          maxLength={140}
          value={form.formHint}
          onChange={(e) => update({ formHint: e.target.value })}
        />
      </div>
      <p>
        Выберите поле, чтобы изменить название или подсказку. Оставьте текст пустым для стандартного
        варианта.
      </p>
      <div className="enterprise-fields">
        {keys.map((k) => (
          <button type="button" key={k} aria-pressed={key === k} onClick={() => select(k)}>
            {labels[k]}
            <small>
              {k === 'improvementObject' && form.objectMode !== 'required'
                ? form.objectMode === 'hidden'
                  ? 'Скрыто'
                  : 'Необязательно'
                : 'Обязательно'}
            </small>
          </button>
        ))}
      </div>
      {key === 'improvementObject' && (
        <div className="field">
          <label htmlFor="object-mode">Как показывать поле</label>
          <select
            id="object-mode"
            value={form.objectMode}
            onChange={(e) =>
              update({ objectMode: e.target.value as EnterpriseSettings['objectMode'] })
            }
          >
            {Object.entries(modes).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <small>Скрытие поля сохраняет ранее внесённые значения в карточках.</small>
        </div>
      )}
      <div className="field">
        <label htmlFor="field-label">Название для сотрудника</label>
        <input
          id="field-label"
          placeholder={formDefaults[key].label}
          value={item.label}
          maxLength={80}
          onChange={(e) => change({ label: e.target.value })}
        />
      </div>
      <div className="field">
        <label htmlFor="field-hint">Подсказка поля</label>
        <input
          id="field-hint"
          placeholder={formDefaults[key].hint}
          value={item.hint}
          maxLength={135}
          onChange={(e) => change({ hint: e.target.value })}
        />
      </div>
    </>
  )
}

function FormPreview({ form }: { form: EnterpriseSettings }) {
  return (
    <section className="panel">
      <h2>Предпросмотр формы</h2>
      <p>Звёздочкой отмечены обязательные поля.</p>
      <PreviewFields form={form} />
      <p>В шаблонах могут быть свои подсказки для проблемы и решения.</p>
    </section>
  )
}

function PreviewFields({ form }: { form: EnterpriseSettings }) {
  const fields = formFields(form)
  return (
    <>
      {form.formHint && <div className="preview-form-note">{form.formHint}</div>}
      {keys.map((k) =>
        k === 'improvementObject' && form.objectMode === 'hidden' ? null : (
          <div className="preview-field" key={k}>
            <strong>
              {fields[k].label}
              {(k !== 'improvementObject' || form.objectMode === 'required') && ' *'}
            </strong>
            <div>{fields[k].hint}</div>
          </div>
        ),
      )}
    </>
  )
}
