import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react'
import { SaleItemsEditor } from '../components/SaleItemsEditor'
import { PageHeader } from '../components/PageHeader'
import { Button, ButtonLink } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { useAuth } from '../hooks/useAuth'
import { recordSale } from '../lib/record-sale'
import { getSaleErrorMessage } from '../lib/sale-errors'
import { formatSaleItemLine } from '../lib/sale-items'
import { escapeIlike } from '../lib/sales'
import {
  createEmptySaleLine,
  deriveSaleTotals,
  emptySaleForm,
  firstSaleFormErrorField,
  PAYMENT_OPTIONS,
  validateSaleForm,
  type PaymentMode,
  type SaleDraft,
  type SaleFormErrors,
  type SaleFormValues,
  type SaleLineErrors,
  type SaleLineValues,
} from '../lib/sale-form'
import { supabase } from '../lib/supabase'
import type { Customer, PaymentStatus } from '../types'
import { cn } from '../utils/cn'
import { formatCedis } from '../utils/format'

type CustomerMatch = Pick<Customer, 'id' | 'name' | 'phone'>

type View = { kind: 'form' } | { kind: 'success'; sale: SaleDraft }

const STATUS_LABELS: Record<PaymentStatus, string> = {
  paid: 'Paid',
  partial: 'Partially paid',
  unpaid: 'Unpaid',
}

