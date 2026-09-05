import type { PaymentStatus, SaleItem } from '../types'
import {
  addLocalDays,
  isIsoDate,
  localISODate,
  roundMoney,
  startOfLocalMonth,
  startOfLocalWeek,
} from '../utils/format'
import { aggregateDebtors, type Debtor } from './debtors'
import {
  listPaymentsInDateRange,
  sumPaymentsForSales,
  type RangeDebtPayment,
} from './payments'
import { saleItemsLabel } from './sale-items'
import {
  listSalesInDateRange,
  saleCustomerName,
  type SaleWithCustomer,
} from './sales'

export const SHOP_NAME = 'SpareTrack'

export type DatePreset = 'today' | 'yesterday' | 'week' | 'month' | 'custom'

export type DateRange = {
  from: string
  to: string
}

export type ReportSaleRow = {
  id: string
  saleDate: string
  transaction: string
  customer: string
  itemsLabel: string
  items: SaleItem[]
  total: number
  paidAtSale: number
  outstandingAtSale: number
  status: PaymentStatus
}

export type SalesReportSummary = {
  totalSales: number
  transactionCount: number
  amountPaidAtSale: number
  creditGenerated: number
  cashCount: number
  partialCount: number
  unpaidCount: number
}

export type DebtReportSummary = {
  totalOutstanding: number
  customersOwing: number
  outstandingTransactions: number
}

export type PaymentReportRow = {
  id: string
  paymentDate: string
  customer: string
  relatedSale: string
  amount: number
}

export type ItemSalesRow = {
  item: string
  quantitySold: number
  revenue: number
}

export type ReportsData = {
  range: DateRange
  salesSummary: SalesReportSummary
  sales: ReportSaleRow[]
  debtSummary: DebtReportSummary
  debts: Debtor[]
  paymentTotal: number
  payments: PaymentReportRow[]
  itemSales: ItemSalesRow[]
}

function paymentStatusFromAmounts(total: number, paid: number): PaymentStatus {
  if (paid <= 0 && total > 0) {
    return 'unpaid'
  }

  if (paid >= total) {
    return 'paid'
  }

  return 'partial'
}

export function normalizeDateRange(from: string, to: string): DateRange {
  if (from > to) {
    return { from: to, to: from }
  }

  return { from, to }
}

export function rangeFromPreset(
  preset: DatePreset,
  custom: DateRange,
  today = localISODate(),
): DateRange {
  if (preset === 'yesterday') {
    const yesterday = addLocalDays(today, -1)
    return { from: yesterday, to: yesterday }
  }

  if (preset === 'week') {
    return { from: startOfLocalWeek(today), to: today }
  }

  if (preset === 'month') {
    return { from: startOfLocalMonth(today), to: today }
  }

  if (preset === 'custom') {
    return normalizeDateRange(
      isIsoDate(custom.from) ? custom.from : today,
      isIsoDate(custom.to) ? custom.to : today,
    )
  }

  return { from: today, to: today }
}

export function reportFilename(
  type: 'sales' | 'debt' | 'payment' | 'item-sales',
  range: DateRange,
  extension: 'csv' | 'pdf',
): string {
  return `${type}-report-${range.from}-to-${range.to}.${extension}`
}

function saleNumber(index: number): string {
  return `Sale #${String(index).padStart(3, '0')}`
}

function compareSalesOldestFirst(a: SaleWithCustomer, b: SaleWithCustomer): number {
  if (a.sale_date !== b.sale_date) {
    return a.sale_date < b.sale_date ? -1 : 1
  }

  if (a.created_at !== b.created_at) {
    return a.created_at < b.created_at ? -1 : 1
  }

  return a.id < b.id ? -1 : 1
}

function emptySalesSummary(): SalesReportSummary {
  return {
    totalSales: 0,
    transactionCount: 0,
    amountPaidAtSale: 0,
    creditGenerated: 0,
    cashCount: 0,
    partialCount: 0,
    unpaidCount: 0,
  }
}

