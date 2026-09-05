import { roundMoney } from '../utils/format'

export function csvMoney(value: number): string {
  return roundMoney(value).toFixed(2)
}

export function csvQuantity(value: number): string {
  if (Number.isInteger(value)) {
    return String(value)
  }

  return String(roundMoney(value))
}

function escapeCsvCell(value: string | number): string {
  const text = String(value)
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }

  return text
}

export function toCsv(headers: string[], rows: Array<Array<string | number>>): string {
  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
