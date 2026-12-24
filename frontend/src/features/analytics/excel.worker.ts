import writeExcelFile, { type Row } from 'write-excel-file/universal-single-thread'
import type { ExportTable } from './exportFiles'

const widths: Record<string, number> = {
  id: 42,
  registrationNumber: 29,
  title: 60,
  status: 32,
  created: 21,
  authorName: 32,
  departmentName: 32,
  improvementObject: 32,
  currentFlaws: 60,
  proposedSolution: 60,
  expectedEffect: 45,
  commissionNote: 45,
  economicEffectAmount: 28,
  history: 70,
  supportCount: 30,
}

// В Excel одна ячейка вмещает до 32 767 символов. Для очень длинной
// истории оставляем одну строку на предложение и добавляем столбцы.
function fitCells({ columns, rows }: ExportTable) {
  if (rows.every((row) => row.every((value) => value.length <= 32767))) return { columns, rows }
  const parts = columns.map(() => 1)
  const values = rows.map((row) =>
    row.map((text, i) => {
      if (text.length <= 32767) return [text]
      const chunks: string[] = []
      let start = 0
      while (start < text.length) {
        let end = start + 32767
        if (/[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--
        chunks.push(text.slice(start, end))
        start = end
      }
      parts[i] = Math.max(parts[i], chunks.length)
      return chunks
    }),
  )
  const expanded = columns.flatMap(({ key, label }, i) =>
    Array.from({ length: parts[i] }, (_, part) => ({
      key,
      label: part ? label + ' (' + (part + 1) + ')' : label,
      i,
      part,
    })),
  )
  return {
    columns: expanded,
    rows: values.map((row) => expanded.map(({ i, part }) => row[i][part] ?? '')),
  }
}

function workbook(data: ExportTable) {
  const { columns, rows } = fitCells(data)
  const calendar = new Intl.DateTimeFormat('sv-SE', {
    timeZone: data.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const header: Row = columns.map(({ label }) => ({
    value: label,
    fontWeight: 'bold',
    textColor: '#FFFFFF',
    backgroundColor: '#205941',
    alignVertical: 'center',
    height: 26,
  }))
  const body: Row[] = rows.map((row, i) =>
    row.map((text, j) => {
      const style = {
        backgroundColor: i % 2 ? '#EFF5F1' : '#FFFFFF',
        textColor: '#20322A',
        alignVertical: 'top' as const,
        wrap: true,
      }
      const { key } = columns[j]
      if (
        (key === 'supportCount' || key === 'economicEffectAmount') &&
        Number.isFinite(Number(text))
      ) {
        return { ...style, value: Number(text) }
      }
      if (key === 'created') {
        const date = new Date(text)
        if (Number.isNaN(date.getTime())) return { ...style, value: 'Дата не указана' }
        // Excel хранит календарную дату без часового пояса.
        return {
          ...style,
          value: new Date(calendar.format(date) + 'T00:00:00Z'),
          format: 'dd.mm.yyyy',
        }
      }
      // Текстовые ячейки сохраняют ведущие нули и не исполняют формулы.
      return { ...style, type: String, value: text }
    }),
  )
  return writeExcelFile([header, ...body], {
    sheet: 'Предложения',
    columns: columns.map(({ key }) => ({ width: widths[key] })),
    stickyRowsCount: 1,
    autoFilter: {
      from: { row: 1, column: 1 },
      to: { row: rows.length + 1, column: columns.length },
    },
    orientation: 'landscape',
  }).toBlob()
}

self.onmessage = async ({ data }: MessageEvent<ExportTable>) => {
  try {
    self.postMessage(await workbook(data))
  } catch {
    self.postMessage(null)
  }
}
