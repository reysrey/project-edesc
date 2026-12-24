import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useEnterpriseSettings } from '../../shared/api/enterprise'
import { Empty, ErrorMessage, Loading, PageHead } from '../../shared/ui/Feedback'
import { formatCount } from '../../shared/lib/format'
import { useDateFormatter } from '../../shared/lib/useDateFormatter'
import { statusConfig, useSuggestions } from '../suggestions/model'
import { filterSuggestions, queues } from '../suggestions/queues'
import type { Queue } from '../suggestions/queues'
import type { Suggestion } from '../../shared/api/contracts'
import { createExport, type ExportFormat } from './exportFiles'
import { appendDetails, extraColumns } from './exportDetails'
import './export.css'

const formats = [
  { extension: 'csv', label: 'CSV' },
  { extension: 'xlsx', label: 'Excel' },
  { extension: 'pdf', label: 'PDF' },
] as const

const baseColumns = [
  { key: 'id', label: 'ID', value: (s: Suggestion) => s.id },
  {
    key: 'registrationNumber',
    label: 'Регистрационный номер',
    value: (s: Suggestion) => s.registrationNumber ?? '',
  },
  { key: 'title', label: 'Название', value: (s: Suggestion) => s.title },
  { key: 'status', label: 'Статус', value: (s: Suggestion) => statusConfig[s.status].label },
] as const
const unavailable = ['Фактический результат', 'Затраты']
export function AnalyticsPage() {
  const formatDate = useDateFormatter()
  const settings = useEnterpriseSettings()
  const basic = [
    ...baseColumns,
    { key: 'created', label: 'Дата', value: (s: Suggestion) => formatDate(s.created) },
  ]
  const columns = [...basic, ...extraColumns]
  const query = useSuggestions()
  const [params] = useSearchParams()
  const [filtered, setFiltered] = useState(params.get('filtered') === '1')
  const [fields, setFields] = useState<string[]>(basic.map((c) => c.key))
  const [pending, setPending] = useState<ExportFormat | null>(null)
  const [failed, setFailed] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const candidate = params.get('queue') ?? 'all'
  const queue: Queue = Object.hasOwn(queues, candidate) ? (candidate as Queue) : 'all'
  const data = query.data ?? []
  const source = filtered ? filterSuggestions(data, params, queue) : data
  const selected = columns.filter((c) => fields.includes(c.key))
  const missingSettings =
    !settings.data &&
    fields.some((key) => ['created', 'history', 'economicEffectAmount'].includes(key))
  async function download(format: ExportFormat, button: HTMLButtonElement) {
    const controller = new AbortController()
    active.current = controller
    setPending(format)
    setFailed(false)
    try {
      const base = basic.filter((c) => fields.includes(c.key))
      const extra = extraColumns.filter((c) => fields.includes(c.key)).map((c) => c.key)
      const rows = source.map((s) =>
        base.map((c) => (format === 'xlsx' && c.key === 'created' ? s.created : c.value(s))),
      )
      await appendDetails(rows, source, extra, settings.data?.timeZone, controller.signal)
      if (controller.signal.aborted) return
      const headers = selected.map(({ key, label }) => ({
        key,
        label: key === 'economicEffectAmount' ? label + ', ' + settings.data?.currency : label,
      }))
      const blob = await createExport(format, headers, rows, settings.data?.timeZone)
      // Пока готовился файл, руководитель мог выйти или покинуть страницу.
      if (!button.isConnected || controller.signal.aborted) return
      const url = URL.createObjectURL(blob)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      const a = document.createElement('a')
      a.href = url
      a.download = `ideahub-${new Date().toISOString().slice(0, 10)}.${format}`
      a.click()
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      active.current = null
      setPending(null)
    }
  }
  return (
    <>
      <PageHead
        title="Экспорт предложений"
        subtitle="Выгрузите все предложения или выбранную очередь с фильтрами."
      />
      {query.isPending || settings.isPending ? (
        <Loading />
      ) : query.error ? (
        <>
          <ErrorMessage error={query.error} />
          <button className="btn btn-line" onClick={() => void query.refetch()}>
            Повторить
          </button>
        </>
      ) : !data.length ? (
        <Empty title="Пока нет данных для экспорта">
          <p>Созданные предложения появятся здесь автоматически.</p>
        </Empty>
      ) : (
        <div className="panel">
          <label className="setting-row">
            <span>
              <b>Текущий фильтр раздела</b>
              <small>
                {queues[queue].title}
                {params.get('q') ? ` · Поиск: ${params.get('q')}` : ''}
                {params.get('status')
                  ? ` · ${statusConfig[params.get('status') as Suggestion['status']]?.label ?? 'Неизвестный статус'}`
                  : ''}
                . В экспорт входят все страницы выборки.
              </small>
            </span>
            <input
              type="checkbox"
              disabled={!!pending}
              checked={filtered}
              onChange={(e) => setFiltered(e.target.checked)}
            />
          </label>
          <div className="export-fields-heading">
            <b>Поля выгрузки</b>
            <button
              type="button"
              className="btn btn-line"
              disabled={!!pending}
              onClick={() =>
                setFields(fields.length === columns.length ? [] : columns.map((c) => c.key))
              }
            >
              {fields.length === columns.length ? 'Снять все отметки' : 'Выбрать все поля'}
            </button>
          </div>
          <div className="export-grid">
            {columns.map((column) => (
              <label key={column.key}>
                <input
                  type="checkbox"
                  disabled={!!pending}
                  checked={fields.includes(column.key)}
                  onChange={(e) =>
                    setFields(
                      e.target.checked
                        ? [...fields, column.key]
                        : fields.filter((f) => f !== column.key),
                    )
                  }
                />
                {column.label}
              </label>
            ))}
            {unavailable.map((label) => (
              <label key={label} className="unavailable-field">
                <input type="checkbox" disabled />
                {label}
                <small>Пока недоступно</small>
              </label>
            ))}
          </div>
          <p className="export-summary" role="status">
            Будет выгружено:{' '}
            {formatCount(source.length, ['предложение', 'предложения', 'предложений'])} ·{' '}
            {formatCount(selected.length, ['поле', 'поля', 'полей'])}
          </p>
          {!selected.length && (
            <p className="file-hint">Выберите хотя бы одно поле для выгрузки.</p>
          )}
          {!source.length && (
            <p className="file-hint">
              По текущему фильтру предложений нет. Отключите фильтр для выгрузки всех записей.
            </p>
          )}
          {missingSettings && (
            <div className="error-message" role="alert">
              Не удалось загрузить часовой пояс и валюту предприятия. Повторите загрузку или снимите
              отметки «Дата», «История» и «Экономия / эффект».
              <button className="btn btn-line" onClick={() => void settings.refetch()}>
                Повторить загрузку настроек
              </button>
            </div>
          )}
          <div className="export-actions" role="group" aria-label="Скачать предложения">
            {formats.map(({ extension, label }) => (
              <button
                key={extension}
                className="btn btn-primary"
                disabled={!!pending || !source.length || !selected.length || missingSettings}
                onClick={(event) => void download(extension, event.currentTarget)}
              >
                {pending === extension ? (
                  `Готовим ${label}…`
                ) : (
                  <>
                    <span aria-hidden="true">↓</span> Скачать {label}
                  </>
                )}
              </button>
            ))}
          </div>
          {failed && (
            <p className="error-message" role="alert">
              Не удалось подготовить полный файл. Обновите список предложений и повторите попытку.
            </p>
          )}
          <p className="file-hint">
            В «Направлении» указан объект улучшения. Поддержка показана числом голосов. Прочерк
            означает, что данных нет.
          </p>
        </div>
      )}
    </>
  )
}
