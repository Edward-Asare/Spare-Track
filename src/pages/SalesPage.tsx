import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { SaleItemsEditor } from '../components/SaleItemsEditor'
import { PageHeader } from '../components/PageHeader'
import { ReceiptModal } from '../components/ReceiptModal'
import { Button, ButtonLink } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Select } from '../components/ui/Select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/Table'
import { useAuth } from '../hooks/useAuth'
import { listCustomerPayments, type CustomerPayment } from '../lib/payments'
import { receiptFromSale, receiptsByPaymentId, type Receipt } from '../lib/receipts'
import { getSaleErrorMessage } from '../lib/sale-errors'
import { formatSaleItemLine } from '../lib/sale-items'
import {
  deriveSaleTotals,
  firstSaleFormErrorField,
  formValuesFromSale,
  createEmptySaleLine,
  PAYMENT_OPTIONS,
  validateSaleForm,
  type PaymentMode,
  type SaleFormErrors,
  type SaleFormValues,
  type SaleLineValues,
} from '../lib/sale-form'
import {
  deleteSale,
  escapeIlike,
  listSales,
  saleCustomerName,
  saleCustomerPhone,
  saleItemsLabel,
  updateSale,
  type SaleFilters,
  type SaleWithCustomer,
} from '../lib/sales'
import { supabase } from '../lib/supabase'
import type { Customer, PaymentStatus } from '../types'
import { cn } from '../utils/cn'
import { formatCedis, formatSaleDate } from '../utils/format'

type CustomerMatch = Pick<Customer, 'id' | 'name' | 'phone'>

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; sales: SaleWithCustomer[] }

type Dialog =
  | { type: 'none' }
  | { type: 'details'; sale: SaleWithCustomer }
  | { type: 'edit'; sale: SaleWithCustomer }
  | { type: 'delete'; sale: SaleWithCustomer }
  | { type: 'sale-receipt'; sale: SaleWithCustomer }
  | { type: 'payment-receipt'; sale: SaleWithCustomer; receipt: Receipt }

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

