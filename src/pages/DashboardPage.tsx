import { useCallback, useEffect, useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import { SummaryCard } from '../components/SummaryCard'
import { Button, ButtonLink } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/Table'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import { saleItemsLabel } from '../lib/sale-items'
import type { PaymentStatus, SaleItem } from '../types'
import { cn } from '../utils/cn'
import { formatCedis, formatSaleDate, localISODate, toNumber } from '../utils/format'

type DashboardSummary = {
  totalSales: number
  amountCollected: number
  amountOwed: number
  saleCount: number
}

type RecentSale = {
  id: string
  customer_id: string | null
  total_amount: number | string
  amount_paid: number | string
  outstanding_amount: number | string
  payment_status: PaymentStatus
  sale_date: string
  customers: { name: string } | null
  sale_items: Array<Pick<SaleItem, 'item_name'>> | null
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; summary: DashboardSummary; recentSales: RecentSale[] }

const TODAY_SALE_COLUMNS = 'total_amount, amount_paid, outstanding_amount' as const

const RECENT_SALE_COLUMNS =
  'id, customer_id, total_amount, amount_paid, outstanding_amount, payment_status, sale_date, customers(name), sale_items(item_name)' as const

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

function emptySummary(): DashboardSummary {
  return {
    totalSales: 0,
    amountCollected: 0,
    amountOwed: 0,
    saleCount: 0,
  }
}

function customerLabel(sale: RecentSale): string {
  if (sale.customer_id === null) {
    return 'Cash Sale'
  }

  const name = sale.customers?.name?.trim()
  return name || 'Unknown customer'
}

export function DashboardPage() {
  const { user } = useAuth()
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  const reload = useCallback(() => {
    setState({ status: 'loading' })
    setReloadKey((current) => current + 1)
  }, [])

  useEffect(() => {
    if (!supabase || !user) {
      return
    }

    const client = supabase
    const userId = user.id
    let isCurrent = true

    async function loadDashboard() {
      const today = localISODate()

      const [todayResult, recentResult] = await Promise.all([
        client
          .from('sales')
          .select(TODAY_SALE_COLUMNS)
          .eq('user_id', userId)
          .eq('sale_date', today),
        client
          .from('sales')
          .select(RECENT_SALE_COLUMNS)
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(10),
      ])

      if (!isCurrent) {
        return
      }

      if (todayResult.error || recentResult.error) {
        setState({
          status: 'error',
          message: 'Could not load your sales. Try again.',
        })
        return
      }

      const summary = (todayResult.data ?? []).reduce((totals, sale) => {
        totals.totalSales += toNumber(sale.total_amount)
        totals.amountCollected += toNumber(sale.amount_paid)
        totals.amountOwed += toNumber(sale.outstanding_amount)
        totals.saleCount += 1
        return totals
      }, emptySummary())

      setState({
        status: 'ready',
        summary,
        recentSales: (recentResult.data ?? []) as RecentSale[],
      })
    }

    void loadDashboard()

    return () => {
      isCurrent = false
    }
  }, [reloadKey, user])

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Today's goods sold, cash collected, and amounts still owed."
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
            You must be signed in to view the dashboard.
          </p>
        </Card>
      ) : (
        <>
          {state.status === 'loading' ? <DashboardLoading /> : null}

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
            <DashboardReady summary={state.summary} recentSales={state.recentSales} />
          ) : null}
        </>
      )}
    </>
  )
}

function DashboardLoading() {
  return (
    <div className="flex items-center gap-3 text-stone-600" role="status" aria-live="polite">
      <span
        className="h-5 w-5 animate-spin rounded-full border-2 border-stone-300 border-t-amber-600"
        aria-hidden="true"
      />
      Loading today's sales...
    </div>
  )
}

