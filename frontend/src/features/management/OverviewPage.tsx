import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import type { Analytics } from '../../shared/api/contracts'
import { statuses } from '../../shared/api/contracts'
import { api } from '../../shared/api/resources'
import { useEnterpriseSettings } from '../../shared/api/enterprise'
import { useBranding } from '../../app/useBranding'
import { Empty, ErrorMessage, Loading, PageHead } from '../../shared/ui/Feedback'
import { formatCount, formatRegistrationNumber } from '../../shared/lib/format'
import { suggestionsKey, statusConfig } from '../suggestions/model'
import { Status } from '../suggestions/Status'
import { useOpenSuggestion } from '../suggestions/navigation'

const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' })
const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
const sample = (n: number) => formatCount(n, ['идея', 'идеи', 'идей'])
const share = (n: number, total: number) =>
  total
    ? new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 }).format(
        n / total,
      )
    : '—'

function duration(hours: number | null) {
  if (hours === null) return '—'
  if (hours > 0 && hours < 1 / 60) return '< 1 мин'
  const minutes = Math.round(hours * 60)
  if (minutes < 60) return `${minutes} мин`
  const h = Math.floor(minutes / 60)
  const parts = []
  if (h >= 24) parts.push(`${Math.floor(h / 24)} дн.`)
  if (h % 24) parts.push(`${h % 24} ч`)
  if (minutes % 60) parts.push(`${minutes % 60} мин`)
  return parts.join(' ')
}

export function OverviewPage() {
  return <Report />
}

export function EffectivenessPage() {
  return <Report effectiveness />
}

