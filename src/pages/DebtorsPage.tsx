import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { PageHeader } from '../components/PageHeader'
import { ReceiptModal } from '../components/ReceiptModal'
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
import {
  listDebtors,
  matchesDebtorSearch,
  type Debtor,
  type DebtorTransaction,
} from '../lib/debtors'
import { getPaymentErrorMessage } from '../lib/payment-errors'
import {
  emptyPaymentForm,
  firstPaymentFormErrorField,
  validatePaymentForm,
  type PaymentFormErrors,
  type PaymentFormValues,
} from '../lib/payment-form'
import {
  listCustomerPayments,
  recordCustomerPayment,
  type CustomerPayment,
} from '../lib/payments'
import {
  receiptFromRecordedPayment,
  receiptsByPaymentId,
  type Receipt,
} from '../lib/receipts'
import { supabase } from '../lib/supabase'
import type { PaymentStatus } from '../types'
import { cn } from '../utils/cn'
import { formatCedis, formatSaleDate, localISODate } from '../utils/format'

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; debtors: Debtor[] }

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

export function DebtorsPage() {
  const { user } = useAuth()
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [selected, setSelected] = useState<Debtor | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setSearch(searchInput.trim())
    }, 250)

    return () => window.clearTimeout(timeoutId)
  }, [searchInput])

  useEffect(() => {
    if (!supabase || !user) {
      return
    }

    const userId = user.id
    let isCurrent = true
    setState({ status: 'loading' })

    void listDebtors(userId)
      .then((debtors) => {
        if (isCurrent) {
          setState({ status: 'ready', debtors })
        }
      })
      .catch(() => {
        if (isCurrent) {
          setState({
            status: 'error',
            message: 'Could not load your debtors. Try again.',
          })
        }
      })

    return () => {
      isCurrent = false
    }
  }, [reloadKey, user])

  const visibleDebtors = useMemo(() => {
    if (state.status !== 'ready') {
      return []
    }

    return state.debtors.filter((debtor) => matchesDebtorSearch(debtor, search))
  }, [search, state])

  function reload() {
    setState({ status: 'loading' })
    setReloadKey((current) => current + 1)
  }

  async function refreshAfterPayment() {
    if (!user) {
      return
    }

    const debtors = await listDebtors(user.id)
    setState({ status: 'ready', debtors })
    setSelected((current) => {
      if (!current) {
        return null
      }

      return debtors.find((debtor) => debtor.customerId === current.customerId) ?? null
    })
  }

  return (
    <>
      <PageHeader
        title="Debtors"
        description="Customers who currently owe money on credit sales."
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
            You must be signed in to view debtors.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          <Card>
            <Input
              id="debtors-search"
              label="Search"
              type="search"
              autoComplete="off"
              placeholder="Name or phone"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </Card>

          {state.status === 'loading' ? <DebtorsLoading /> : null}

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
            <DebtorsResults
              allDebtors={state.debtors}
              debtors={visibleDebtors}
              hasSearch={Boolean(search)}
              onSelect={setSelected}
            />
          ) : null}
        </div>
      )}

      {selected && user && !receipt ? (
        <DebtorDetailsModal
          debtor={selected}
          userId={user.id}
          onClose={() => setSelected(null)}
          onPaymentRecorded={refreshAfterPayment}
          onShowReceipt={setReceipt}
        />
      ) : null}

      {receipt ? <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} /> : null}
    </>
  )
}

function DebtorsLoading() {
  return (
    <div className="flex items-center gap-3 text-stone-600" role="status" aria-live="polite">
      <span
        className="h-5 w-5 animate-spin rounded-full border-2 border-stone-300 border-t-amber-600"
        aria-hidden="true"
      />
      Loading debtors...
    </div>
  )
}