function DashboardReady({
  summary,
  recentSales,
}: {
  summary: DashboardSummary
  recentSales: RecentSale[]
}) {
  const hasSalesToday = summary.saleCount > 0

  return (
    <div className="space-y-6">
      <section aria-label="Today's summary">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <SummaryCard
            label="Today's Sales"
            value={formatCedis(summary.totalSales)}
            hint="Value of goods sold today"
          />
          <SummaryCard
            label="Amount Collected Today"
            value={formatCedis(summary.amountCollected)}
            hint="Money received from today's sales"
          />
          <SummaryCard
            label="Amount Owed"
            value={formatCedis(summary.amountOwed)}
            hint="Outstanding from today's sales"
          />
          <SummaryCard
            label="Number of Sales"
            value={String(summary.saleCount)}
            hint="Sales recorded today"
          />
        </div>
      </section>

      {!hasSalesToday ? <EmptyTodayState /> : null}

      <Card title="Recent sales">
        {recentSales.length === 0 ? (
          <p className="text-stone-600">No sales have been recorded yet.</p>
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {recentSales.map((sale) => (
                <RecentSaleCard key={sale.id} sale={sale} />
              ))}
            </div>
            <div className="hidden md:block">
              <Table>
                <TableHead>
                  <TableRow>
                    <TableHeader>Items</TableHeader>
                    <TableHeader>Customer</TableHeader>
                    <TableHeader>Total</TableHeader>
                    <TableHeader>Paid</TableHeader>
                    <TableHeader>Owed</TableHeader>
                    <TableHeader>Status</TableHeader>
                    <TableHeader>Date</TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {recentSales.map((sale) => (
                    <TableRow key={sale.id}>
                      <TableCell className="font-medium text-stone-900">
                        {saleItemsLabel(sale.sale_items ?? [])}
                      </TableCell>
                      <TableCell>{customerLabel(sale)}</TableCell>
                      <TableCell>{formatCedis(sale.total_amount)}</TableCell>
                      <TableCell>{formatCedis(sale.amount_paid)}</TableCell>
                      <TableCell>{formatCedis(sale.outstanding_amount)}</TableCell>
                      <TableCell>
                        <PaymentStatusBadge status={sale.payment_status} />
                      </TableCell>
                      <TableCell>{formatSaleDate(sale.sale_date)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </Card>

      <Card title="Quick actions">
        <div className="grid gap-3 sm:flex sm:flex-wrap">
          <ButtonLink to="/sales/new" size="lg" className="w-full sm:w-auto">
            Record Sale
          </ButtonLink>
          <ButtonLink to="/sales" variant="secondary" className="w-full sm:w-auto">
            View Sales
          </ButtonLink>
          <ButtonLink to="/debtors" variant="secondary" className="w-full sm:w-auto">
            View Debtors
          </ButtonLink>
          <ButtonLink to="/reports" variant="secondary" className="w-full sm:w-auto">
            Reports
          </ButtonLink>
        </div>
      </Card>
    </div>
  )
}

function RecentSaleCard({ sale }: { sale: RecentSale }) {
  return (
    <article className="rounded-xl border border-stone-200 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-stone-900">
            {saleItemsLabel(sale.sale_items ?? [])}
          </h3>
          <p className="mt-0.5 text-sm text-stone-500">
            {customerLabel(sale)} · {formatSaleDate(sale.sale_date)}
          </p>
        </div>
        <PaymentStatusBadge status={sale.payment_status} />
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        <div>
          <dt className="text-xs text-stone-500">Total</dt>
          <dd className="font-semibold tabular-nums text-stone-900">
            {formatCedis(sale.total_amount)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-stone-500">Paid</dt>
          <dd className="tabular-nums text-stone-900">{formatCedis(sale.amount_paid)}</dd>
        </div>
        <div>
          <dt className="text-xs text-stone-500">Owed</dt>
          <dd className="font-medium tabular-nums text-amber-800">
            {formatCedis(sale.outstanding_amount)}
          </dd>
        </div>
      </dl>
    </article>
  )
}

function EmptyTodayState() {
  return (
    <Card>
      <h2 className="text-lg font-semibold text-stone-900">No sales recorded today</h2>
      <p className="mt-2 max-w-xl text-stone-600">
        Record a sale to see today's totals. Today's Sales is the value of goods sold.
        Amount Collected is money received from those sales. Amount Owed is what is still
        outstanding.
      </p>
      <ButtonLink to="/sales/new" size="lg" className="mt-4 w-full sm:w-fit">
        Record Sale
      </ButtonLink>
    </Card>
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
