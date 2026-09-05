import { useEffect, useMemo, useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import { SummaryCard } from '../components/SummaryCard'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/Table'
import { useAuth } from '../hooks/useAuth'
import { printReports } from '../lib/print'
import {
  exportDebtCsv,
  exportDebtPdf,
  exportItemSalesCsv,
  exportItemSalesPdf,
  exportPaymentCsv,
  exportPaymentPdf,
  exportSalesCsv,
  exportSalesPdf,
} from '../lib/report-export'
import {
  loadReports,
  rangeFromPreset,
  type DatePreset,
  type DateRange,
  type ReportSaleRow,
  type ReportsData,
} from '../lib/reports'
import { formatSaleItemLine } from '../lib/sale-items'
import { supabase } from '../lib/supabase'
import type { PaymentStatus } from '../types'
import { cn } from '../utils/cn'
import {
  formatCedis,
  formatDateRangeLabel,
  formatGeneratedAt,
  formatSaleDate,
  localISODate,
} from '../utils/format'

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; report: ReportsData }

const STATUS_STYLES: Record<PaymentStatus, string> = {
  paid: 'bg-emerald-50 text-emerald-800',
  partial: 'bg-amber-50 text-amber-800',
  unpaid: 'bg-red-50 text-red-800',
}

const STATUS_LABELS: Record<PaymentStatus, string> = {
  paid: 'Paid',
  partial: 'Partial',
  unpaid: 'Unpaid',
}

const DATE_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'custom', label: 'Custom' },
]

export function ReportsPage() {
  const { user } = useAuth()
  const today = localISODate()
  const [preset, setPreset] = useState<DatePreset>('today')
  const [custom, setCustom] = useState<DateRange>({ from: today, to: today })
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [selectedSale, setSelectedSale] = useState<ReportSaleRow | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  const range = useMemo(
    () => rangeFromPreset(preset, custom, today),
    [custom, preset, today],
  )

  useEffect(() => {
    if (!supabase || !user) {
      return
    }

    const userId = user.id
    let isCurrent = true
    setState({ status: 'loading' })
    setExportError(null)

    void loadReports(userId, range)
      .then((report) => {
        if (isCurrent) {
          setState({ status: 'ready', report })
        }
      })
      .catch(() => {
        if (isCurrent) {
          setState({
            status: 'error',
            message: 'Could not load reports. Try again.',
          })
        }
      })

    return () => {
      isCurrent = false
    }
  }, [range, reloadKey, user])

  function reload() {
    setState({ status: 'loading' })
    setReloadKey((current) => current + 1)
  }

  function selectPreset(next: DatePreset) {
    if (next === 'custom') {
      setCustom(range)
    }

    setPreset(next)
  }

  return (
    <>
      <div className="mb-5 flex flex-col gap-4 sm:mb-6 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader
          className="mb-0"
          title="Reports"
          description="Sales, debts, payments, and item totals for the selected dates. Later debt payments are listed separately from sales."
        />
        <Button
          className="w-full print:hidden sm:w-auto"
          variant="secondary"
          onClick={() => printReports()}
          disabled={state.status !== 'ready'}
        >
          Print reports
        </Button>
      </div>

      <div className="mb-6 hidden print:block">
        <p className="text-lg font-semibold text-stone-900">SpareTrack</p>
        <p className="mt-1 text-sm text-stone-600">
          Period: {formatDateRangeLabel(range.from, range.to)}
        </p>
        <p className="text-sm text-stone-600">Generated: {formatGeneratedAt()}</p>
      </div>

      {!supabase ? (
        <Card>
          <p className="text-stone-800" role="alert">
            SpareTrack is not connected to the database.
          </p>
        </Card>
      ) : !user ? (
        <Card>
          <p className="text-stone-800" role="alert">
            You must be signed in to view reports.
          </p>
        </Card>
      ) : (
        <div className="space-y-6">
          <DateRangeFilter
            preset={preset}
            custom={custom}
            onSelectPreset={selectPreset}
            onCustomChange={setCustom}
          />

          {exportError ? (
            <p className="print:hidden text-sm text-red-700" role="alert">
              {exportError}
            </p>
          ) : null}

          {state.status === 'loading' ? <ReportsLoading /> : null}

          {state.status === 'error' ? (
            <Card>
              <p className="text-stone-800" role="alert">
                {state.message}
              </p>
              <Button className="mt-4 w-full sm:w-auto" variant="secondary" onClick={reload}>
                Try again
              </Button>
            </Card>
          ) : null}

          {state.status === 'ready' ? (
            <ReportsReady
              report={state.report}
              onViewSale={setSelectedSale}
              onExportError={setExportError}
            />
          ) : null}
        </div>
      )}

      {selectedSale ? (
        <SaleDetailsModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
      ) : null}
    </>
  )
}

