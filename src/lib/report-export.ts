import { csvMoney, csvQuantity, downloadCsv, toCsv } from './csv'
import {
  downloadDebtPdf,
  downloadItemSalesPdf,
  downloadPaymentPdf,
  downloadSalesPdf,
} from './report-pdf'
import { reportFilename, type ReportsData } from './reports'

const STATUS_LABELS = {
  paid: 'Paid',
  partial: 'Partial',
  unpaid: 'Unpaid',
} as const

export function exportSalesCsv(data: ReportsData): void {
  downloadCsv(
    reportFilename('sales', data.range, 'csv'),
    toCsv(
      ['Date', 'Transaction', 'Customer', 'Total', 'Paid', 'Outstanding', 'Status'],
      data.sales.map((sale) => [
        sale.saleDate,
        sale.transaction,
        sale.customer,
        csvMoney(sale.total),
        csvMoney(sale.paidAtSale),
        csvMoney(sale.outstandingAtSale),
        STATUS_LABELS[sale.status],
      ]),
    ),
  )
}

export function exportDebtCsv(data: ReportsData): void {
  downloadCsv(
    reportFilename('debt', data.range, 'csv'),
    toCsv(
      ['Customer', 'Phone', 'Total Purchases on Credit', 'Total Paid', 'Outstanding'],
      data.debts.map((debtor) => [
        debtor.name,
        debtor.phone ?? '',
        csvMoney(debtor.totalPurchases),
        csvMoney(debtor.totalPaid),
        csvMoney(debtor.outstanding),
      ]),
    ),
  )
}

export function exportPaymentCsv(data: ReportsData): void {
  downloadCsv(
    reportFilename('payment', data.range, 'csv'),
    toCsv(
      ['Payment Date', 'Customer', 'Related Sale', 'Amount'],
      data.payments.map((payment) => [
        payment.paymentDate,
        payment.customer,
        payment.relatedSale,
        csvMoney(payment.amount),
      ]),
    ),
  )
}

export function exportItemSalesCsv(data: ReportsData): void {
  downloadCsv(
    reportFilename('item-sales', data.range, 'csv'),
    toCsv(
      ['Item', 'Quantity Sold', 'Revenue'],
      data.itemSales.map((row) => [row.item, csvQuantity(row.quantitySold), csvMoney(row.revenue)]),
    ),
  )
}

export function exportSalesPdf(data: ReportsData): void {
  downloadSalesPdf(data, reportFilename('sales', data.range, 'pdf'))
}

export function exportDebtPdf(data: ReportsData): void {
  downloadDebtPdf(data, reportFilename('debt', data.range, 'pdf'))
}

export function exportPaymentPdf(data: ReportsData): void {
  downloadPaymentPdf(data, reportFilename('payment', data.range, 'pdf'))
}

export function exportItemSalesPdf(data: ReportsData): void {
  downloadItemSalesPdf(data, reportFilename('item-sales', data.range, 'pdf'))
}
