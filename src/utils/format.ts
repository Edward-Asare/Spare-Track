export function toNumber(value: number | string | null | undefined): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
  }

  return 0
}

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }

  return Math.round((value + Number.EPSILON) * 100) / 100
}

const cedisFormatter = new Intl.NumberFormat('en-GH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function formatCedis(amount: number | string | null | undefined): string {
  return `GH₵ ${cedisFormatter.format(toNumber(amount))}`
}

export function localISODate(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function addLocalDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  if (!year || !month || !day) {
    return isoDate
  }

  return localISODate(new Date(year, month - 1, day + days))
}

export function startOfLocalWeek(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  if (!year || !month || !day) {
    return isoDate
  }

  const weekday = new Date(year, month - 1, day).getDay()
  const daysFromMonday = weekday === 0 ? 6 : weekday - 1
  return localISODate(new Date(year, month - 1, day - daysFromMonday))
}

export function startOfLocalMonth(isoDate: string): string {
  const [year, month] = isoDate.split('-').map(Number)
  if (!year || !month) {
    return isoDate
  }

  return `${year}-${String(month).padStart(2, '0')}-01`
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

const monthNames = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

export function formatSaleDate(isoDate: string, today = localISODate()): string {
  if (isoDate === today) {
    return 'Today'
  }

  const [year, month, day] = isoDate.split('-').map(Number)
  if (!year || !month || !day) {
    return isoDate
  }

  return `${day} ${monthNames[month - 1]} ${year}`
}

const longMonthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

export function formatLongDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  if (!year || !month || !day) {
    return isoDate
  }

  return `${String(day).padStart(2, '0')} ${longMonthNames[month - 1]} ${year}`
}

export function formatDateRangeLabel(from: string, to: string): string {
  if (from === to) {
    return formatLongDate(from)
  }

  return `${formatLongDate(from)} \u2013 ${formatLongDate(to)}`
}

export function formatGeneratedAt(date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function formatGhs(amount: number | string | null | undefined): string {
  return `GHS ${cedisFormatter.format(toNumber(amount))}`
}
