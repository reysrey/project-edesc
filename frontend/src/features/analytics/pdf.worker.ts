import pdfMake from 'pdfmake/build/pdfmake'
import fonts from 'pdfmake/build/vfs_fonts'
import type { Content } from 'pdfmake/interfaces'
import type { ExportTable } from './exportFiles'

pdfMake.addVirtualFileSystem(fonts)
pdfMake.setUrlAccessPolicy(() => false)

const weights: Record<string, number> = {
  id: 24,
  registrationNumber: 16,
  title: 30,
  status: 17,
  created: 15,
  authorName: 23,
  departmentName: 22,
  improvementObject: 23,
  economicEffectAmount: 18,
  supportCount: 15,
}

function compactTable({ columns, rows }: ExportTable): Content {
  const total = columns.reduce((sum, { key }) => sum + weights[key], 0)
  return {
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: columns.map(({ key }) => `${(100 * weights[key]) / total}%`),
      body: [columns.map(({ label }) => ({ text: label, bold: true, color: '#FFFFFF' })), ...rows],
    },
    layout: {
      fillColor: (row) => (row === 0 ? '#205941' : row % 2 ? '#F0F5F2' : '#FFFFFF'),
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: () => 6,
      paddingRight: () => 6,
      paddingTop: () => 6,
      paddingBottom: () => 6,
    },
  }
}

// Длинная история и описания могут занимать больше одной страницы.
function records({ columns, rows }: ExportTable): Content[] {
  return rows.map((row, i) => ({
    margin: [0, 0, 0, 14],
    table: {
      headerRows: 1,
      // Фиксируем доли ширины страницы даже для текста без пробелов.
      widths: ['24%', '76%'],
      body: [
        [{ text: 'Предложение ' + (i + 1), colSpan: 2, color: '#FFFFFF', bold: true }, ''],
        ...columns.map(({ label }, j) => [
          { text: label, bold: true, color: '#205941' },
          { text: row[j] },
        ]),
      ],
    },
    layout: {
      fillColor: (n) => (n === 0 ? '#205941' : n % 2 ? '#F0F5F2' : '#FFFFFF'),
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingTop: () => 5,
      paddingBottom: () => 5,
      paddingLeft: () => 7,
      paddingRight: () => 7,
    },
  }))
}

function report(data: ExportTable) {
  const { columns, rows } = data
  const compact =
    columns.length <= 5 &&
    columns.every((c) => c.key in weights) &&
    rows.every((row) => row.every((value) => value.length <= 250 && value.split('\n').length <= 12))
  return pdfMake
    .createPdf({
      info: { title: 'Реестр предложений' },
      pageSize: 'A4',
      pageOrientation: compact && columns.length > 3 ? 'landscape' : 'portrait',
      pageMargins: [32, 32, 32, 42],
      defaultStyle: { fontSize: 9, lineHeight: 1.15, color: '#20322A' },
      footer: (page, pages) => ({
        text: `Страница ${page} из ${pages}`,
        alignment: 'right',
        color: '#51665A',
        margin: [32, 13, 32, 0],
      }),
      content: [
        { text: 'Реестр предложений', fontSize: 18, bold: true, color: '#205941' },
        { text: `Всего предложений в выгрузке — ${rows.length}`, margin: [0, 3, 0, 14] },
        compact ? compactTable(data) : records(data),
      ],
    })
    .getBlob()
}

self.onmessage = async ({ data }: MessageEvent<ExportTable>) => {
  try {
    self.postMessage(await report(data))
  } catch {
    self.postMessage(null)
  }
}
