import { useState } from 'react'
import { createPortal } from 'react-dom'
import { printSection } from '../lib/print'
import { downloadReceiptPdf } from '../lib/receipt-pdf'
import {
  RECEIPT_DATE_LABELS,
  RECEIPT_PARTY_LABELS,
  RECEIPT_TITLES,
  type Receipt,
  type ReceiptTotal,
} from '../lib/receipts'
import { SHOP_NAME } from '../lib/reports'
import { cn } from '../utils/cn'
import { formatCedis, formatGeneratedAt, formatLongDate } from '../utils/format'
import { Button } from './ui/Button'
import { Modal } from './ui/Modal'

const PRINT_SECTION_ID = 'receipt-print'

export function ReceiptModal({
  receipt,
  onClose,
}: {
  receipt: Receipt
  onClose: () => void
}) {
  const [pdfError, setPdfError] = useState<string | null>(null)

  function handlePrint() {
    printSection(PRINT_SECTION_ID, `Receipt ${receipt.receiptNumber}`)
  }

  function handleDownload() {
    setPdfError(null)
    try {
      downloadReceiptPdf(receipt)
    } catch {
      setPdfError('Could not create the PDF. Try again.')
    }
  }

  return (
    <>
      <Modal
        open
        title={receipt.kind === 'sale' ? 'Sales receipt' : 'Payment receipt'}
        onClose={onClose}
      >
        <div className="rounded-xl border border-stone-200 p-4 sm:p-5">
          <ReceiptDocument receipt={receipt} />
        </div>

        {pdfError ? (
          <p className="mt-3 text-sm text-red-600" role="alert">
            {pdfError}
          </p>
        ) : null}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={handlePrint}>
            Print receipt
          </Button>
          <Button onClick={handleDownload}>Download PDF</Button>
        </div>
      </Modal>

      {createPortal(
        <div id={PRINT_SECTION_ID} className="hidden print:block">
          <div className="mx-auto max-w-md p-6">
            <ReceiptDocument receipt={receipt} />
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

function totalValue(total: ReceiptTotal): string {
  return total.zeroLabel && total.amount <= 0 ? total.zeroLabel : formatCedis(total.amount)
}

function ReceiptDocument({ receipt }: { receipt: Receipt }) {
  const isSale = receipt.kind === 'sale'
  const columnCount = isSale ? 4 : 2

  return (
    <article className="text-stone-900">
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xl font-bold">{SHOP_NAME}</p>
          <p className="mt-0.5 text-sm font-semibold tracking-wide text-stone-600">
            {RECEIPT_TITLES[receipt.kind]}
          </p>
        </div>
        <dl className="text-right text-xs text-stone-600">
          <div>
            <dt className="inline">Receipt No: </dt>
            <dd className="inline font-semibold text-stone-900">{receipt.receiptNumber}</dd>
          </div>
          <div className="mt-0.5">
            <dt className="inline">{RECEIPT_DATE_LABELS[receipt.kind]}: </dt>
            <dd className="inline">{formatLongDate(receipt.date)}</dd>
          </div>
          <div className="mt-0.5">
            <dt className="inline">Issued: </dt>
            <dd className="inline">{formatGeneratedAt(new Date(receipt.issuedAt))}</dd>
          </div>
        </dl>
      </header>

      <div className="mt-4 border-t border-stone-200 pt-3">
        <p className="text-xs font-medium uppercase tracking-wide text-stone-500">
          {RECEIPT_PARTY_LABELS[receipt.kind]}
        </p>
        <p className="mt-1 text-base font-semibold break-words">{receipt.customerName}</p>
        {receipt.customerPhone ? (
          <p className="text-sm text-stone-600">{receipt.customerPhone}</p>
        ) : null}
      </div>

      <table className="mt-4 w-full text-sm">
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
            {isSale ? (
              <>
                <th className="py-1.5 font-semibold">Item</th>
                <th className="py-1.5 pl-2 text-right font-semibold">Qty</th>
                <th className="py-1.5 pl-2 text-right font-semibold">Unit price</th>
                <th className="py-1.5 pl-2 text-right font-semibold">Amount</th>
              </>
            ) : (
              <>
                <th className="py-1.5 font-semibold">Applied to</th>
                <th className="py-1.5 text-right font-semibold">Amount</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {isSale
            ? receipt.items.map((item, index) => (
                <tr key={index}>
                  <td className="py-1.5 pr-2 break-words">{item.name}</td>
                  <td className="py-1.5 pl-2 text-right tabular-nums">{item.quantity}</td>
                  <td className="py-1.5 pl-2 text-right whitespace-nowrap tabular-nums">
                    {formatCedis(item.unitPrice)}
                  </td>
                  <td className="py-1.5 pl-2 text-right whitespace-nowrap tabular-nums">
                    {formatCedis(item.lineTotal)}
                  </td>
                </tr>
              ))
            : receipt.lines.map((line, index) => (
                <tr key={index}>
                  <td className="py-1.5 pr-3 break-words">{line.label}</td>
                  <td className="py-1.5 text-right whitespace-nowrap tabular-nums">
                    {formatCedis(line.amount)}
                  </td>
                </tr>
              ))}
        </tbody>
        <tfoot>
          {receipt.totals.map((total, index) => (
            <tr
              key={total.label}
              className={cn(index === 0 && 'border-t border-stone-200', total.emphasis && 'font-semibold')}
            >
              <td
                colSpan={columnCount - 1}
                className={cn(total.emphasis ? 'py-2' : 'py-1 text-stone-600')}
              >
                {total.label}
              </td>
              <td
                className={cn(
                  'text-right whitespace-nowrap font-semibold tabular-nums',
                  total.emphasis ? 'py-2' : 'py-1',
                )}
              >
                {totalValue(total)}
              </td>
            </tr>
          ))}
        </tfoot>
      </table>

      <p className="mt-5 text-center text-sm text-stone-600">
        {isSale ? 'Thank you for your business.' : 'Thank you for your payment.'}
      </p>
    </article>
  )
}