export function SalesPage() {
  const { user } = useAuth()
  const [searchInput, setSearchInput] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [dialog, setDialog] = useState<Dialog>({ type: 'none' })

  const filters = useMemo<SaleFilters>(
    () => ({ search, dateFrom, dateTo, paymentStatus }),
    [search, dateFrom, dateTo, paymentStatus],
  )
  const hasActiveFilters = Boolean(
    search || dateFrom || dateTo || paymentStatus !== 'all',
  )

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

    void listSales(userId, filters)
      .then((sales) => {
        if (isCurrent) {
          setState({ status: 'ready', sales })
        }
      })
      .catch(() => {
        if (isCurrent) {
          setState({
            status: 'error',
            message: 'Could not load your sales. Try again.',
          })
        }
      })

    return () => {
      isCurrent = false
    }
  }, [filters, reloadKey, user])

  function reload() {
    setState({ status: 'loading' })
    setReloadKey((current) => current + 1)
  }

  function clearFilters() {
    setSearchInput('')
    setSearch('')
    setDateFrom('')
    setDateTo('')
    setPaymentStatus('all')
  }

  function closeDialog() {
    setDialog({ type: 'none' })
  }

  return (
    <>
      <div className="mb-5 flex flex-col gap-4 sm:mb-6 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader
          className="mb-0"
          title="Sales"
          description="Search and manage cash and credit sales."
        />
        <ButtonLink to="/sales/new" size="lg" className="w-full shrink-0 sm:mt-1 sm:w-auto">
          Record Sale
        </ButtonLink>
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
            You must be signed in to view sales.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          <Card>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2 lg:col-span-4">
                <Input
                  id="sales-search"
                  label="Search"
                  type="search"
                  autoComplete="off"
                  placeholder="Item, customer, or phone"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                />
              </div>
              <Input
                id="sales-date-from"
                label="From"
                type="date"
                value={dateFrom}
                onChange={(event) => setDateFrom(event.target.value)}
              />
              <Input
                id="sales-date-to"
                label="To"
                type="date"
                value={dateTo}
                onChange={(event) => setDateTo(event.target.value)}
              />
              <Select
                id="sales-payment-status"
                label="Payment status"
                value={paymentStatus}
                onChange={(event) =>
                  setPaymentStatus(event.target.value as PaymentStatus | 'all')
                }
              >
                <option value="all">All</option>
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="unpaid">Unpaid</option>
              </Select>
              {hasActiveFilters ? (
                <div className="flex items-end">
                  <Button variant="secondary" className="w-full" onClick={clearFilters}>
                    Clear filters
                  </Button>
                </div>
              ) : null}
            </div>
          </Card>

          {state.status === 'loading' ? <SalesLoading /> : null}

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
            <SalesResults
              sales={state.sales}
              hasActiveFilters={hasActiveFilters}
              onView={(sale) => setDialog({ type: 'details', sale })}
              onEdit={(sale) => setDialog({ type: 'edit', sale })}
              onDelete={(sale) => setDialog({ type: 'delete', sale })}
              onReceipt={(sale) => setDialog({ type: 'sale-receipt', sale })}
            />
          ) : null}
        </div>
      )}

      {dialog.type === 'details' && user ? (
        <SaleDetailsModal
          sale={dialog.sale}
          userId={user.id}
          onClose={closeDialog}
          onEdit={() => setDialog({ type: 'edit', sale: dialog.sale })}
          onSaleReceipt={() => setDialog({ type: 'sale-receipt', sale: dialog.sale })}
          onPaymentReceipt={(receipt) =>
            setDialog({ type: 'payment-receipt', sale: dialog.sale, receipt })
          }
        />
      ) : null}

      {dialog.type === 'sale-receipt' && user ? (
        <SaleReceiptDialog sale={dialog.sale} userId={user.id} onClose={closeDialog} />
      ) : null}

      {dialog.type === 'payment-receipt' ? (
        <ReceiptModal
          receipt={dialog.receipt}
          onClose={() => setDialog({ type: 'details', sale: dialog.sale })}
        />
      ) : null}

      {dialog.type === 'edit' && user ? (
        <EditSaleModal
          sale={dialog.sale}
          userId={user.id}
          onClose={closeDialog}
          onSaved={() => {
            closeDialog()
            reload()
          }}
        />
      ) : null}

      {dialog.type === 'delete' && user ? (
        <DeleteSaleModal
          sale={dialog.sale}
          userId={user.id}
          onClose={closeDialog}
          onDeleted={() => {
            closeDialog()
            reload()
          }}
        />
      ) : null}
    </>
  )
}

function SalesLoading() {
  return (
    <div className="flex items-center gap-3 text-stone-600" role="status" aria-live="polite">
      <span
        className="h-5 w-5 animate-spin rounded-full border-2 border-stone-300 border-t-amber-600"
        aria-hidden="true"
      />
      Loading sales...
    </div>
  )
}

