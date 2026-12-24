import { csvCell } from '../../shared/lib/format'
import ExcelWorker from './excel.worker?worker'
import PdfWorker from './pdf.worker?worker'

export type ExportFormat = 'csv' | 'xlsx' | 'pdf'
type Column = { key: string; label: string }
export type ExportTable = { columns: Column[]; rows: string[][]; timeZone: string }

export async function createExport(
  format: ExportFormat,
  columns: Column[],
  rows: string[][],
  timeZone = 'Europe/Moscow',
): Promise<Blob> {
  if (format === 'csv') {
    const table = [columns.map((column) => column.label), ...rows]
    return new Blob(['\ufeff' + table.map((row) => row.map(csvCell).join(';')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    })
  }

  // Тяжёлые библиотеки загружаются только для выбранного формата.
  const worker = format === 'pdf' ? new PdfWorker() : new ExcelWorker()
  try {
    return await new Promise<Blob>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Blob | null>) => {
        if (data instanceof Blob && data.size) resolve(data)
        else reject(new Error('Не удалось создать файл.'))
      }
      worker.onerror = worker.onmessageerror = reject
      worker.postMessage({
        columns: columns.map(({ key, label }) => ({ key, label })),
        rows,
        timeZone,
      } satisfies ExportTable)
    })
  } finally {
    worker.terminate()
  }
}
