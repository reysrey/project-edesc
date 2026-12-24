import { z } from 'zod'
import { json, request } from '../../shared/api/client'
import { statuses, type Suggestion } from '../../shared/api/contracts'
import { statusConfig } from '../suggestions/model'

export const extraColumns = [
  { key: 'authorName', label: 'Автор' },
  { key: 'departmentName', label: 'Подразделение' },
  { key: 'improvementObject', label: 'Направление' },
  { key: 'currentFlaws', label: 'Проблема' },
  { key: 'proposedSolution', label: 'Решение' },
  { key: 'expectedEffect', label: 'Ожидаемый эффект' },
  { key: 'commissionNote', label: 'Комментарий' },
  { key: 'economicEffectAmount', label: 'Экономия / эффект' },
  { key: 'history', label: 'История' },
  { key: 'supportCount', label: 'Поддержка сотрудников' },
] as const

type ExtraKey = (typeof extraColumns)[number]['key']
const detail = z.object({
  id: z.string().uuid(),
  authorName: z.string().nullable(),
  departmentName: z.string().nullable(),
  improvementObject: z.string(),
  currentFlaws: z.string(),
  proposedSolution: z.string(),
  expectedResultBefore: z.string(),
  expectedResultAfter: z.string(),
  commissionNote: z.string().nullable(),
  economicEffectAmount: z.number().nullable(),
  history: z.array(
    z.object({
      occurredAt: z.iso.datetime({ offset: true }),
      fromStatus: z.enum(statuses),
      toStatus: z.enum(statuses),
      note: z.string().nullable(),
    }),
  ),
  supportCount: z.number().int().nonnegative(),
})
type Detail = Partial<z.infer<typeof detail>>

function cell(row: Detail, field: ExtraKey, clock: Intl.DateTimeFormat): string {
  switch (field) {
    case 'history':
      return (
        row.history
          ?.map((event) => {
            const from = statusConfig[event.fromStatus].label
            const to = statusConfig[event.toStatus].label
            const transition = `из «${from}» в «${to}»`
            const note = event.note?.trim()
            return (
              clock.format(new Date(event.occurredAt)) +
              ' · ' +
              transition +
              (note ? ' — ' + note : '')
            )
          })
          .join('\n') || '—'
      )
    case 'expectedEffect':
      return (
        [
          row.expectedResultBefore && 'До: ' + row.expectedResultBefore,
          row.expectedResultAfter && 'После: ' + row.expectedResultAfter,
        ]
          .filter(Boolean)
          .join('\n') || '—'
      )
    case 'economicEffectAmount':
    case 'supportCount':
      return String(row[field] ?? '—')
    default:
      return row[field] || '—'
  }
}

// Данные не попадают в кэш карточек. Сохраняем исходную сортировку,
// даже если сервер вернул строки в другом порядке.
export async function appendDetails(
  rows: string[][],
  source: Suggestion[],
  fields: ExtraKey[],
  timeZone: string | undefined,
  signal: AbortSignal,
) {
  if (!fields.length) return
  const mask: Partial<Record<keyof Detail, true>> = { id: true }
  for (const field of fields) {
    if (field === 'expectedEffect') {
      mask.expectedResultBefore = mask.expectedResultAfter = true
    } else mask[field] = true
  }
  const schema = z.array(detail.pick(mask))
  const clock = new Intl.DateTimeFormat('ru-RU', {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'short',
  })
  const batchSize = 100
  for (let offset = 0; offset < source.length; offset += batchSize) {
    const ids = source.slice(offset, offset + batchSize).map((s) => s.id)
    const data = await request('/Suggestions/export', schema, {
      ...json('POST', { ids, fields }),
      signal,
    })
    const byId = new Map(data.map((item) => [item.id, item]))
    ids.forEach((id, i) => {
      const item = byId.get(id)
      if (!item) throw new Error('Список предложений изменился.')
      rows[offset + i].push(...fields.map((field) => cell(item, field, clock)))
    })
  }
}
