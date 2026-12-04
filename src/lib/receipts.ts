import { roundMoney } from '../utils/format'
import type { CustomerPayment, RecordPaymentResult } from './payments'
import { saleCustomerName, saleCustomerPhone, type SaleWithCustomer } from './sales'

export type ReceiptKind = 'payment' | 'sale'

/** Itemized goods on a sales receipt. */
export type ReceiptItem = {
  name: string
  quantity: number
  unitPrice: number
  lineTotal: number
}

/** Where a debt payment was applied on a payment receipt. */
export type ReceiptLine = {
  label: string
  amount: number
}

export type ReceiptTotal = {
  label: string
  amount: number
  emphasis?: boolean
  /** Shown instead of the amount when it is zero or less, e.g. "Fully paid". */
  zeroLabel?: string
}

export type Receipt = {
  kind: ReceiptKind
  receiptNumber: string
  date: string
  issuedAt: string
  customerName: string
  customerPhone: string | null
  items: ReceiptItem[]
  lines: ReceiptLine[]
  totals: ReceiptTotal[]
}

type ReceiptCustomer = {
  name: string
  phone: string | null
}

export const RECEIPT_TITLES: Record<ReceiptKind, string> = {
  payment: 'PAYMENT RECEIPT',
  sale: 'SALES RECEIPT',
}

export const RECEIPT_DATE_LABELS: Record<ReceiptKind, string> = {
  payment: 'Payment date',
  sale: 'Sale date',
}

export const RECEIPT_PARTY_LABELS: Record<ReceiptKind, string> = {
  payment: 'Received from',
  sale: 'Sold to',
}

function shortId(id: string): string {
  return id.replace(/-/g, '').slice(0, 8).toUpperCase()
}

function paymentReceiptNumber(paymentIds: string[]): string {
  const [first] = [...paymentIds].sort()
  return `RCT-${shortId(first ?? '')}`
}

function sumAmounts(rows: Array<{ amount: number }>): number {
  return rows.reduce((total, row) => roundMoney(total + row.amount), 0)
}

function paymentReceipt(input: {
  paymentIds: string[]
  date: string
  issuedAt: string
  customer: ReceiptCustomer
  lines: ReceiptLine[]
  balanceAfter: number | null
}): Receipt {
  const totals: ReceiptTotal[] = [
    { label: 'Total paid', amount: sumAmounts(input.lines), emphasis: true },
  ]
  if (input.balanceAfter !== null) {
    totals.push({ label: 'Balance remaining', amount: input.balanceAfter, zeroLabel: 'Fully paid' })
  }

  return {
    kind: 'payment',
    receiptNumber: paymentReceiptNumber(input.paymentIds),
    date: input.date,
    issuedAt: input.issuedAt,
    customerName: input.customer.name,
    customerPhone: input.customer.phone,
    items: [],
    lines: input.lines,
    totals,
  }
}

export function receiptFromRecordedPayment(
  customer: ReceiptCustomer,
  result: RecordPaymentResult,
  paymentDate: string,
): Receipt {
  return paymentReceipt({
    paymentIds: result.allocations.map((allocation) => allocation.paymentId),
    date: paymentDate,
    issuedAt: new Date().toISOString(),
    customer,
    lines: result.allocations.map((allocation) => ({
      label: allocation.itemName || 'Credit sale',
      amount: allocation.amount,
    })),
    // The balance at the time of payment is known only right after recording it.
    balanceAfter: result.remainingOutstanding,
  })
}

/**
 * One recorded payment can be split across several sales, producing several payment
 * rows that share the same payment date and creation timestamp (same transaction).
 * Group them back so each receipt matches what the customer actually paid.
 */
function paymentGroupKey(payment: CustomerPayment): string {
  return `${payment.paymentDate}|${payment.createdAt}`
}

export function receiptsByPaymentId(
  customer: ReceiptCustomer,
  payments: CustomerPayment[],
): Map<string, Receipt> {
  const groups = new Map<string, CustomerPayment[]>()
  for (const payment of payments) {
    const key = paymentGroupKey(payment)
    const group = groups.get(key)
    if (group) {
      group.push(payment)
    } else {
      groups.set(key, [payment])
    }
  }

  const receipts = new Map<string, Receipt>()
  for (const group of groups.values()) {
    const receipt = paymentReceipt({
      paymentIds: group.map((payment) => payment.id),
      date: group[0].paymentDate,
      issuedAt: group[0].createdAt,
      customer,
      lines: group.map((payment) => ({
        label: payment.itemName ?? 'Credit sale',
        amount: payment.amount,
      })),
      balanceAfter: null,
    })

    for (const payment of group) {
      receipts.set(payment.id, receipt)
    }
  }

  return receipts
}

/**
 * Sales receipt for one sale. `laterPayments` are debt payments recorded against
 * the sale after it was made; they are split out so the receipt shows what was paid
 * at the counter separately from what was paid since.
 */
export function receiptFromSale(sale: SaleWithCustomer, laterPayments: CustomerPayment[]): Receipt {
  const paidSince = sumAmounts(laterPayments)
  const paidAtSale = roundMoney(Math.max(0, sale.amount_paid - paidSince))

  const totals: ReceiptTotal[] = [
    { label: 'Total', amount: sale.total_amount, emphasis: true },
    { label: 'Paid at sale', amount: paidAtSale },
  ]
  if (paidSince > 0) {
    totals.push({ label: 'Paid since', amount: paidSince })
  }
  totals.push({ label: 'Balance remaining', amount: sale.outstanding_amount, zeroLabel: 'Fully paid' })

  return {
    kind: 'sale',
    receiptNumber: `SR-${shortId(sale.id)}`,
    date: sale.sale_date,
    issuedAt: new Date().toISOString(),
    customerName: saleCustomerName(sale),
    customerPhone: saleCustomerPhone(sale),
    items: sale.sale_items.map((item) => ({
      name: item.item_name,
      quantity: item.quantity,
      unitPrice: item.unit_price,
      lineTotal: item.line_total,
    })),
    lines: [],
    totals,
  }
}

export function receiptFilename(receipt: Receipt): string {
  return `sparetrack-receipt-${receipt.receiptNumber.toLowerCase()}.pdf`
}