function DateRangeFilter({
  preset,
  custom,
  onSelectPreset,
  onCustomChange,
}: {
  preset: DatePreset
  custom: DateRange
  onSelectPreset: (preset: DatePreset) => void
  onCustomChange: (value: DateRange) => void
}) {
  return (
    <Card className="print:hidden">
      <div
        role="radiogroup"
        aria-label="Report date range"
        className="grid grid-cols-2 gap-2 sm:grid-cols-5"
      >
        {DATE_PRESETS.map((option) => {
          const selected = preset === option.id

          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onSelectPreset(option.id)}
              className={cn(
                'min-h-12 rounded-lg px-2 py-3 text-sm font-medium transition-colors sm:text-base',
                'touch-manipulation',
                'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600',
                selected
                  ? 'bg-amber-600 text-white'
                  : 'border border-stone-300 bg-white text-stone-800 hover:bg-stone-50',
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>

      {preset === 'custom' ? (
        <div className="mt-4 grid gap-3 sm:max-w-xl sm:grid-cols-2">
          <Input
            id="reports-date-from"
            label="Start date"
            type="date"
            value={custom.from}
            onChange={(event) =>
              onCustomChange({ ...custom, from: event.target.value })
            }
          />
          <Input
            id="reports-date-to"
            label="End date"
            type="date"
            value={custom.to}
            onChange={(event) => onCustomChange({ ...custom, to: event.target.value })}
          />
        </div>
      ) : null}
    </Card>
  )
}

function ReportsLoading() {
  return (
    <div className="flex items-center gap-3 text-stone-600" role="status" aria-live="polite">
      <span
        className="h-5 w-5 animate-spin rounded-full border-2 border-stone-300 border-t-amber-600"
        aria-hidden="true"
      />
      Loading reports...
    </div>
  )
}

function ReportsReady({
  report,
  onViewSale,
  onExportError,
}: {
  report: ReportsData
  onViewSale: (sale: ReportSaleRow) => void
  onExportError: (message: string | null) => void
}) {
  function runExport(action: () => void) {
    try {
      action()
      onExportError(null)
    } catch {
      onExportError('Could not export this report. Try again.')
    }
  }

  return (
    <div className="space-y-8">
      <section id="sales-report" className="report-section space-y-4">
        <h2 className="text-lg font-semibold text-stone-900">Sales</h2>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <SummaryCard
            label="Total Sales"
            value={formatCedis(report.salesSummary.totalSales)}
            hint="Value of goods sold in this period"
          />
          <SummaryCard
            label="Transactions"
            value={String(report.salesSummary.transactionCount)}
            hint="Sales recorded, not individual items"
          />
          <SummaryCard
            label="Paid at Sale"
            value={formatCedis(report.salesSummary.amountPaidAtSale)}
            hint="Money received when the sale was recorded"
          />
          <SummaryCard
            label="Credit Generated"
            value={formatCedis(report.salesSummary.creditGenerated)}
            hint="Outstanding created by these sales"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SummaryCard
            label="Cash / Paid in Full"
            value={String(report.salesSummary.cashCount)}
            hint="Transactions paid in full at sale"
          />
          <SummaryCard
            label="Partial Payment"
            value={String(report.salesSummary.partialCount)}
            hint="Transactions partly paid at sale"
          />
          <SummaryCard
            label="Unpaid"
            value={String(report.salesSummary.unpaidCount)}
            hint="Transactions unpaid at sale"
          />
        </div>
        <ReportActions
          onCsv={() => runExport(() => exportSalesCsv(report))}
          onPdf={() => runExport(() => exportSalesPdf(report))}
          onPrint={() => printReports('sales-report')}
        />
        <Card>
          <SalesTable sales={report.sales} onView={onViewSale} />
        </Card>
      </section>

      <section id="debt-report" className="report-section space-y-4">
        <h2 className="text-lg font-semibold text-stone-900">Debts</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SummaryCard
            label="Outstanding Debt"
            value={formatCedis(report.debtSummary.totalOutstanding)}
            hint="Amount still owed on sales in this period"
          />
          <SummaryCard
            label="Customers Owing"
            value={String(report.debtSummary.customersOwing)}
            hint="Customers with outstanding balances"
          />
          <SummaryCard
            label="Outstanding Transactions"
            value={String(report.debtSummary.outstandingTransactions)}
            hint="Sales still carrying a balance"
          />
        </div>
        <ReportActions
          onCsv={() => runExport(() => exportDebtCsv(report))}
          onPdf={() => runExport(() => exportDebtPdf(report))}
          onPrint={() => printReports('debt-report')}
        />
        <Card>
          <DebtTable debts={report.debts} />
        </Card>
      </section>

      <section id="payment-report" className="report-section space-y-4">
        <h2 className="text-lg font-semibold text-stone-900">Payments</h2>
        <div className="grid grid-cols-1 gap-3 sm:max-w-sm">
          <SummaryCard
            label="Payments Received"
            value={formatCedis(report.paymentTotal)}
            hint="Debt payments collected in this period. These are not sales."
          />
        </div>
        <ReportActions
          onCsv={() => runExport(() => exportPaymentCsv(report))}
          onPdf={() => runExport(() => exportPaymentPdf(report))}
          onPrint={() => printReports('payment-report')}
        />
        <Card>
          <PaymentTable payments={report.payments} />
        </Card>
      </section>

      <section id="item-sales-report" className="report-section space-y-4">
        <h2 className="text-lg font-semibold text-stone-900">Item Sales</h2>
        <p className="text-sm text-stone-600">
          Quantities and revenue use the price stored on each sale, not current item prices.
        </p>
        <ReportActions
          onCsv={() => runExport(() => exportItemSalesCsv(report))}
          onPdf={() => runExport(() => exportItemSalesPdf(report))}
          onPrint={() => printReports('item-sales-report')}
        />
        <Card>
          <ItemSalesTable rows={report.itemSales} />
        </Card>
      </section>
    </div>
  )
}

function ReportActions({
  onCsv,
  onPdf,
  onPrint,
}: {
  onCsv: () => void
  onPdf: () => void
  onPrint: () => void
}) {
  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <Button variant="secondary" size="sm" onClick={onCsv}>
        Export CSV
      </Button>
      <Button variant="secondary" size="sm" onClick={onPdf}>
        Export PDF
      </Button>
      <Button variant="secondary" size="sm" onClick={onPrint}>
        Print
      </Button>
    </div>
  )
}

function SalesTable({
  sales,
  onView,
}: {
  sales: ReportSaleRow[]
  onView: (sale: ReportSaleRow) => void
}) {
  if (sales.length === 0) {
    return <p className="text-stone-600">No sales were recorded in this period.</p>
  }

  return (
    <>
      <div className="space-y-3 md:hidden">
        {sales.map((sale) => (
          <article key={sale.id} className="rounded-xl border border-stone-200 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-base font-semibold text-stone-900">{sale.transaction}</p>
                <p className="mt-0.5 text-sm text-stone-600">{sale.customer}</p>
                <p className="text-sm text-stone-500">{sale.itemsLabel}</p>
              </div>
              <PaymentStatusBadge status={sale.status} />
            </div>
            <p className="mt-3 text-xl font-semibold tabular-nums text-stone-900">
              {formatCedis(sale.total)}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <div>
                <dt className="text-stone-500">Date</dt>
                <dd className="text-stone-900">{formatSaleDate(sale.saleDate)}</dd>
              </div>
              <div>
                <dt className="text-stone-500">Paid</dt>
                <dd className="tabular-nums text-stone-900">{formatCedis(sale.paidAtSale)}</dd>
              </div>
              <div>
                <dt className="text-stone-500">Outstanding</dt>
                <dd className="font-medium tabular-nums text-amber-800">
                  {formatCedis(sale.outstandingAtSale)}
                </dd>
              </div>
            </dl>
            <Button
              className="mt-4 w-full print:hidden"
              variant="secondary"
              onClick={() => onView(sale)}
            >
              View
            </Button>
          </article>
        ))}
      </div>

      <div className="hidden md:block">
        <Table>
          <TableHead>
            <TableRow>
              <TableHeader>Date</TableHeader>
              <TableHeader>Transaction</TableHeader>
              <TableHeader>Customer</TableHeader>
              <TableHeader>Items</TableHeader>
              <TableHeader>Total</TableHeader>
              <TableHeader>Paid</TableHeader>
              <TableHeader>Outstanding</TableHeader>
              <TableHeader>Status</TableHeader>
              <TableHeader className="print:hidden">
                <span className="sr-only">Actions</span>
              </TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {sales.map((sale) => (
              <TableRow key={sale.id}>
                <TableCell className="whitespace-nowrap">
                  {formatSaleDate(sale.saleDate)}
                </TableCell>
                <TableCell className="whitespace-nowrap">{sale.transaction}</TableCell>
                <TableCell>{sale.customer}</TableCell>
                <TableCell className="font-medium text-stone-900">{sale.itemsLabel}</TableCell>
                <TableCell className="whitespace-nowrap">{formatCedis(sale.total)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatCedis(sale.paidAtSale)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatCedis(sale.outstandingAtSale)}
                </TableCell>
                <TableCell>
                  <PaymentStatusBadge status={sale.status} />
                </TableCell>
                <TableCell className="print:hidden">
                  <Button size="sm" variant="secondary" onClick={() => onView(sale)}>
                    View
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

function DebtTable({ debts }: { debts: ReportsData['debts'] }) {
  if (debts.length === 0) {
    return <p className="text-stone-600">No customers currently owe money on sales in this period.</p>
  }

  return (
    <>
      <div className="space-y-3 md:hidden">
        {debts.map((debtor) => (
          <article key={debtor.customerId} className="rounded-xl border border-stone-200 p-4">
            <p className="text-base font-semibold text-stone-900">{debtor.name}</p>
            <p className="mt-0.5 text-sm text-stone-600">{debtor.phone || 'No phone'}</p>
            <dl className="mt-3 grid grid-cols-1 gap-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-stone-500">Purchases on credit</dt>
                <dd className="tabular-nums text-stone-900">
                  {formatCedis(debtor.totalPurchases)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-stone-500">Total paid</dt>
                <dd className="tabular-nums text-stone-900">{formatCedis(debtor.totalPaid)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-stone-500">Outstanding</dt>
                <dd className="font-medium tabular-nums text-amber-800">
                  {formatCedis(debtor.outstanding)}
                </dd>
              </div>
            </dl>
          </article>
        ))}
      </div>

      <div className="hidden md:block">
        <Table>
          <TableHead>
            <TableRow>
              <TableHeader>Customer</TableHeader>
              <TableHeader>Phone</TableHeader>
              <TableHeader>Total Purchases on Credit</TableHeader>
              <TableHeader>Total Paid</TableHeader>
              <TableHeader>Outstanding</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {debts.map((debtor) => (
              <TableRow key={debtor.customerId}>
                <TableCell className="font-medium text-stone-900">{debtor.name}</TableCell>
                <TableCell>{debtor.phone || '—'}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatCedis(debtor.totalPurchases)}
                </TableCell>
                <TableCell className="whitespace-nowrap">{formatCedis(debtor.totalPaid)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatCedis(debtor.outstanding)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

function PaymentTable({ payments }: { payments: ReportsData['payments'] }) {
  if (payments.length === 0) {
    return <p className="text-stone-600">No debt payments were received in this period.</p>
  }

  return (
    <>
      <div className="space-y-3 md:hidden">
        {payments.map((payment) => (
          <article key={payment.id} className="rounded-xl border border-stone-200 p-4">
            <p className="text-base font-semibold text-stone-900">{payment.customer}</p>
            <p className="mt-0.5 text-sm text-stone-600">{payment.relatedSale}</p>
            <p className="mt-1 text-sm text-stone-500">{formatSaleDate(payment.paymentDate)}</p>
            <p className="mt-2 text-lg font-semibold tabular-nums text-stone-800">
              {formatCedis(payment.amount)}
            </p>
          </article>
        ))}
      </div>

      <div className="hidden md:block">
        <Table>
          <TableHead>
            <TableRow>
              <TableHeader>Payment Date</TableHeader>
              <TableHeader>Customer</TableHeader>
              <TableHeader>Related Sale</TableHeader>
              <TableHeader>Amount</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {payments.map((payment) => (
              <TableRow key={payment.id}>
                <TableCell className="whitespace-nowrap">
                  {formatSaleDate(payment.paymentDate)}
                </TableCell>
                <TableCell>{payment.customer}</TableCell>
                <TableCell className="font-medium text-stone-900">
                  {payment.relatedSale}
                </TableCell>
                <TableCell className="whitespace-nowrap">{formatCedis(payment.amount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

function ItemSalesTable({ rows }: { rows: ReportsData['itemSales'] }) {
  if (rows.length === 0) {
    return <p className="text-stone-600">No item sales were recorded in this period.</p>
  }

  return (
    <>
      <div className="space-y-3 md:hidden">
        {rows.map((row) => (
          <article key={row.item} className="rounded-xl border border-stone-200 p-4">
            <p className="text-base font-semibold text-stone-900">{row.item}</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-stone-500">Quantity sold</dt>
                <dd className="tabular-nums text-stone-900">{row.quantitySold}</dd>
              </div>
              <div>
                <dt className="text-stone-500">Revenue</dt>
                <dd className="font-medium tabular-nums text-stone-900">
                  {formatCedis(row.revenue)}
                </dd>
              </div>
            </dl>
          </article>
        ))}
      </div>

      <div className="hidden md:block">
        <Table>
          <TableHead>
            <TableRow>
              <TableHeader>Item</TableHeader>
              <TableHeader>Quantity Sold</TableHeader>
              <TableHeader>Revenue</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.item}>
                <TableCell className="font-medium text-stone-900">{row.item}</TableCell>
                <TableCell className="tabular-nums">{row.quantitySold}</TableCell>
                <TableCell className="whitespace-nowrap">{formatCedis(row.revenue)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

function SaleDetailsModal({
  sale,
  onClose,
}: {
  sale: ReportSaleRow
  onClose: () => void
}) {
  return (
    <Modal open title={sale.transaction} onClose={onClose}>
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Date</dt>
          <dd className="font-medium text-stone-900">{formatSaleDate(sale.saleDate)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Customer</dt>
          <dd className="text-right font-medium text-stone-900">{sale.customer}</dd>
        </div>
      </dl>
      <h3 className="mt-4 text-sm font-semibold text-stone-900">Items</h3>
      <ul className="mt-2 space-y-2 text-sm">
        {sale.items.map((item) => (
          <li key={item.id} className="text-stone-800">
            {formatSaleItemLine(item)}
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Total</dt>
          <dd className="font-medium tabular-nums text-stone-900">{formatCedis(sale.total)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Paid</dt>
          <dd className="font-medium tabular-nums text-stone-900">
            {formatCedis(sale.paidAtSale)}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Outstanding</dt>
          <dd className="font-medium tabular-nums text-amber-800">
            {formatCedis(sale.outstandingAtSale)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-stone-500">Status</dt>
          <dd>
            <PaymentStatusBadge status={sale.status} />
          </dd>
        </div>
      </dl>
    </Modal>
  )
}

function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 rounded-full px-2.5 py-1 text-xs font-medium',
        STATUS_STYLES[status],
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  )
}