export function NewSalePage() {
  const { user } = useAuth()
  const [view, setView] = useState<View>({ kind: 'form' })
  const [values, setValues] = useState<SaleFormValues>(() => emptySaleForm())
  const [fieldErrors, setFieldErrors] = useState<SaleFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [matches, setMatches] = useState<CustomerMatch[]>([])
  const [hideSuggestions, setHideSuggestions] = useState(false)
  const submittingRef = useRef(false)
  const successRef = useRef<HTMLParagraphElement>(null)

  const totals = useMemo(() => deriveSaleTotals(values), [values])
  const needsCustomer = values.paymentMode !== 'paid'
  const showAmountPaid = values.paymentMode === 'partial'
  const customerQuery = values.customerName.trim()
  const visibleMatches =
    needsCustomer && !hideSuggestions && customerQuery.length >= 2 ? matches : []

  useEffect(() => {
    if (view.kind === 'form') {
      document.getElementById('item-0-name')?.focus()
    } else {
      successRef.current?.focus()
    }
  }, [view])

  useEffect(() => {
    if (!needsCustomer || hideSuggestions || !supabase || !user) {
      return
    }

    const query = values.customerName.trim()
    if (query.length < 2) {
      return
    }

    const client = supabase
    const userId = user.id
    let isCurrent = true

    const timeoutId = window.setTimeout(() => {
      void client
        .from('customers')
        .select('id, name, phone')
        .eq('user_id', userId)
        .ilike('name', `%${escapeIlike(query)}%`)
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
  }, [hideSuggestions, needsCustomer, user, values.customerName])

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
      itemErrors: current.itemErrors?.map((line, itemIndex) =>
        itemIndex === index ? { ...line, ...clearLineErrors(patch) } : line,
      ),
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

    if (submittingRef.current) {
      return
    }

    const result = validateSaleForm(values)
    if (!result.ok) {
      setFieldErrors(result.errors)
      setFormError(result.errors.form ?? result.errors.items ?? null)
      const fieldId = firstSaleFormErrorField(result.errors)
      if (fieldId) {
        document.getElementById(fieldId)?.focus()
      }
      return
    }

    submittingRef.current = true
    setIsSubmitting(true)
    setFormError(null)

    try {
      await recordSale(result.draft)
      setValues(emptySaleForm())
      setFieldErrors({})
      setMatches([])
      setHideSuggestions(true)
      setView({ kind: 'success', sale: result.draft })
    } catch (error) {
      setFormError(getSaleErrorMessage(error))
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  function handleRecordAnother() {
    setView({ kind: 'form' })
    setFormError(null)
    setFieldErrors({})
  }

  return (
    <>
      <PageHeader
        title="Record Sale"
        description="Add one or more items, then choose payment. Customer details appear only for partial payment or pay later."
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
            You must be signed in to record a sale.
          </p>
        </Card>
      ) : view.kind === 'success' ? (
        <SuccessCard sale={view.sale} successRef={successRef} onRecordAnother={handleRecordAnother} />
      ) : (
        <Card className="mx-auto max-w-xl">
          <form className="space-y-6" onSubmit={(event) => void handleSubmit(event)} noValidate>
            {formError ? (
              <p
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-3 text-base text-red-700"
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
              onChangeItem={updateItem}
              onAddItem={handleAddItem}
              onRemoveItem={handleRemoveItem}
            />

            <PaymentModePicker
              value={values.paymentMode}
              disabled={isSubmitting}
              onChange={(mode) => updateField('paymentMode', mode)}
            />

            {showAmountPaid ? (
              <Input
                id="amount-paid"
                name="amountPaid"
                label="Amount Paid"
                prefix="GH₵"
                inputMode="decimal"
                autoComplete="off"
                enterKeyHint="next"
                placeholder="0.00"
                value={values.amountPaid}
                onChange={(event) => updateField('amountPaid', event.target.value)}
                error={fieldErrors.amountPaid}
                disabled={isSubmitting}
              />
            ) : null}

            {needsCustomer ? (
              <div className="space-y-5 rounded-xl border border-stone-200 bg-stone-50 p-4">
                <p className="text-base font-medium text-stone-800">Customer</p>
                <div className="relative">
                  <Input
                    id="customer-name"
                    name="customerName"
                    label="Customer Name"
                    autoComplete="off"
                    autoCapitalize="words"
                    enterKeyHint="next"
                    placeholder="John Doe"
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
                      className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-stone-200 bg-white py-1 shadow-md"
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
                  id="customer-phone"
                  name="customerPhone"
                  label="Phone Number (optional)"
                  type="tel"
                  autoComplete="tel"
                  enterKeyHint="go"
                  placeholder="024XXXXXXX"
                  value={values.customerPhone}
                  onChange={(event) => updateField('customerPhone', event.target.value)}
                  disabled={isSubmitting}
                />
              </div>
            ) : null}

            <TotalsSummary totals={totals} />

            <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save Sale'}
            </Button>
          </form>
        </Card>
      )}
    </>
  )
}

function clearLineErrors(patch: Partial<SaleLineValues>): SaleLineErrors {
  const next: SaleLineErrors = {}
  if ('itemName' in patch) {
    next.itemName = undefined
  }
  if ('quantity' in patch) {
    next.quantity = undefined
  }
  if ('unitPrice' in patch) {
    next.unitPrice = undefined
  }
  return next
}

function PaymentModePicker({
  value,
  disabled,
  onChange,
}: {
  value: PaymentMode
  disabled: boolean
  onChange: (mode: PaymentMode) => void
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-3 text-base font-medium text-stone-700">Payment</legend>
      <div className="grid gap-3">
        {PAYMENT_OPTIONS.map((option) => {
          const selected = option.value === value
          return (
            <label
              key={option.value}
              className={cn(
                'flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-4 py-3',
                selected
                  ? 'border-amber-600 bg-amber-50'
                  : 'border-stone-300 bg-white',
                disabled && 'cursor-not-allowed opacity-50',
              )}
            >
              <input
                type="radio"
                name="paymentMode"
                value={option.value}
                checked={selected}
                onChange={() => onChange(option.value)}
                className="h-5 w-5 shrink-0 accent-amber-600"
              />
              <span>
                <span className="block text-base font-semibold text-stone-900">{option.label}</span>
                <span className="block text-sm text-stone-500">{option.hint}</span>
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

function TotalsSummary({
  totals,
}: {
  totals: ReturnType<typeof deriveSaleTotals>
}) {
  return (
    <div
      className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-4"
      aria-live="polite"
    >
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-base text-stone-600">Grand Total</p>
        <p className="text-2xl font-semibold tabular-nums text-stone-900">
          {moneyOrDash(totals.totalAmount)}
        </p>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-3">
        <SummaryItem label="Paid" value={moneyOrDash(totals.amountPaid)} />
        <SummaryItem
          label="Outstanding"
          value={moneyOrDash(totals.outstanding)}
          emphasize={totals.outstanding !== null && totals.outstanding > 0}
        />
        <SummaryItem
          label="Status"
          value={totals.paymentStatus ? STATUS_LABELS[totals.paymentStatus] : '—'}
        />
      </dl>
    </div>
  )
}

function SummaryItem({
  label,
  value,
  emphasize = false,
}: {
  label: string
  value: string
  emphasize?: boolean
}) {
  return (
    <div>
      <dt className="text-sm text-stone-500">{label}</dt>
      <dd
        className={cn(
          'mt-0.5 text-base font-medium tabular-nums text-stone-900',
          emphasize && 'text-amber-800',
        )}
      >
        {value}
      </dd>
    </div>
  )
}

function SuccessCard({
  sale,
  successRef,
  onRecordAnother,
}: {
  sale: SaleDraft
  successRef: RefObject<HTMLParagraphElement | null>
  onRecordAnother: () => void
}) {
  return (
    <Card className="mx-auto max-w-xl">
      <p
        ref={successRef}
        tabIndex={-1}
        role="status"
        className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 text-base text-emerald-800 outline-none"
      >
        Sale recorded.
      </p>

      <ul className="mt-5 space-y-2 text-base">
        {sale.items.map((item, index) => (
          <li key={`${item.itemName}-${index}`} className="flex justify-between gap-4">
            <span className="text-stone-700">{formatSaleItemLine(toSaleItem(item))}</span>
          </li>
        ))}
      </ul>

      <dl className="mt-5 space-y-3 text-base">
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Total</dt>
          <dd className="text-lg font-semibold tabular-nums text-stone-900">
            {formatCedis(sale.totalAmount)}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Paid</dt>
          <dd className="font-medium tabular-nums text-stone-900">{formatCedis(sale.amountPaid)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Outstanding</dt>
          <dd className="font-medium tabular-nums text-stone-900">{formatCedis(sale.outstanding)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-stone-500">Status</dt>
          <dd className="font-medium text-stone-900">{STATUS_LABELS[sale.paymentStatus]}</dd>
        </div>
        {sale.paymentMode !== 'paid' ? (
          <div className="flex justify-between gap-4">
            <dt className="text-stone-500">Customer</dt>
            <dd className="text-right font-medium text-stone-900">
              {sale.customerName}
              {sale.customerPhone ? (
                <span className="mt-0.5 block font-normal text-stone-500">{sale.customerPhone}</span>
              ) : null}
            </dd>
          </div>
        ) : null}
      </dl>

      <div className="mt-6 grid gap-3 sm:flex sm:flex-wrap">
        <Button className="w-full sm:w-auto" size="lg" onClick={onRecordAnother}>
          Record Another Sale
        </Button>
        <ButtonLink to="/dashboard" variant="secondary" className="w-full sm:w-auto">
          Back to Dashboard
        </ButtonLink>
      </div>
    </Card>
  )
}

function toSaleItem(item: SaleDraft['items'][number]) {
  return {
    item_name: item.itemName,
    quantity: item.quantity,
    unit_price: item.unitPrice,
    line_total: item.lineTotal,
  }
}

function moneyOrDash(value: number | null): string {
  return value === null ? '—' : formatCedis(value)
}
