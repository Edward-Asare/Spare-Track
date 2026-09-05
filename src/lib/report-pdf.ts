import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import type { PaymentStatus } from '../types'
import { formatDateRangeLabel, formatGeneratedAt, formatGhs, roundMoney } from '../utils/format'
import { SHOP_NAME, type ReportsData } from './reports'

const STATUS_LABELS: Record<PaymentStatus, string> = {
  paid: 'Paid',
  partial: 'Partial',
  unpaid: 'Unpaid',
}

type PdfKind = 'sales' | 'debt' | 'payment' | 'item-sales'

const TITLES: Record<PdfKind, string> = {
  sales: 'SPARE PARTS SALES REPORT',
  debt: 'DEBT REPORT',
  payment: 'PAYMENT REPORT',
  'item-sales': 'ITEM SALES REPORT',
}

function drawChrome(
  doc: jsPDF,
  kind: PdfKind,
  data: ReportsData,
  generatedAt: string,
): void {
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 14

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.setTextColor(28, 25, 23)
  doc.text(SHOP_NAME, margin, 12)

  doc.setFontSize(11)
  doc.text(TITLES[kind], margin, 18)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(68, 64, 60)
  doc.text(`Period: ${formatDateRangeLabel(data.range.from, data.range.to)}`, margin, 24)
  doc.text(`Generated: ${generatedAt}`, pageWidth - margin, 12, { align: 'right' })
  doc.text('Amounts in Ghana Cedis (GHS)', pageWidth - margin, 18, { align: 'right' })
}

function drawPageNumbers(doc: jsPDF): void {
  const pageCount = doc.getNumberOfPages()
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(120, 113, 108)

  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page)
    doc.text(`Page ${page} of ${pageCount}`, pageWidth / 2, pageHeight - 8, {
      align: 'center',
    })
  }
}

function summaryStartY(lineCount: number): number {
  return 32 + lineCount * 5.2 + 6
}

function drawSummary(doc: jsPDF, lines: string[]): void {
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(28, 25, 23)

  lines.forEach((line, index) => {
    doc.text(line, 14, 34 + index * 5.2)
  })
}

function tableOptions(
  doc: jsPDF,
  kind: PdfKind,
  data: ReportsData,
  generatedAt: string,
  summaryLines: string[],
) {
  return {
    startY: summaryStartY(summaryLines.length),
    margin: { top: 32, left: 14, right: 14, bottom: 16 },
    theme: 'grid' as const,
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 1.6,
      overflow: 'linebreak' as const,
      textColor: [41, 37, 36] as [number, number, number],
      lineColor: [214, 211, 209] as [number, number, number],
      lineWidth: 0.15,
      valign: 'top' as const,
    },
    headStyles: {
      fillColor: [68, 64, 60] as [number, number, number],
      textColor: [255, 255, 255] as [number, number, number],
      fontStyle: 'bold' as const,
      fontSize: 8,
    },
    alternateRowStyles: {
      fillColor: [250, 250, 249] as [number, number, number],
    },
    showHead: 'everyPage' as const,
    rowPageBreak: 'auto' as const,
    didDrawPage: () => {
      drawChrome(doc, kind, data, generatedAt)
    },
  }
}

export function downloadSalesPdf(data: ReportsData, filename: string): void {
  const generatedAt = formatGeneratedAt()
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const summary = data.salesSummary
  const summaryLines = [
    `Total Sales: ${formatGhs(summary.totalSales)}`,
    `Transactions: ${summary.transactionCount}`,
    `Paid at Sale: ${formatGhs(summary.amountPaidAtSale)}`,
    `Credit Generated: ${formatGhs(summary.creditGenerated)}`,
    `Cash / Paid in Full: ${summary.cashCount}    Partial: ${summary.partialCount}    Unpaid: ${summary.unpaidCount}`,
  ]

  drawSummary(doc, summaryLines)

  const body =
    data.sales.length === 0
      ? [[{ content: 'No sales were recorded in this period.', colSpan: 8 }]]
      : data.sales.map((sale) => [
          sale.saleDate,
          sale.transaction,
          sale.customer,
          sale.itemsLabel,
          formatGhs(sale.total),
          formatGhs(sale.paidAtSale),
          formatGhs(sale.outstandingAtSale),
          STATUS_LABELS[sale.status],
        ])

  autoTable(doc, {
    ...tableOptions(doc, 'sales', data, generatedAt, summaryLines),
    head: [['Date', 'Transaction', 'Customer', 'Items', 'Total', 'Paid', 'Outstanding', 'Status']],
    body,
    columnStyles: {
      0: { cellWidth: 24 },
      1: { cellWidth: 24 },
      4: { cellWidth: 28, halign: 'right' },
      5: { cellWidth: 28, halign: 'right' },
      6: { cellWidth: 30, halign: 'right' },
      7: { cellWidth: 22 },
    },
  })

  drawPageNumbers(doc)
  doc.save(filename)
}

