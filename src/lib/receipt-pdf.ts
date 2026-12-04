import { jsPDF } from 'jspdf'
import { autoTable, type RowInput } from 'jspdf-autotable'
import { formatGeneratedAt, formatGhs, formatLongDate } from '../utils/format'
import {
  RECEIPT_DATE_LABELS,
  RECEIPT_PARTY_LABELS,
  RECEIPT_TITLES,
  receiptFilename,
  type Receipt,
  type ReceiptTotal,
} from './receipts'
import { SHOP_NAME } from './reports'

const MARGIN = 12
const INK: [number, number, number] = [28, 25, 23]
const MUTED: [number, number, number] = [87, 83, 78]
const RULE: [number, number, number] = [214, 211, 209]

function totalValue(total: ReceiptTotal): string {
  return total.zeroLabel && total.amount <= 0 ? total.zeroLabel : formatGhs(total.amount)
}

function tableContent(receipt: Receipt): { head: string[]; body: RowInput[]; amountColumns: number[] } {
  if (receipt.kind === 'sale') {
    return {
      head: ['Item', 'Qty', 'Unit price', 'Amount'],
      body: receipt.items.map((item) => [
        item.name,
        String(item.quantity),
        formatGhs(item.unitPrice),
        formatGhs(item.lineTotal),
      ]),
      amountColumns: [1, 2, 3],
    }
  }

  return {
    head: ['Applied to', 'Amount'],
    body: receipt.lines.map((line) => [line.label, formatGhs(line.amount)]),
    amountColumns: [1],
  }
}

export function downloadReceiptPdf(receipt: Receipt): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const right = pageWidth - MARGIN
  const contentWidth = pageWidth - MARGIN * 2

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.setTextColor(...INK)
  doc.text(SHOP_NAME, MARGIN, 16)

  doc.setFontSize(11)
  doc.text(RECEIPT_TITLES[receipt.kind], MARGIN, 23)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...MUTED)
  doc.text(`Receipt No: ${receipt.receiptNumber}`, right, 16, { align: 'right' })
  doc.text(`${RECEIPT_DATE_LABELS[receipt.kind]}: ${formatLongDate(receipt.date)}`, right, 21, {
    align: 'right',
  })
  doc.text(`Issued: ${formatGeneratedAt(new Date(receipt.issuedAt))}`, right, 26, {
    align: 'right',
  })

  doc.setDrawColor(...RULE)
  doc.setLineWidth(0.3)
  doc.line(MARGIN, 30, right, 30)

  doc.setFontSize(8)
  doc.text(RECEIPT_PARTY_LABELS[receipt.kind].toUpperCase(), MARGIN, 36)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(...INK)
  const nameLines = doc.splitTextToSize(receipt.customerName, contentWidth) as string[]
  doc.text(nameLines, MARGIN, 41)
  let y = 41 + (nameLines.length - 1) * 4.8

  if (receipt.customerPhone) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    y += 5
    doc.text(receipt.customerPhone, MARGIN, y)
  }

  const { head, body, amountColumns } = tableContent(receipt)
  const lastColumn = head.length - 1
  const foot: RowInput[] = receipt.totals.map((total) => [
    {
      content: total.label,
      colSpan: lastColumn,
      styles: { fontStyle: total.emphasis ? 'bold' : 'normal', fontSize: total.emphasis ? 10 : 9 },
    },
    {
      content: totalValue(total),
      styles: { fontStyle: 'bold', fontSize: total.emphasis ? 10 : 9, halign: 'right' },
    },
  ])

  autoTable(doc, {
    startY: y + 6,
    margin: { left: MARGIN, right: MARGIN, bottom: 16 },
    theme: 'plain',
    head: [head],
    body,
    foot,
    showFoot: 'lastPage',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 1.8,
      textColor: INK,
      overflow: 'linebreak',
    },
    headStyles: {
      fontStyle: 'bold',
      fontSize: 8,
      textColor: MUTED,
      lineColor: RULE,
      lineWidth: { bottom: 0.3 },
    },
    footStyles: {
      textColor: INK,
    },
    didParseCell: (hook) => {
      if (hook.section !== 'foot' && amountColumns.includes(hook.column.index)) {
        hook.cell.styles.halign = 'right'
        hook.cell.styles.overflow = 'visible'
      }
      if (hook.section === 'foot' && hook.row.index === 0) {
        hook.cell.styles.lineColor = RULE
        hook.cell.styles.lineWidth = { top: 0.3 }
      }
    },
  })

  const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y
  const footerY = finalY + 10

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...MUTED)
  doc.text(
    receipt.kind === 'sale' ? 'Thank you for your business.' : 'Thank you for your payment.',
    pageWidth / 2,
    footerY,
    { align: 'center' },
  )
  doc.setFontSize(7.5)
  doc.text('Amounts in Ghana Cedis (GHS)', pageWidth / 2, footerY + 5, { align: 'center' })

  doc.save(receiptFilename(receipt))
}
