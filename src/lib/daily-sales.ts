import type { PaymentStatus } from '../types'
import { roundMoney } from '../utils/format'
import {
  listPaymentsOnDate,
  sumPaymentsForSales,
  type DailyDebtPayment,
} from './payments'
import { saleItemsLabel } from './sale-items'
import { listSalesByDate, saleCustomerName } from './sales'

export type DailySaleRow = {
  id: string
  saleDate: string
  itemsLabel: string
  itemCount: number
  customerLabel: string
  total: number
  paidAtSale: number
  outstandingAtSale: number
  status: PaymentStatus
}

export type DailySalesSummary = {
  totalSales: number
  amountPaidAtSale: number
  creditGenerated: number
  saleCount: number
  debtPaymentsReceived: number
}

export type DailySalesReport = {
  date: string
  summary: DailySalesSummary
  sales: DailySaleRow[]
  debtPayments: DailyDebtPayment[]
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

function emptySummary(): DailySalesSummary {
  return {
    totalSales: 0,
    amountPaidAtSale: 0,
    creditGenerated: 0,
    saleCount: 0,
    debtPaymentsReceived: 0,
  }
}

export async function loadDailySalesReport(
  userId: string,
  date: string,
): Promise<DailySalesReport> {
  const [sales, debtPayments] = await Promise.all([
    listSalesByDate(userId, date),
    listPaymentsOnDate(userId, date),
  ])
  const laterPaymentsBySale = await sumPaymentsForSales(
    userId,
    sales.map((sale) => sale.id),
  )

  const rows = sales.map((sale) => {
    const laterPaid = laterPaymentsBySale.get(sale.id) ?? 0
    const paidAtSale = roundMoney(Math.max(0, sale.amount_paid - laterPaid))
    const outstandingAtSale = roundMoney(sale.total_amount - paidAtSale)

    return {
      id: sale.id,
      saleDate: sale.sale_date,
      itemsLabel: saleItemsLabel(sale.sale_items),
      itemCount: sale.sale_items.length,
      customerLabel: saleCustomerName(sale),
      total: sale.total_amount,
      paidAtSale,
      outstandingAtSale,
      status: paymentStatusFromAmounts(sale.total_amount, paidAtSale),
    } satisfies DailySaleRow
  })

  const summary = rows.reduce((totals, sale) => {
    totals.totalSales = roundMoney(totals.totalSales + sale.total)
    totals.amountPaidAtSale = roundMoney(totals.amountPaidAtSale + sale.paidAtSale)
    totals.creditGenerated = roundMoney(totals.creditGenerated + sale.outstandingAtSale)
    totals.saleCount += 1
    return totals
  }, emptySummary())

  summary.debtPaymentsReceived = debtPayments.reduce(
    (total, payment) => roundMoney(total + payment.amount),
    0,
  )

  return {
    date,
    summary,
    sales: rows,
    debtPayments,
  }
}