export function buildReports(input: {
  range: DateRange
  sales: SaleWithCustomer[]
  payments: RangeDebtPayment[]
  laterPaymentsBySale: Map<string, number>
}): ReportsData {
  const transactionNumbers = new Map<string, string>()
  const chronological = [...input.sales].sort(compareSalesOldestFirst)

  chronological.forEach((sale, index) => {
    transactionNumbers.set(sale.id, saleNumber(index + 1))
  })

  const sales = input.sales.map((sale) => {
    const laterPaid = input.laterPaymentsBySale.get(sale.id) ?? 0
    const paidAtSale = roundMoney(Math.max(0, sale.amount_paid - laterPaid))
    const outstandingAtSale = roundMoney(sale.total_amount - paidAtSale)

    return {
      id: sale.id,
      saleDate: sale.sale_date,
      transaction: transactionNumbers.get(sale.id) ?? saleNumber(1),
      customer: saleCustomerName(sale),
      itemsLabel: saleItemsLabel(sale.sale_items),
      items: sale.sale_items,
      total: sale.total_amount,
      paidAtSale,
      outstandingAtSale,
      status: paymentStatusFromAmounts(sale.total_amount, paidAtSale),
    } satisfies ReportSaleRow
  })

  const salesSummary = sales.reduce((totals, sale) => {
    totals.totalSales = roundMoney(totals.totalSales + sale.total)
    totals.amountPaidAtSale = roundMoney(totals.amountPaidAtSale + sale.paidAtSale)
    totals.creditGenerated = roundMoney(totals.creditGenerated + sale.outstandingAtSale)
    totals.transactionCount += 1

    if (sale.status === 'paid') {
      totals.cashCount += 1
    } else if (sale.status === 'partial') {
      totals.partialCount += 1
    } else {
      totals.unpaidCount += 1
    }

    return totals
  }, emptySalesSummary())

  const debts = aggregateDebtors(input.sales)
  const outstandingTransactions = input.sales.filter(
    (sale) => sale.outstanding_amount > 0,
  ).length
  const totalOutstanding = debts.reduce(
    (total, debtor) => roundMoney(total + debtor.outstanding),
    0,
  )

  const payments = input.payments.map((payment) => {
    const transaction = transactionNumbers.get(payment.saleId)
    const items = payment.itemName ?? 'Related sale unavailable'
    const relatedSale = transaction ? `${transaction} — ${items}` : items

    return {
      id: payment.id,
      paymentDate: payment.paymentDate,
      customer: payment.customerName,
      relatedSale,
      amount: payment.amount,
    } satisfies PaymentReportRow
  })

  const paymentTotal = payments.reduce(
    (total, payment) => roundMoney(total + payment.amount),
    0,
  )

  const itemTotals = new Map<string, ItemSalesRow>()

  for (const sale of input.sales) {
    for (const item of sale.sale_items) {
      const name = item.item_name.trim() || 'Unnamed item'
      const key = name.toLowerCase()
      const existing = itemTotals.get(key)

      if (existing) {
        existing.quantitySold = roundMoney(existing.quantitySold + item.quantity)
        existing.revenue = roundMoney(existing.revenue + item.line_total)
        continue
      }

      itemTotals.set(key, {
        item: name,
        quantitySold: item.quantity,
        revenue: item.line_total,
      })
    }
  }

  const itemSales = Array.from(itemTotals.values()).sort((a, b) => {
    if (b.revenue !== a.revenue) {
      return b.revenue - a.revenue
    }

    return a.item.localeCompare(b.item)
  })

  return {
    range: input.range,
    salesSummary,
    sales,
    debtSummary: {
      totalOutstanding,
      customersOwing: debts.length,
      outstandingTransactions,
    },
    debts,
    paymentTotal,
    payments,
    itemSales,
  }
}

export async function loadReports(userId: string, range: DateRange): Promise<ReportsData> {
  const [sales, payments] = await Promise.all([
    listSalesInDateRange(userId, range.from, range.to),
    listPaymentsInDateRange(userId, range.from, range.to),
  ])
  const laterPaymentsBySale = await sumPaymentsForSales(
    userId,
    sales.map((sale) => sale.id),
  )

  return buildReports({
    range,
    sales,
    payments,
    laterPaymentsBySale,
  })
}
