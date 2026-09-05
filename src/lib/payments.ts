import type { Payment } from '../types'
import { roundMoney, toNumber } from '../utils/format'
import { saleItemsLabel } from './sale-items'
import { supabase } from './supabase'

export type PaymentAllocation = {
  paymentId: string
  saleId: string
  itemName: string
  amount: number
}

export type RecordPaymentResult = {
  remainingOutstanding: number
  allocations: PaymentAllocation[]
}

export type CustomerPayment = {
  id: string
  amount: number
  paymentDate: string
  createdAt: string
  saleId: string
  itemName: string | null
}

export type DailyDebtPayment = {
  id: string
  amount: number
  paymentDate: string
  customerName: string
  itemName: string | null
}

type SaleItemName = {
  item_name: string
}

type SaleSummary = {
  sale_items: SaleItemName[] | SaleItemName | null
}

type CustomerSummary = {
  name: string
}

type PaymentQueryRow = Omit<Payment, 'amount'> & {
  amount: number | string
  sales: SaleSummary | SaleSummary[] | null
}

type DailyPaymentQueryRow = Omit<Payment, 'amount'> & {
  amount: number | string
  customers: CustomerSummary | CustomerSummary[] | null
  sales: SaleSummary | SaleSummary[] | null
}

type PaymentAmountRow = {
  sale_id: string
  amount: number | string
}

type RecordPaymentRpcResult = {
  remaining_outstanding: number | string
  allocations: Array<{
    payment_id: string
    sale_id: string
    item_name: string
    amount: number | string
  }> | null
}

function asSale(value: SaleSummary | SaleSummary[] | null): SaleSummary | null {
  if (!value) {
    return null
  }

  return Array.isArray(value) ? (value[0] ?? null) : value
}

function asItemNames(
  value: SaleItemName[] | SaleItemName | null | undefined,
): SaleItemName[] {
  if (!value) {
    return []
  }

  return Array.isArray(value) ? value : [value]
}

function saleLabel(sale: SaleSummary | null): string | null {
  const items = asItemNames(sale?.sale_items ?? null)
  if (items.length === 0) {
    return null
  }

  return saleItemsLabel(items)
}

function asCustomer(
  value: CustomerSummary | CustomerSummary[] | null,
): CustomerSummary | null {
  if (!value) {
    return null
  }

  return Array.isArray(value) ? (value[0] ?? null) : value
}

function normalizeDailyPayment(row: DailyPaymentQueryRow): DailyDebtPayment {
  const name = asCustomer(row.customers)?.name?.trim()

  return {
    id: row.id,
    amount: toNumber(row.amount),
    paymentDate: row.payment_date,
    customerName: name || 'Unknown customer',
    itemName: saleLabel(asSale(row.sales)),
  }
}

function normalizePayment(row: PaymentQueryRow): CustomerPayment {
  return {
    id: row.id,
    amount: toNumber(row.amount),
    paymentDate: row.payment_date,
    createdAt: row.created_at,
    saleId: row.sale_id,
    itemName: saleLabel(asSale(row.sales)),
  }
}

function normalizeRecordResult(data: RecordPaymentRpcResult): RecordPaymentResult {
  return {
    remainingOutstanding: toNumber(data.remaining_outstanding),
    allocations: (data.allocations ?? []).map((allocation) => ({
      paymentId: allocation.payment_id,
      saleId: allocation.sale_id,
      itemName: allocation.item_name,
      amount: toNumber(allocation.amount),
    })),
  }
}

export async function recordCustomerPayment(input: {
  customerId: string
  amount: number
  paymentDate: string
}): Promise<RecordPaymentResult> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const { data, error } = await supabase.rpc('record_customer_payment', {
    p_customer_id: input.customerId,
    p_amount: input.amount,
    p_payment_date: input.paymentDate,
  })

  if (error) {
    throw error
  }

  if (!data) {
    throw new Error('PAYMENT_FAILED')
  }

  return normalizeRecordResult(data as RecordPaymentRpcResult)
}

export async function listCustomerPayments(
  userId: string,
  customerId: string,
): Promise<CustomerPayment[]> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const { data, error } = await supabase
    .from('payments')
    .select(
      'id, user_id, customer_id, sale_id, amount, payment_date, created_at, sales!payments_sale_id_fkey(sale_items(item_name))',
    )
    .eq('user_id', userId)
    .eq('customer_id', customerId)
    .order('payment_date', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) {
    throw error
  }

  return ((data ?? []) as PaymentQueryRow[]).map(normalizePayment)
}

export async function listPaymentsOnDate(
  userId: string,
  paymentDate: string,
): Promise<DailyDebtPayment[]> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const { data, error } = await supabase
    .from('payments')
    .select(
      'id, user_id, customer_id, sale_id, amount, payment_date, created_at, customers(name), sales!payments_sale_id_fkey(sale_items(item_name))',
    )
    .eq('user_id', userId)
    .eq('payment_date', paymentDate)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })

  if (error) {
    throw error
  }

  return ((data ?? []) as DailyPaymentQueryRow[]).map(normalizeDailyPayment)
}

export type RangeDebtPayment = DailyDebtPayment & {
  saleId: string
}

function normalizeRangePayment(row: DailyPaymentQueryRow): RangeDebtPayment {
  return {
    ...normalizeDailyPayment(row),
    saleId: row.sale_id,
  }
}

const PAGE_SIZE = 1000
const SALE_ID_CHUNK = 100

export async function listPaymentsInDateRange(
  userId: string,
  dateFrom: string,
  dateTo: string,
): Promise<RangeDebtPayment[]> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const payments: RangeDebtPayment[] = []
  let offset = 0

  while (true) {
    const { data, error } = await supabase
      .from('payments')
      .select(
        'id, user_id, customer_id, sale_id, amount, payment_date, created_at, customers(name), sales!payments_sale_id_fkey(sale_items(item_name))',
      )
      .eq('user_id', userId)
      .gte('payment_date', dateFrom)
      .lte('payment_date', dateTo)
      .order('payment_date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1)

    if (error) {
      throw error
    }

    const page = ((data ?? []) as DailyPaymentQueryRow[]).map(normalizeRangePayment)
    payments.push(...page)

    if (page.length < PAGE_SIZE) {
      break
    }

    offset += PAGE_SIZE
  }

  return payments
}

export async function sumPaymentsForSales(
  userId: string,
  saleIds: string[],
): Promise<Map<string, number>> {
  const totals = new Map<string, number>()

  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  if (saleIds.length === 0) {
    return totals
  }

  for (let index = 0; index < saleIds.length; index += SALE_ID_CHUNK) {
    const chunk = saleIds.slice(index, index + SALE_ID_CHUNK)
    const { data, error } = await supabase
      .from('payments')
      .select('sale_id, amount')
      .eq('user_id', userId)
      .in('sale_id', chunk)

    if (error) {
      throw error
    }

    for (const row of (data ?? []) as PaymentAmountRow[]) {
      if (!row.sale_id) {
        continue
      }

      const current = totals.get(row.sale_id) ?? 0
      totals.set(row.sale_id, roundMoney(current + toNumber(row.amount)))
    }
  }

  return totals
}