function SalesResults({
  sales,
  hasActiveFilters,
  onView,
  onEdit,
  onDelete,
  onReceipt,
}: {
  sales: SaleWithCustomer[]
  hasActiveFilters: boolean
  onView: (sale: SaleWithCustomer) => void
  onEdit: (sale: SaleWithCustomer) => void
  onDelete: (sale: SaleWithCustomer) => void
  onReceipt: (sale: SaleWithCustomer) => void
}) {
  if (sales.length === 0) {
    return (
      <Card>
        {hasActiveFilters ? (
          <p className="text-stone-600">No sales match your search.</p>
        ) : (
          <>
            <h2 className="text-base font-semibold text-stone-900">No sales yet</h2>
            <p className="mt-2 text-stone-600">Record a sale to see it in your history.</p>
            <ButtonLink to="/sales/new" size="lg" className="mt-4 w-full sm:w-fit">
              Record Sale
            </ButtonLink>
          </>
        )}
      </Card>
    )
  }

  return (
    <Card>
      <div className="space-y-3 md:hidden">
        {sales.map((sale) => (
          <SaleCard
            key={sale.id}
            sale={sale}
            onView={() => onView(sale)}
            onEdit={() => onEdit(sale)}
            onDelete={() => onDelete(sale)}
            onReceipt={() => onReceipt(sale)}
          />
        ))}
      </div>

      <div className="hidden md:block">
        <Table>
          <TableHead>
            <TableRow>
              <TableHeader>Date</TableHeader>
              <TableHeader>Customer</TableHeader>
              <TableHeader>Items</TableHeader>
              <TableHeader>Total</TableHeader>
              <TableHeader>Paid</TableHeader>
              <TableHeader>Outstanding</TableHeader>
              <TableHeader>Status</TableHeader>
              <TableHeader>
                <span className="sr-only">Actions</span>
              </TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {sales.map((sale) => (
              <TableRow key={sale.id}>
                <TableCell className="whitespace-nowrap">
                  {formatSaleDate(sale.sale_date)}
                </TableCell>
                <TableCell>
                  <CustomerCell sale={sale} />
                </TableCell>
                <TableCell className="font-medium text-stone-900">
                  {saleItemsLabel(sale.sale_items)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatCedis(sale.total_amount)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatCedis(sale.amount_paid)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatCedis(sale.outstanding_amount)}
                </TableCell>
                <TableCell>
                  <PaymentStatusBadge status={sale.payment_status} />
                </TableCell>
                <TableCell>
                  <SaleActions
                    compact
                    onView={() => onView(sale)}
                    onEdit={() => onEdit(sale)}
                    onDelete={() => onDelete(sale)}
                    onReceipt={() => onReceipt(sale)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  )
}

function SaleCard({
  sale,
  onView,
  onEdit,
  onDelete,
  onReceipt,
}: {
  sale: SaleWithCustomer
  onView: () => void
  onEdit: () => void
  onDelete: () => void
  onReceipt: () => void
}) {
  const phone = saleCustomerPhone(sale)

  return (
    <article className="rounded-xl border border-stone-200 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-stone-900">
            {saleItemsLabel(sale.sale_items)}
          </h2>
          <p className="mt-0.5 text-sm text-stone-500">{formatSaleDate(sale.sale_date)}</p>
        </div>
        <PaymentStatusBadge status={sale.payment_status} />
      </div>

      <p className="mt-3 text-2xl font-semibold tabular-nums text-stone-900">
        {formatCedis(sale.total_amount)}
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div>
          <dt className="text-stone-500">Amount Paid</dt>
          <dd className="tabular-nums text-stone-900">{formatCedis(sale.amount_paid)}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Outstanding</dt>
          <dd className="font-medium tabular-nums text-amber-800">
            {formatCedis(sale.outstanding_amount)}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-stone-500">Customer</dt>
          <dd className="text-stone-900">
            {saleCustomerName(sale)}
            {phone ? <span className="mt-0.5 block text-stone-500">{phone}</span> : null}
          </dd>
        </div>
      </dl>

      <div className="mt-4">
        <SaleActions onView={onView} onEdit={onEdit} onDelete={onDelete} onReceipt={onReceipt} />
      </div>
    </article>
  )
}

function CustomerCell({ sale }: { sale: SaleWithCustomer }) {
  const phone = saleCustomerPhone(sale)

  return (
    <div>
      <div>{saleCustomerName(sale)}</div>
      {phone ? <div className="text-xs text-stone-500">{phone}</div> : null}
    </div>
  )
}

function SaleActions({
  compact = false,
  onView,
  onEdit,
  onDelete,
  onReceipt,
}: {
  compact?: boolean
  onView: () => void
  onEdit: () => void
  onDelete: () => void
  onReceipt: () => void
}) {
  const size = compact ? 'sm' : 'md'

  return (
    <div className={compact ? 'flex flex-wrap gap-2' : 'grid grid-cols-2 gap-2'}>
      <Button size={size} variant="secondary" onClick={onView}>
        View
      </Button>
      <Button size={size} variant="secondary" onClick={onReceipt}>
        Receipt
      </Button>
      <Button size={size} variant="secondary" onClick={onEdit}>
        Edit
      </Button>
      <Button size={size} variant="danger" onClick={onDelete}>
        Delete
      </Button>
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

type SalePaymentsState =
  | { status: 'loading' }
  | { status: 'error' }
  | {
      status: 'ready'
      /** Debt payments recorded against this sale after it was made. */
      payments: CustomerPayment[]
      /** Full payment receipts (grouped across sales), keyed by payment id. */
      receipts: Map<string, Receipt>
    }

function useSalePayments(userId: string, sale: SaleWithCustomer, reloadKey = 0): SalePaymentsState {
  const customerId = sale.customer_id
  const [state, setState] = useState<SalePaymentsState>(() =>
    customerId === null
      ? { status: 'ready', payments: [], receipts: new Map() }
      : { status: 'loading' },
  )

  useEffect(() => {
    if (customerId === null) {
      return
    }

    let isCurrent = true
    setState({ status: 'loading' })

    // Load all of the customer's payments: one payment can be split across several
    // sales, and its receipt must show the whole payment, not only this sale's share.
    void listCustomerPayments(userId, customerId)
      .then((customerPayments) => {
        if (!isCurrent) {
          return
        }
        const receipts = receiptsByPaymentId(
          { name: saleCustomerName(sale), phone: saleCustomerPhone(sale) },
          customerPayments,
        )
        setState({
          status: 'ready',
          payments: customerPayments.filter((payment) => payment.saleId === sale.id),
          receipts,
        })
      })
      .catch(() => {
        if (isCurrent) {
          setState({ status: 'error' })
        }
      })

    return () => {
      isCurrent = false
    }
  }, [customerId, reloadKey, sale, userId])

  return state
}

function SaleReceiptDialog({
  sale,
  userId,
  onClose,
}: {
  sale: SaleWithCustomer
  userId: string
  onClose: () => void
}) {
  const [reloadKey, setReloadKey] = useState(0)
  const payments = useSalePayments(userId, sale, reloadKey)
  const receipt = useMemo(
    () => (payments.status === 'ready' ? receiptFromSale(sale, payments.payments) : null),
    [payments, sale],
  )

  if (receipt) {
    return <ReceiptModal receipt={receipt} onClose={onClose} />
  }

  return (
    <Modal open title="Sales receipt" onClose={onClose}>
      {payments.status === 'error' ? (
        <div>
          <p className="text-stone-800" role="alert">
            Could not prepare the receipt. Try again.
          </p>
          <Button className="mt-4" variant="secondary" onClick={() => setReloadKey((key) => key + 1)}>
            Try again
          </Button>
        </div>
      ) : (
        <p className="text-stone-600" role="status" aria-live="polite">
          Preparing receipt...
        </p>
      )}
    </Modal>
  )
}

function SaleDetailsModal({
  sale,
  userId,
  onClose,
  onEdit,
  onSaleReceipt,
  onPaymentReceipt,
}: {
  sale: SaleWithCustomer
  userId: string
  onClose: () => void
  onEdit: () => void
  onSaleReceipt: () => void
  onPaymentReceipt: (receipt: Receipt) => void
}) {
  const phone = saleCustomerPhone(sale)
  const payments = useSalePayments(userId, sale)

  return (
    <Modal open title="Sale details" onClose={onClose}>
      <dl className="space-y-2 text-sm">
        <DetailRow label="Date" value={formatSaleDate(sale.sale_date)} />
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Customer</dt>
          <dd className="text-right font-medium text-stone-900">
            {phone ? `${saleCustomerName(sale)} · ${phone}` : saleCustomerName(sale)}
          </dd>
        </div>
      </dl>
      <h3 className="mt-4 text-sm font-semibold text-stone-900">Items</h3>
      <ul className="mt-2 space-y-2 text-sm">
        {sale.sale_items.map((item) => (
          <li key={item.id} className="flex justify-between gap-3">
            <span className="text-stone-800">{formatSaleItemLine(item)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-2 text-sm">
        <DetailRow label="Total" value={formatCedis(sale.total_amount)} />
        <DetailRow label="Amount Paid" value={formatCedis(sale.amount_paid)} />
        <DetailRow label="Outstanding" value={formatCedis(sale.outstanding_amount)} />
        <div className="flex items-center justify-between gap-4">
          <dt className="text-stone-500">Payment Status</dt>
          <dd>
            <PaymentStatusBadge status={sale.payment_status} />
          </dd>
        </div>
      </dl>

      {sale.customer_id !== null ? (
        <>
          <h3 className="mt-5 text-sm font-semibold text-stone-900">Payments since sale</h3>
          <div className="mt-2 text-sm">
            {payments.status === 'loading' ? (
              <p className="text-stone-600" role="status" aria-live="polite">
                Loading payments...
              </p>
            ) : null}
            {payments.status === 'error' ? (
              <p className="text-stone-800" role="alert">
                Could not load payments for this sale.
              </p>
            ) : null}
            {payments.status === 'ready' && payments.payments.length === 0 ? (
              <p className="text-stone-600">No payments recorded since the sale.</p>
            ) : null}
            {payments.status === 'ready' && payments.payments.length > 0 ? (
              <ul className="divide-y divide-stone-100">
                {payments.payments.map((payment) => {
                  const receipt = payments.receipts.get(payment.id)
                  return (
                    <li key={payment.id} className="flex items-center justify-between gap-3 py-2">
                      <div>
                        <p className="font-medium tabular-nums text-stone-900">
                          {formatCedis(payment.amount)}
                        </p>
                        <p className="text-stone-500">{formatSaleDate(payment.paymentDate)}</p>
                      </div>
                      {receipt ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onPaymentReceipt(receipt)}
                        >
                          Receipt
                        </Button>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>
        </>
      ) : null}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        <Button className="w-full sm:w-auto" variant="secondary" onClick={onSaleReceipt}>
          Sales receipt
        </Button>
        <Button className="w-full sm:w-auto" onClick={onEdit}>
          Edit
        </Button>
      </div>
    </Modal>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-stone-500">{label}</dt>
      <dd className="font-medium text-stone-900">{value}</dd>
    </div>
  )
}

function EditSaleModal({
  sale,
  userId,
  onClose,
  onSaved,
}: {
  sale: SaleWithCustomer
  userId: string
  onClose: () => void
  onSaved: () => void
}) {
  const [values, setValues] = useState<SaleFormValues>(() =>
    formValuesFromSale({
      items: sale.sale_items,
      paymentStatus: sale.payment_status,
      amountPaid: sale.amount_paid,
      customerName: sale.customers?.name?.trim() ?? '',
      customerPhone: sale.customers?.phone ?? null,
    }),
  )
  const [fieldErrors, setFieldErrors] = useState<SaleFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [matches, setMatches] = useState<CustomerMatch[]>([])
  const [hideSuggestions, setHideSuggestions] = useState(true)

  const totals = useMemo(() => deriveSaleTotals(values), [values])
  const needsCustomer = values.paymentMode !== 'paid' || Boolean(sale.customer_id)
  const showAmountPaid = values.paymentMode === 'partial'
  const customerQuery = values.customerName.trim()
  const visibleMatches =
    needsCustomer && !hideSuggestions && customerQuery.length >= 2 ? matches : []

  useEffect(() => {
    if (!needsCustomer || hideSuggestions || !supabase) {
      return
    }

    if (customerQuery.length < 2) {
      return
    }

    const client = supabase
    let isCurrent = true

    const timeoutId = window.setTimeout(() => {
      void client
        .from('customers')
        .select('id, name, phone')
        .eq('user_id', userId)
        .ilike('name', `%${escapeIlike(customerQuery)}%`)
        .order('name')
        .limit(8)
        .then(({ data }) => {
          if (isCurrent) {
            setMatches(data ?? [])
          }
        })
    }, 250)

    return () => {
      isCurrent = false
      window.clearTimeout(timeoutId)
    }
  }, [customerQuery, hideSuggestions, needsCustomer, userId])

  function updateField<K extends keyof SaleFormValues>(key: K, value: SaleFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }))
    setFieldErrors((current) => ({ ...current, [key]: undefined, form: undefined }))
    setFormError(null)

    if (key === 'customerName') {
      setHideSuggestions(false)
    }
  }

  function updateItem(index: number, patch: Partial<SaleLineValues>) {
    setValues((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    }))
    setFieldErrors((current) => ({
      ...current,
      items: undefined,
      form: undefined,
    }))
    setFormError(null)
  }

  function handleAddItem() {
    setValues((current) => ({
      ...current,
      items: [...current.items, createEmptySaleLine()],
    }))
    setFieldErrors((current) => ({ ...current, items: undefined, form: undefined }))
    setFormError(null)
  }

  function handleRemoveItem(index: number) {
    setValues((current) => ({
      ...current,
      items: current.items.filter((_, itemIndex) => itemIndex !== index),
    }))
    setFieldErrors((current) => ({ ...current, items: undefined, form: undefined }))
    setFormError(null)
  }

  function handleSelectCustomer(customer: CustomerMatch) {
    setValues((current) => ({
      ...current,
      customerName: customer.name,
      customerPhone: customer.phone ?? '',
    }))
    setFieldErrors((current) => ({ ...current, customerName: undefined }))
    setMatches([])
    setHideSuggestions(true)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (isSubmitting) {
      return
    }

    const result = validateSaleForm(values)
    if (!result.ok) {
      setFieldErrors(result.errors)
      setFormError(result.errors.form ?? result.errors.items ?? null)
      const fieldId = firstSaleFormErrorField(result.errors)
      if (fieldId) {
        document.getElementById(`edit-${fieldId}`)?.focus()
      }
      return
    }

    setIsSubmitting(true)
    setFormError(null)

    try {
      await updateSale({
        saleId: sale.id,
        userId,
        draft: result.draft,
      })
      onSaved()
    } catch (error) {
      setFormError(getSaleErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Modal
      open
      title="Edit sale"
      onClose={isSubmitting ? () => undefined : onClose}
      className="sm:max-w-xl"
    >
      <form className="space-y-5" onSubmit={(event) => void handleSubmit(event)} noValidate>
        {formError ? (
          <p
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            role="alert"
          >
            {formError}
          </p>
        ) : null}

        <SaleItemsEditor
          items={values.items}
          lineTotals={totals.lineTotals}
          itemErrors={fieldErrors.itemErrors}
          itemsError={fieldErrors.items}
          disabled={isSubmitting}
          idPrefix="edit-"
          onChangeItem={updateItem}
          onAddItem={handleAddItem}
          onRemoveItem={handleRemoveItem}
        />

        <Select
          id="edit-payment-status"
          label="Payment status"
          value={values.paymentMode}
          disabled={isSubmitting}
          onChange={(event) => updateField('paymentMode', event.target.value as PaymentMode)}
        >
          {PAYMENT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>

        {showAmountPaid ? (
          <Input
            id="edit-amount-paid"
            name="amountPaid"
            label="Amount paid"
            prefix="GH₵"
            inputMode="decimal"
            autoComplete="off"
            value={values.amountPaid}
            onChange={(event) => updateField('amountPaid', event.target.value)}
            error={fieldErrors.amountPaid}
            disabled={isSubmitting}
          />
        ) : null}

        {needsCustomer ? (
          <div className="space-y-4 rounded-md border border-stone-200 bg-stone-50 p-4">
            <div className="relative">
              <Input
                id="edit-customer-name"
                name="customerName"
                label="Customer"
                autoComplete="off"
                value={values.customerName}
                onChange={(event) => updateField('customerName', event.target.value)}
                onBlur={() => setHideSuggestions(true)}
                error={fieldErrors.customerName}
                disabled={isSubmitting}
                aria-autocomplete="list"
                aria-expanded={visibleMatches.length > 0}
              />
              {visibleMatches.length > 0 ? (
                <ul
                  className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-md border border-stone-200 bg-white py-1 shadow-md"
                  role="listbox"
                  aria-label="Existing customers"
                >
                  {visibleMatches.map((customer) => (
                    <li key={customer.id} role="option" aria-selected={false}>
                      <button
                        type="button"
                        className="flex min-h-12 w-full flex-col items-start px-3 py-3 text-left hover:bg-stone-50"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => handleSelectCustomer(customer)}
                      >
                        <span className="font-medium text-stone-900">{customer.name}</span>
                        {customer.phone ? (
                          <span className="text-stone-500">{customer.phone}</span>
                        ) : (
                          <span className="text-stone-400">No phone number</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <Input
              id="edit-customer-phone"
              name="customerPhone"
              label="Phone number (optional)"
              type="tel"
              autoComplete="tel"
              value={values.customerPhone}
              onChange={(event) => updateField('customerPhone', event.target.value)}
              disabled={isSubmitting}
            />
          </div>
        ) : (
          <p className="text-sm text-stone-500">
            Cash sale — no customer is stored when this sale is fully paid.
          </p>
        )}

        <EditTotalsSummary totals={totals} />

        <div className="grid gap-3 sm:flex sm:flex-wrap">
          <Button type="submit" className="w-full sm:w-auto" disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : 'Save changes'}
          </Button>
          <Button variant="secondary" className="w-full sm:w-auto" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function EditTotalsSummary({
  totals,
}: {
  totals: ReturnType<typeof deriveSaleTotals>
}) {
  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-4" aria-live="polite">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <dt className="text-stone-500">Total</dt>
          <dd className="text-lg font-semibold tabular-nums text-stone-900">{moneyOrDash(totals.totalAmount)}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Amount Paid</dt>
          <dd className="font-medium tabular-nums text-stone-900">{moneyOrDash(totals.amountPaid)}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Outstanding</dt>
          <dd
            className={cn(
              'font-medium tabular-nums text-stone-900',
              totals.outstanding !== null && totals.outstanding > 0 && 'text-amber-800',
            )}
          >
            {moneyOrDash(totals.outstanding)}
          </dd>
        </div>
        <div>
          <dt className="text-stone-500">Payment Status</dt>
          <dd className="font-medium text-stone-900">
            {totals.paymentStatus ? STATUS_LABELS[totals.paymentStatus] : '—'}
          </dd>
        </div>
      </dl>
    </div>
  )
}

function DeleteSaleModal({
  sale,
  userId,
  onClose,
  onDeleted,
}: {
  sale: SaleWithCustomer
  userId: string
  onClose: () => void
  onDeleted: () => void
}) {
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleDelete() {
    if (isDeleting) {
      return
    }

    setIsDeleting(true)
    setError(null)

    try {
      await deleteSale(sale.id, userId)
      onDeleted()
    } catch (deleteError) {
      setError(getSaleErrorMessage(deleteError, 'delete'))
      setIsDeleting(false)
    }
  }

  return (
    <Modal open title="Delete sale" onClose={isDeleting ? () => undefined : onClose}>
      <p className="text-stone-700">
        Delete the sale from {formatSaleDate(sale.sale_date)} ({saleItemsLabel(sale.sale_items)})?
        Related payments for this sale will also be removed. This cannot be undone.
      </p>
      {error ? (
        <p
          className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      <div className="mt-5 grid gap-3 sm:flex sm:flex-wrap">
        <Button
          variant="danger"
          className="w-full sm:w-auto"
          onClick={() => void handleDelete()}
          disabled={isDeleting}
        >
          {isDeleting ? 'Deleting…' : 'Delete sale'}
        </Button>
        <Button variant="secondary" className="w-full sm:w-auto" onClick={onClose} disabled={isDeleting}>
          Cancel
        </Button>
      </div>
    </Modal>
  )
}

function moneyOrDash(value: number | null): string {
  return value === null ? '—' : formatCedis(value)
}