function DebtorsResults({
  allDebtors,
  debtors,
  hasSearch,
  onSelect,
}: {
  allDebtors: Debtor[]
  debtors: Debtor[]
  hasSearch: boolean
  onSelect: (debtor: Debtor) => void
}) {
  if (allDebtors.length === 0) {
    return (
      <Card>
        <p className="text-stone-600">No outstanding debts</p>
      </Card>
    )
  }

  if (debtors.length === 0) {
    return (
      <Card>
        <p className="text-stone-600">
          {hasSearch ? 'No debtors match your search.' : 'No outstanding debts'}
        </p>
      </Card>
    )
  }

  return (
    <Card>
      <div className="space-y-3 md:hidden">
        {debtors.map((debtor) => (
          <DebtorCard key={debtor.customerId} debtor={debtor} onSelect={() => onSelect(debtor)} />
        ))}
      </div>

      <div className="hidden md:block">
        <Table>
          <TableHead>
            <TableRow>
              <TableHeader>Customer</TableHeader>
              <TableHeader>Phone</TableHeader>
              <TableHeader>Outstanding</TableHeader>
              <TableHeader>Total Purchases</TableHeader>
              <TableHeader>Total Paid</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {debtors.map((debtor) => (
              <TableRow
                key={debtor.customerId}
                className="cursor-pointer hover:bg-stone-50"
                tabIndex={0}
                aria-label={`View details for ${debtor.name}`}
                onClick={() => onSelect(debtor)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onSelect(debtor)
                  }
                }}
              >
                <TableCell className="text-base font-semibold text-stone-900">
                  {debtor.name}
                </TableCell>
                <TableCell className="whitespace-nowrap text-base">
                  {debtor.phone ?? '—'}
                </TableCell>
                <TableCell className="whitespace-nowrap text-base font-semibold text-amber-800">
                  {formatCedis(debtor.outstanding)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatCedis(debtor.totalPurchases)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatCedis(debtor.totalPaid)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  )
}

function DebtorCard({ debtor, onSelect }: { debtor: Debtor; onSelect: () => void }) {
  return (
    <button
      type="button"
      className="w-full rounded-xl border border-stone-200 p-4 text-left hover:bg-stone-50"
      onClick={onSelect}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-stone-900">{debtor.name}</h2>
          <p className="mt-1 text-base text-stone-600">{debtor.phone ?? 'No phone number'}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Outstanding</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-amber-800">
            {formatCedis(debtor.outstanding)}
          </p>
        </div>
      </div>
    </button>
  )
}

type PaymentHistoryState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; payments: CustomerPayment[] }

function DebtorDetailsModal({
  debtor,
  userId,
  onClose,
  onPaymentRecorded,
  onShowReceipt,
}: {
  debtor: Debtor
  userId: string
  onClose: () => void
  onPaymentRecorded: () => Promise<void>
  onShowReceipt: (receipt: Receipt) => void
}) {
  const [values, setValues] = useState<PaymentFormValues>(() => emptyPaymentForm(localISODate()))
  const [fieldErrors, setFieldErrors] = useState<PaymentFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [history, setHistory] = useState<PaymentHistoryState>({ status: 'loading' })
  const [historyKey, setHistoryKey] = useState(0)
  const submittingRef = useRef(false)
  const amountRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let isCurrent = true
    setHistory({ status: 'loading' })

    void listCustomerPayments(userId, debtor.customerId)
      .then((payments) => {
        if (isCurrent) {
          setHistory({ status: 'ready', payments })
        }
      })
      .catch(() => {
        if (isCurrent) {
          setHistory({
            status: 'error',
            message: 'Could not load payment history. Try again.',
          })
        }
      })

    return () => {
      isCurrent = false
    }
  }, [debtor.customerId, historyKey, userId])

  const historyReceipts = useMemo(
    () =>
      history.status === 'ready'
        ? receiptsByPaymentId({ name: debtor.name, phone: debtor.phone }, history.payments)
        : new Map<string, Receipt>(),
    [debtor.name, debtor.phone, history],
  )

  function showHistoryReceipt(paymentId: string) {
    const receipt = historyReceipts.get(paymentId)
    if (receipt) {
      onShowReceipt(receipt)
    }
  }

  function updateField<K extends keyof PaymentFormValues>(key: K, value: PaymentFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }))
    setFieldErrors((current) => ({ ...current, [key]: undefined }))
    setFormError(null)
  }

  function reloadHistory() {
    setHistory({ status: 'loading' })
    setHistoryKey((current) => current + 1)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submittingRef.current) {
      return
    }

    const result = validatePaymentForm(values, debtor.outstanding)
    if (!result.ok) {
      setFieldErrors(result.errors)
      const fieldId = firstPaymentFormErrorField(result.errors)
      if (fieldId) {
        document.getElementById(fieldId)?.focus()
      }
      return
    }

    submittingRef.current = true
    setIsSubmitting(true)
    setFormError(null)

    try {
      const recorded = await recordCustomerPayment({
        customerId: debtor.customerId,
        amount: result.draft.amount,
        paymentDate: result.draft.paymentDate,
      })
      const receipt = receiptFromRecordedPayment(
        { name: debtor.name, phone: debtor.phone },
        recorded,
        result.draft.paymentDate,
      )

      try {
        await onPaymentRecorded()
      } catch {
        setValues(emptyPaymentForm(result.draft.paymentDate))
        setFieldErrors({})
        setFormError(
          'Payment was recorded, but the debtor list could not be refreshed. Reload the page.',
        )
        reloadHistory()
        return
      }

      onShowReceipt(receipt)
    } catch (error) {
      setFormError(getPaymentErrorMessage(error))
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  return (
    <Modal
      open
      title={debtor.name}
      onClose={onClose}
      className="sm:max-w-3xl"
    >
      <dl className="space-y-3 text-base">
        <DetailRow label="Customer name" value={debtor.name} />
        <DetailRow label="Phone" value={debtor.phone ?? '—'} />
        <DetailRow label="Total purchases" value={formatCedis(debtor.totalPurchases)} />
        <DetailRow label="Total paid" value={formatCedis(debtor.totalPaid)} />
        <div className="flex justify-between gap-4 rounded-lg bg-amber-50 px-3 py-3">
          <dt className="text-stone-700">Outstanding balance</dt>
          <dd className="text-lg font-semibold tabular-nums text-amber-800">
            {formatCedis(debtor.outstanding)}
          </dd>
        </div>
      </dl>

      <section className="mt-6 rounded-xl border border-stone-200 bg-stone-50 p-4">
        <h3 className="text-base font-semibold text-stone-900">Record Payment</h3>
        <form className="mt-4 space-y-5" onSubmit={handleSubmit} noValidate>
          <div className="grid gap-4">
            <Input
              ref={amountRef}
              id="amount-paid"
              name="amountPaid"
              label="Amount Paid"
              prefix="GH₵"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={values.amountPaid}
              onChange={(event) => updateField('amountPaid', event.target.value)}
              error={fieldErrors.amountPaid}
              disabled={isSubmitting}
            />
            <Input
              id="payment-date"
              name="paymentDate"
              label="Payment Date"
              type="date"
              value={values.paymentDate}
              onChange={(event) => updateField('paymentDate', event.target.value)}
              error={fieldErrors.paymentDate}
              disabled={isSubmitting}
            />
          </div>

          {formError ? (
            <p className="text-sm text-red-600" role="alert">
              {formError}
            </p>
          ) : null}

          <Button
            type="submit"
            size="lg"
            className="w-full sm:w-auto"
            disabled={isSubmitting || debtor.outstanding <= 0}
          >
            {isSubmitting ? 'Recording…' : 'Record Payment'}
          </Button>
        </form>
      </section>

      <h3 className="mt-6 text-base font-semibold text-stone-900">Credit transactions</h3>
      <div className="mt-3">
        <div className="space-y-3 md:hidden">
          {debtor.transactions.map((sale) => (
            <article key={sale.id} className="rounded-xl border border-stone-200 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-stone-900">{sale.itemsLabel}</p>
                  <p className="mt-0.5 text-sm text-stone-500">{formatSaleDate(sale.saleDate)}</p>
                </div>
                <PaymentStatusBadge status={sale.status} />
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-stone-500">Total</dt>
                  <dd className="font-medium tabular-nums text-stone-900">
                    {formatCedis(sale.total)}
                  </dd>
                </div>
                <div>
                  <dt className="text-stone-500">Paid</dt>
                  <dd className="tabular-nums text-stone-900">{formatCedis(sale.paid)}</dd>
                </div>
                <div>
                  <dt className="text-stone-500">Owed</dt>
                  <dd className="font-medium tabular-nums text-amber-800">
                    {formatCedis(sale.outstanding)}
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
                <TableHeader>Date</TableHeader>
                <TableHeader>Items</TableHeader>
                <TableHeader>Total</TableHeader>
                <TableHeader>Paid</TableHeader>
                <TableHeader>Outstanding</TableHeader>
                <TableHeader>Status</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {debtor.transactions.map((sale) => (
                <TransactionRow key={sale.id} sale={sale} />
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <h3 className="mt-6 text-base font-semibold text-stone-900">Payment history</h3>
      <div className="mt-3">
        {history.status === 'loading' ? (
          <p className="text-sm text-stone-600" role="status" aria-live="polite">
            Loading payment history...
          </p>
        ) : null}

        {history.status === 'error' ? (
          <div>
            <p className="text-sm text-stone-800" role="alert">
              {history.message}
            </p>
            <Button className="mt-3" variant="secondary" size="sm" onClick={reloadHistory}>
              Try again
            </Button>
          </div>
        ) : null}

        {history.status === 'ready' && history.payments.length === 0 ? (
          <p className="text-sm text-stone-600">No payments recorded yet.</p>
        ) : null}

        {history.status === 'ready' && history.payments.length > 0 ? (
          <>
            <div className="space-y-3 md:hidden">
              {history.payments.map((payment) => (
                <article key={payment.id} className="rounded-xl border border-stone-200 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-stone-900">
                        {payment.itemName ?? 'Unavailable'}
                      </p>
                      <p className="mt-0.5 text-sm text-stone-500">
                        {formatSaleDate(payment.paymentDate)}
                      </p>
                    </div>
                    <p className="shrink-0 text-base font-semibold tabular-nums text-stone-900">
                      {formatCedis(payment.amount)}
                    </p>
                  </div>
                  <Button
                    className="mt-3 w-full"
                    variant="secondary"
                    size="sm"
                    onClick={() => showHistoryReceipt(payment.id)}
                  >
                    View receipt
                  </Button>
                </article>
              ))}
            </div>
            <div className="hidden md:block">
              <Table>
                <TableHead>
                  <TableRow>
                    <TableHeader>Date</TableHeader>
                    <TableHeader>Amount</TableHeader>
                    <TableHeader>Related sale/item</TableHeader>
                    <TableHeader>
                      <span className="sr-only">Receipt</span>
                    </TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {history.payments.map((payment) => (
                    <TableRow key={payment.id}>
                      <TableCell className="whitespace-nowrap">
                        {formatSaleDate(payment.paymentDate)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatCedis(payment.amount)}
                      </TableCell>
                      <TableCell className="font-medium text-stone-900">
                        {payment.itemName ?? 'Unavailable'}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => showHistoryReceipt(payment.id)}
                        >
                          Receipt
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  )
}

function TransactionRow({ sale }: { sale: DebtorTransaction }) {
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">{formatSaleDate(sale.saleDate)}</TableCell>
      <TableCell className="font-medium text-stone-900">{sale.itemsLabel}</TableCell>
      <TableCell className="whitespace-nowrap">{formatCedis(sale.total)}</TableCell>
      <TableCell className="whitespace-nowrap">{formatCedis(sale.paid)}</TableCell>
      <TableCell className="whitespace-nowrap">{formatCedis(sale.outstanding)}</TableCell>
      <TableCell>
        <PaymentStatusBadge status={sale.status} />
      </TableCell>
    </TableRow>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-stone-500">{label}</dt>
      <dd className="font-medium tabular-nums text-stone-900">{value}</dd>
    </div>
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
