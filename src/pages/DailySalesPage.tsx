import { useEffect, useMemo, useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import { SummaryCard } from '../components/SummaryCard'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/Table'
import { useAuth } from '../hooks/useAuth'
import {
  loadDailySalesReport,
  type DailySaleRow,
  type DailySalesReport,
} from '../lib/daily-sales'
import { supabase } from '../lib/supabase'
import type { PaymentStatus } from '../types'
import { cn } from '../utils/cn'
import { addLocalDays, formatCedis, formatSaleDate, localISODate } from '../utils/format'

type DatePreset = 'today' | 'yesterday' | 'custom'

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; report: DailySalesReport }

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
  { id: 'custom', label: 'Custom' },
]

export function DailySalesPage() {
  const { user } = useAuth()
  const today = localISODate()
  const [preset, setPreset] = useState<DatePreset>('today')
  const [customDate, setCustomDate] = useState(today)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  const selectedDate = useMemo(() => {
    if (preset === 'yesterday') {
      return addLocalDays(today, -1)
    }

    if (preset === 'custom') {
      return customDate
    }

    return today
  }, [customDate, preset, today])

  useEffect(() => {
    if (!supabase || !user || !/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      return
    }

    const userId = user.id
    let isCurrent = true
    setState({ status: 'loading' })

    void loadDailySalesReport(userId, selectedDate)
      .then((report) => {
        if (isCurrent) {
          setState({ status: 'ready', report })
        }
      })
      .catch(() => {
        if (isCurrent) {
          setState({
            status: 'error',
            message: "Could not load this day's sales. Try again.",
          })
        }
      })

    return () => {
      isCurrent = false
    }
  }, [reloadKey, selectedDate, user])

  function reload() {
    setState({ status: 'loading' })
    setReloadKey((current) => current + 1)
  }

  function selectPreset(next: DatePreset) {
    if (next === 'custom') {
      setCustomDate(selectedDate || today)
    }

    setPreset(next)
  }

  return (
    <>
      <PageHeader
        title="Daily Sales"
        description="Sales recorded on the selected date. Later debt payments are listed separately."
      />

      {!supabase ? (
        <Card>
          <p className="text-stone-800" role="alert">
            SpareTrack is not connected to the database.
          </p>
        </Card>
      ) : !user ? (
        <Card>
          <p className="text-stone-800" role="alert">
            You must be signed in to view daily sales.
          </p>
        </Card>
      ) : (
        <div className="space-y-6">
          <DateSelector
            preset={preset}
            customDate={customDate}
            onSelectPreset={selectPreset}
            onCustomDateChange={setCustomDate}
          />

          {state.status === 'loading' ? <DailySalesLoading date={selectedDate} /> : null}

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

          {state.status === 'ready' ? <DailySalesReady report={state.report} /> : null}
        </div>
      )}
    </>
  )
}

function DateSelector({
  preset,
  customDate,
  onSelectPreset,
  onCustomDateChange,
}: {
  preset: DatePreset
  customDate: string
  onSelectPreset: (preset: DatePreset) => void
  onCustomDateChange: (value: string) => void
}) {
  return (
    <Card>
      <div role="radiogroup" aria-label="Report date" className="grid grid-cols-3 gap-2">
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
        <div className="mt-4 max-w-xs">
          <Input
            id="daily-sales-custom-date"
            label="Date"
            type="date"
            value={customDate}
            onChange={(event) => onCustomDateChange(event.target.value)}
          />
        </div>
      ) : null}
    </Card>
  )
}

function DailySalesLoading({ date }: { date: string }) {
  return (
    <div className="flex items-center gap-3 text-stone-600" role="status" aria-live="polite">
      <span
        className="h-5 w-5 animate-spin rounded-full border-2 border-stone-300 border-t-amber-600"
        aria-hidden="true"
      />
      Loading sales for {formatSaleDate(date)}...
    </div>
  )
}

function DailySalesReady({ report }: { report: DailySalesReport }) {
  const { summary, sales, debtPayments } = report

  return (
    <div className="space-y-6">
      <section aria-label="Daily summary">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <SummaryCard
            label="Total Sales"
            value={formatCedis(summary.totalSales)}
            hint="Value of goods sold on this date"
          />
          <SummaryCard
            label="Amount Paid at Time of Sale"
            value={formatCedis(summary.amountPaidAtSale)}
            hint="Money received when the sale was recorded"
          />
          <SummaryCard
            label="Credit Generated"
            value={formatCedis(summary.creditGenerated)}
            hint="Outstanding created by sales this day"
          />
          <SummaryCard
            label="Number of Sales"
            value={String(summary.saleCount)}
            hint="Sales recorded on this date"
          />
        </div>
      </section>

      <Card title="Sales">
        {sales.length === 0 ? (
          <p className="text-stone-600">No sales were recorded on this date.</p>
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {sales.map((sale) => (
                <SaleCard key={sale.id} sale={sale} />
              ))}
            </div>

            <div className="hidden md:block">
              <Table>
                <TableHead>
                  <TableRow>
                    <TableHeader>Date</TableHeader>
                    <TableHeader>Items</TableHeader>
                    <TableHeader>Customer</TableHeader>
                    <TableHeader>Total</TableHeader>
                    <TableHeader>Paid</TableHeader>
                    <TableHeader>Outstanding</TableHeader>
                    <TableHeader>Status</TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {sales.map((sale) => (
                    <TableRow key={sale.id}>
                      <TableCell className="whitespace-nowrap">
                        {formatSaleDate(sale.saleDate)}
                      </TableCell>
                      <TableCell className="font-medium text-stone-900">
                        {sale.itemsLabel}
                      </TableCell>
                      <TableCell>{sale.customerLabel}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatCedis(sale.total)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatCedis(sale.paidAtSale)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatCedis(sale.outstandingAtSale)}
                      </TableCell>
                      <TableCell>
                        <PaymentStatusBadge status={sale.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </Card>

      <Card title="Debt Payments Received">
        <p className="mb-4 text-sm text-stone-600">
          Credit payments collected on this date. These are not added to that day's sales
          total.
        </p>
        {debtPayments.length === 0 ? (
          <p className="text-stone-600">No debt payments were received on this date.</p>
        ) : (
          <>
            <p className="mb-3 text-sm font-medium text-stone-800">
              Total received: {formatCedis(summary.debtPaymentsReceived)}
            </p>
            <div className="space-y-3 md:hidden">
              {debtPayments.map((payment) => (
                <article key={payment.id} className="rounded-xl border border-stone-200 p-4">
                  <p className="text-base font-semibold text-stone-900">{payment.customerName}</p>
                  <p className="mt-1 text-sm text-stone-600">
                    {payment.itemName ?? 'Related sale unavailable'}
                  </p>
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
                    <TableHeader>Customer</TableHeader>
                    <TableHeader>Item</TableHeader>
                    <TableHeader>Amount</TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {debtPayments.map((payment) => (
                    <TableRow key={payment.id}>
                      <TableCell>{payment.customerName}</TableCell>
                      <TableCell className="font-medium text-stone-900">
                        {payment.itemName ?? 'Unavailable'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatCedis(payment.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </Card>
    </div>
  )
}

function SaleCard({ sale }: { sale: DailySaleRow }) {
  return (
    <article className="rounded-xl border border-stone-200 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-semibold text-stone-900">{sale.itemsLabel}</p>
          <p className="mt-0.5 text-sm text-stone-600">{sale.customerLabel}</p>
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
          <dt className="text-stone-500">Items</dt>
          <dd className="tabular-nums text-stone-900">{sale.itemCount}</dd>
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
    </article>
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