function Report({ effectiveness = false }: { effectiveness?: boolean }) {
  const { systemName } = useBranding()
  const [params, setParams] = useSearchParams()
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const departmentId = params.get('departmentId') ?? ''
  const page = effectiveness ? Number(params.get('implementedPage') ?? 1) : 1
  const filter = new URLSearchParams()
  if (from) filter.set('from', from)
  if (to) filter.set('to', to)
  if (departmentId) filter.set('departmentId', departmentId)
  if (page !== 1) filter.set('implementedPage', String(page))
  function update(key: string, value: string) {
    const next = new URLSearchParams(filter)
    next.delete('implementedPage')
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const departments = useQuery({
    queryKey: ['departments'],
    queryFn: ({ signal }) => api.departments(signal),
  })
  const invalid = [from, to].some((value) => value && !z.iso.date().safeParse(value).success)
    ? 'Проверьте даты периода.'
    : from && to && from > to
      ? 'Дата начала должна быть не позже даты окончания.'
      : !Number.isSafeInteger(page) || page < 1 || page > 2147483647
        ? 'Неверный номер страницы. Сбросьте фильтры.'
        : departmentId && !z.string().uuid().safeParse(departmentId).success
          ? 'Выберите подразделение из списка.'
          : ''
  const query = useQuery({
    queryKey: [...suggestionsKey, 'analytics', filter.toString()],
    queryFn: ({ signal }) => api.analytics(filter, signal),
    enabled: !invalid,
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
  const data = query.data
  const unknownDepartment = departmentId && !departments.data?.some((d) => d.id === departmentId)
  return (
    <>
      <PageHead
        title={effectiveness ? 'Эффективность' : `Обзор ${systemName}`}
        subtitle="Текущие показатели по дате первой подачи. Обе даты включены, время по UTC."
      >
        {!effectiveness && (
          <Link className="btn btn-primary" to="/suggestions">
            Все предложения →
          </Link>
        )}
      </PageHead>
      <div className="report-filters" role="group" aria-label="Фильтры отчёта">
        <div className="field">
          <label htmlFor="report-from">Подача с</label>
          <input
            id="report-from"
            type="date"
            value={from}
            onChange={(e) => update('from', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="report-to">Подача по</label>
          <input
            id="report-to"
            type="date"
            value={to}
            onChange={(e) => update('to', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="report-department">Подразделение-получатель</label>
          <select
            id="report-department"
            value={departmentId}
            onChange={(e) => update('departmentId', e.target.value)}
          >
            <option value="">Все подразделения</option>
            {unknownDepartment && (
              <option value={departmentId} disabled>
                {departments.isPending ? 'Загрузка…' : 'Подразделение недоступно'}
              </option>
            )}
            {departments.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <button
          className="btn btn-line"
          disabled={!filter.size}
          onClick={() => setParams({}, { replace: true })}
        >
          Сбросить
        </button>
        <button
          className="btn btn-primary"
          disabled={!!invalid || query.isFetching}
          onClick={() => void query.refetch()}
        >
          {query.isFetching ? 'Обновляем…' : 'Обновить'}
        </button>
      </div>
      {departments.error && (
        <>
          <ErrorMessage error={departments.error} />
          <button className="btn btn-line" onClick={() => void departments.refetch()}>
            Повторить загрузку подразделений
          </button>
        </>
      )}
      {invalid ? (
        <ErrorMessage error={new Error(invalid)} />
      ) : query.error ? (
        <ErrorMessage error={query.error} />
      ) : query.isPending ? (
        <Loading />
      ) : (
        data && (
          <>
            {data.unknownSubmissionDateCount > 0 && (
              <p className="report-note">
                Без даты первой подачи — {sample(data.unknownSubmissionDateCount)}.{' '}
                {from || to
                  ? 'В выборку за период входят только идеи с известной датой.'
                  : 'Идеи без даты учитываются только за всё время.'}
              </p>
            )}
            {effectiveness ? (
              <Effectiveness
                data={data}
                page={page}
                changePage={(n) => update('implementedPage', n === 1 ? '' : String(n))}
              />
            ) : (
              <Summary data={data} />
            )}
          </>
        )
      )}
    </>
  )
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint: string }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{hint}</small>
    </div>
  )
}

function IdeaList({ items }: { items: Analytics['recent'] }) {
  const openSuggestion = useOpenSuggestion()
  return (
    <div className="my-list">
      {items.map((s) => (
        <div className="my-item" key={s.id}>
          <div>
            <b>{s.title}</b>
            <small>
              {s.registrationNumber && `${formatRegistrationNumber(s.registrationNumber)} · `}
              {s.submittedAt ? date.format(new Date(s.submittedAt)) : 'Дата подачи неизвестна'}
            </small>
          </div>
          <Status status={s.status} />
          <button
            className="btn btn-light"
            aria-label={`Открыть: ${s.title}`}
            onClick={() => openSuggestion(s.id)}
          >
            Открыть
          </button>
        </div>
      ))}
    </div>
  )
}

function Summary({ data }: { data: Analytics }) {
  const counts = new Map(data.byStatus.map((row) => [row.status, row.count]))
  return (
    <>
      <div className="stats report-stats">
        <Stat label="Подано идей" value={data.total} hint="Без черновиков и повторных подач" />
        <Stat label="Одобрено" value={data.approved} hint="Включая внедряемые и внедрённые" />
        <Stat
          label="Внедрено"
          value={data.implemented}
          hint={
            data.total ? `${share(data.implemented, data.total)} от поданных` : 'Нет поданных идей'
          }
        />
        <Stat label="Просрочено" value={data.overdue} hint="На проверке и в комиссии" />
      </div>
      {data.total === 0 ? (
        <Empty title="Нет предложений по выбранным условиям" />
      ) : (
        <>
          <div className="two-col overview-panels">
            <div className="panel analytics-panel">
              <h2>Распределение по статусам</h2>
              <p>Каждая идея учтена один раз по текущему статусу.</p>
              {statuses
                .filter((s) => s !== 'Draft')
                .map((status) => {
                  const count = counts.get(status) ?? 0
                  return (
                    <div className="bar-row" key={status}>
                      <span>{statusConfig[status].label}</span>
                      <div className="report-track" aria-hidden="true">
                        <i style={{ width: `${(count / data.total) * 100}%` }} />
                      </div>
                      <b>{count}</b>
                    </div>
                  )
                })}
            </div>
            <div className="panel">
              <h2>Последние инициативы</h2>
              <p>По дате первой подачи</p>
              <IdeaList items={data.recent} />
            </div>
          </div>
          <section className="panel">
            <h2>Предложения по подразделениям</h2>
            <p>По получателю идеи, в порядке убывания числа предложений.</p>
            <div className="report-departments">
              {[...data.byDepartment]
                .sort(
                  (a, b) =>
                    b.total - a.total || a.departmentName.localeCompare(b.departmentName, 'ru'),
                )
                .map((d) => (
                  <article key={d.departmentId}>
                    <div>
                      <h3>{d.departmentName}</h3>
                      <div className="report-track" aria-hidden="true">
                        <i style={{ width: `${(d.total / data.total) * 100}%` }} />
                      </div>
                    </div>
                    <dl>
                      {[
                        ['Подано', d.total],
                        ['Одобрено', d.approved],
                        ['Внедрено', d.implemented],
                        ['Просрочено', d.overdue],
                        ['Поддержек', d.supportCount],
                      ].map(([label, count]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{count}</dd>
                        </div>
                      ))}
                    </dl>
                  </article>
                ))}
            </div>
          </section>
        </>
      )}
    </>
  )
}

function Effectiveness({
  data,
  page,
  changePage,
}: {
  data: Analytics
  page: number
  changePage: (page: number) => void
}) {
  const pages = Math.ceil(data.implemented / 10)
  const { data: settings } = useEnterpriseSettings()
  return (
    <>
      <div className="stats report-stats">
        <Stat
          label="Внедрено"
          value={data.implemented}
          hint={`Всего подано — ${sample(data.total)}`}
        />
        <Stat
          label="Доля внедрённых"
          value={share(data.implemented, data.total)}
          hint={data.total ? 'От всех поданных идей' : 'Нет поданных идей'}
        />
        <Stat
          label="Поддержка сотрудников"
          value={data.supportCount}
          hint="Текущие отметки поддержки"
        />
        <Stat
          label="Повторные подачи"
          value={data.resubmissions}
          hint="За всю историю выбранных идей"
        />
      </div>
      <section className="panel">
        <h2>Сроки и экономический эффект</h2>
        <p>Каждый показатель рассчитан только по идеям с известными данными.</p>
        <dl className="report-measures">
          {[
            {
              label: 'Среднее время до решения',
              value: duration(data.averageDecisionHours),
              size: data.decisionSampleSize,
              hint: 'От первой подачи до одобрения или отказа, включая доработки',
            },
            {
              label: 'Среднее время внедрения',
              value: duration(data.averageImplementationHours),
              size: data.implementationSampleSize,
              hint: 'От одобрения до внедрения',
            },
            {
              label: settings
                ? `Экономический эффект, ${settings.currency}`
                : 'Экономический эффект',
              value:
                data.economicEffectAmount === null
                  ? '—'
                  : decimal.format(data.economicEffectAmount),
              size: data.economicEffectSampleSize,
              hint: 'Сумма по внедрённым идеям с указанным эффектом',
            },
          ].map((m) => (
            <div key={m.label}>
              <dt>{m.label}</dt>
              <dd>
                <strong>{m.value}</strong>
                <span>{m.size ? sample(m.size) : 'Нет данных'}</span>
                <small>{m.hint}</small>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="panel overview-panels">
        <h2>Внедрённые предложения</h2>
        {data.implementedItems.length ? (
          <>
            <p>По дате первой подачи</p>
            <IdeaList items={data.implementedItems} />
          </>
        ) : page === 1 ? (
          <Empty title="Нет внедрённых предложений в выборке" />
        ) : (
          <button className="btn btn-line" onClick={() => changePage(1)}>
            Вернуться на первую страницу
          </button>
        )}
        {pages > 1 && page <= pages && (
          <nav aria-label="Внедрённые предложения" className="pagination">
            <span>
              {page} / {pages}
            </span>
            <div>
              <button
                className="btn btn-line"
                disabled={page === 1}
                onClick={() => changePage(page - 1)}
              >
                Назад
              </button>
              <button
                className="btn btn-line"
                disabled={page === pages}
                onClick={() => changePage(page + 1)}
              >
                Далее
              </button>
            </div>
          </nav>
        )}
      </section>
    </>
  )
}