export function downloadDebtPdf(data: ReportsData, filename: string): void {
  const generatedAt = formatGeneratedAt()
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const summaryLines = [
    `Total Outstanding Debt: ${formatGhs(data.debtSummary.totalOutstanding)}`,
    `Customers Owing: ${data.debtSummary.customersOwing}`,
    `Outstanding Transactions: ${data.debtSummary.outstandingTransactions}`,
  ]

  drawSummary(doc, summaryLines)

  const body =
    data.debts.length === 0
      ? [[{ content: 'No outstanding customer debts in this period.', colSpan: 5 }]]
      : data.debts.map((debtor) => [
          debtor.name,
          debtor.phone ?? '',
          formatGhs(debtor.totalPurchases),
          formatGhs(debtor.totalPaid),
          formatGhs(debtor.outstanding),
        ])

  autoTable(doc, {
    ...tableOptions(doc, 'debt', data, generatedAt, summaryLines),
    head: [['Customer', 'Phone', 'Purchases on Credit', 'Total Paid', 'Outstanding']],
    body,
    columnStyles: {
      2: { cellWidth: 32, halign: 'right' },
      3: { cellWidth: 28, halign: 'right' },
      4: { cellWidth: 30, halign: 'right' },
    },
  })

  drawPageNumbers(doc)
  doc.save(filename)
}

export function downloadPaymentPdf(data: ReportsData, filename: string): void {
  const generatedAt = formatGeneratedAt()
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const summaryLines = [`Total Debt Payments Received: ${formatGhs(data.paymentTotal)}`]

  drawSummary(doc, summaryLines)

  const body =
    data.payments.length === 0
      ? [[{ content: 'No debt payments were received in this period.', colSpan: 4 }]]
      : data.payments.map((payment) => [
          payment.paymentDate,
          payment.customer,
          payment.relatedSale,
          formatGhs(payment.amount),
        ])

  autoTable(doc, {
    ...tableOptions(doc, 'payment', data, generatedAt, summaryLines),
    head: [['Payment Date', 'Customer', 'Related Sale', 'Amount']],
    body,
    columnStyles: {
      0: { cellWidth: 28 },
      3: { cellWidth: 32, halign: 'right' },
    },
  })

  drawPageNumbers(doc)
  doc.save(filename)
}

export function downloadItemSalesPdf(data: ReportsData, filename: string): void {
  const generatedAt = formatGeneratedAt()
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const totalQuantity = data.itemSales.reduce(
    (total, row) => roundMoney(total + row.quantitySold),
    0,
  )
  const totalRevenue = data.itemSales.reduce(
    (total, row) => roundMoney(total + row.revenue),
    0,
  )
  const summaryLines = [
    `Items: ${data.itemSales.length}`,
    `Quantity Sold: ${totalQuantity}`,
    `Revenue: ${formatGhs(totalRevenue)}`,
  ]

  drawSummary(doc, summaryLines)

  const body =
    data.itemSales.length === 0
      ? [[{ content: 'No item sales were recorded in this period.', colSpan: 3 }]]
      : data.itemSales.map((row) => [
          row.item,
          String(row.quantitySold),
          formatGhs(row.revenue),
        ])

  autoTable(doc, {
    ...tableOptions(doc, 'item-sales', data, generatedAt, summaryLines),
    head: [['Item', 'Quantity Sold', 'Revenue']],
    body,
    columnStyles: {
      1: { cellWidth: 36, halign: 'right' },
      2: { cellWidth: 40, halign: 'right' },
    },
  })

  drawPageNumbers(doc)
  doc.save(filename)
}
