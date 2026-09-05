import type { Customer, PaymentStatus, Sale, SaleItem } from '../types'
import { toNumber } from '../utils/format'
import type { SaleDraft } from './sale-form'
import { supabase } from './supabase'

export { saleItemsLabel } from './sale-items'

export type SaleWithCustomer = Sale & {
  customers: Pick<Customer, 'id' | 'name' | 'phone'> | null
  sale_items: SaleItem[]
}

export type SaleFilters = {
  search: string
  dateFrom: string
  dateTo: string
  paymentStatus: PaymentStatus | 'all'
}

const SALE_COLUMNS =
  'id, user_id, customer_id, total_amount, amount_paid, outstanding_amount, payment_status, sale_date, created_at, updated_at, customers(id, name, phone), sale_items(id, sale_id, item_name, quantity, unit_price, line_total, created_at)' as const

type CustomerSummary = Pick<Customer, 'id' | 'name' | 'phone'>

type SaleItemQueryRow = Omit<SaleItem, 'quantity' | 'unit_price' | 'line_total'> & {
  quantity: number | string
  unit_price: number | string
  line_total: number | string
}

type SaleQueryRow = Omit<Sale, 'total_amount' | 'amount_paid' | 'outstanding_amount'> & {
  total_amount: number | string
  amount_paid: number | string
  outstanding_amount: number | string
  customers: CustomerSummary | CustomerSummary[] | null
  sale_items: SaleItemQueryRow[] | SaleItemQueryRow | null
}

export function escapeIlike(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
}

function sanitizeSearch(value: string): string {
  return escapeIlike(value).replace(/[,()]/g, '')
}

function asCustomer(value: CustomerSummary | CustomerSummary[] | null): CustomerSummary | null {
  if (!value) {
    return null
  }

  return Array.isArray(value) ? (value[0] ?? null) : value
}

function asSaleItems(
  value: SaleItemQueryRow[] | SaleItemQueryRow | null,
): SaleItemQueryRow[] {
  if (!value) {
    return []
  }

  return Array.isArray(value) ? value : [value]
}

function normalizeSaleItem(row: SaleItemQueryRow): SaleItem {
  return {
    id: row.id,
    sale_id: row.sale_id,
    item_name: row.item_name,
    quantity: toNumber(row.quantity),
    unit_price: toNumber(row.unit_price),
    line_total: toNumber(row.line_total),
    created_at: row.created_at,
  }
}

function sortSaleItems(items: SaleItem[]): SaleItem[] {
  return [...items].sort((a, b) => {
    if (a.created_at !== b.created_at) {
      return a.created_at < b.created_at ? -1 : 1
    }

    return a.id < b.id ? -1 : 1
  })
}

function normalizeSale(row: SaleQueryRow): SaleWithCustomer {
  return {
    id: row.id,
    user_id: row.user_id,
    customer_id: row.customer_id,
    total_amount: toNumber(row.total_amount),
    amount_paid: toNumber(row.amount_paid),
    outstanding_amount: toNumber(row.outstanding_amount),
    payment_status: row.payment_status,
    sale_date: row.sale_date,
    created_at: row.created_at,
    updated_at: row.updated_at,
    customers: asCustomer(row.customers),
    sale_items: sortSaleItems(asSaleItems(row.sale_items).map(normalizeSaleItem)),
  }
}

export function saleCustomerName(sale: SaleWithCustomer): string {
  if (sale.customer_id === null) {
    return 'Cash Sale'
  }

  const name = sale.customers?.name?.trim()
  return name || 'Unknown customer'
}

export function saleCustomerPhone(sale: SaleWithCustomer): string | null {
  if (sale.customer_id === null) {
    return null
  }

  const phone = sale.customers?.phone?.trim()
  return phone || null
}

export async function listSales(
  userId: string,
  filters: SaleFilters,
): Promise<SaleWithCustomer[]> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const search = sanitizeSearch(filters.search.trim())
  let customerIds: string[] = []
  let itemSaleIds: string[] = []

  if (search) {
    const [customersResult, itemsResult] = await Promise.all([
      supabase
        .from('customers')
        .select('id')
        .eq('user_id', userId)
        .or(`name.ilike.%${search}%,phone.ilike.%${search}%`),
      supabase.from('sale_items').select('sale_id').ilike('item_name', `%${search}%`),
    ])

    if (customersResult.error) {
      throw customersResult.error
    }

    if (itemsResult.error) {
      throw itemsResult.error
    }

    customerIds = (customersResult.data ?? []).map((customer) => customer.id)
    itemSaleIds = [
      ...new Set((itemsResult.data ?? []).map((item) => item.sale_id).filter(Boolean)),
    ]

    if (customerIds.length === 0 && itemSaleIds.length === 0) {
      return []
    }
  }

  let query = supabase.from('sales').select(SALE_COLUMNS).eq('user_id', userId)

  if (filters.dateFrom) {
    query = query.gte('sale_date', filters.dateFrom)
  }

  if (filters.dateTo) {
    query = query.lte('sale_date', filters.dateTo)
  }

  if (filters.paymentStatus !== 'all') {
    query = query.eq('payment_status', filters.paymentStatus)
  }

  if (search) {
    const parts: string[] = []
    if (itemSaleIds.length > 0) {
      parts.push(`id.in.(${itemSaleIds.join(',')})`)
    }
    if (customerIds.length > 0) {
      parts.push(`customer_id.in.(${customerIds.join(',')})`)
    }
    query = query.or(parts.join(','))
  }

  const { data, error } = await query
    .order('sale_date', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) {
    throw error
  }

  return ((data ?? []) as SaleQueryRow[]).map(normalizeSale)
}

export async function listSalesByDate(
  userId: string,
  saleDate: string,
): Promise<SaleWithCustomer[]> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const { data, error } = await supabase
    .from('sales')
    .select(SALE_COLUMNS)
    .eq('user_id', userId)
    .eq('sale_date', saleDate)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })

  if (error) {
    throw error
  }

  return ((data ?? []) as SaleQueryRow[]).map(normalizeSale)
}

const PAGE_SIZE = 1000

export async function listSalesInDateRange(
  userId: string,
  dateFrom: string,
  dateTo: string,
): Promise<SaleWithCustomer[]> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const sales: SaleWithCustomer[] = []
  let offset = 0

  while (true) {
    const { data, error } = await supabase
      .from('sales')
      .select(SALE_COLUMNS)
      .eq('user_id', userId)
      .gte('sale_date', dateFrom)
      .lte('sale_date', dateTo)
      .order('sale_date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1)

    if (error) {
      throw error
    }

    const page = ((data ?? []) as SaleQueryRow[]).map(normalizeSale)
    sales.push(...page)

    if (page.length < PAGE_SIZE) {
      break
    }

    offset += PAGE_SIZE
  }

  return sales
}

export async function listCreditSales(userId: string): Promise<SaleWithCustomer[]> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const { data, error } = await supabase
    .from('sales')
    .select(SALE_COLUMNS)
    .eq('user_id', userId)
    .not('customer_id', 'is', null)
    .order('sale_date', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) {
    throw error
  }

  return ((data ?? []) as SaleQueryRow[]).map(normalizeSale)
}

export async function updateSale(input: {
  saleId: string
  userId: string
  draft: SaleDraft
}): Promise<void> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const keepCustomer =
    input.draft.paymentMode !== 'paid' || Boolean(input.draft.customerName)

  const { data, error } = await supabase.rpc('update_sale', {
    p_sale_id: input.saleId,
    p_items: input.draft.items.map((item) => ({
      item_name: item.itemName,
      quantity: item.quantity,
      unit_price: item.unitPrice,
    })),
    p_amount_paid: input.draft.amountPaid,
    p_customer_name: keepCustomer ? input.draft.customerName : null,
    p_customer_phone: keepCustomer ? input.draft.customerPhone : null,
  })

  if (error) {
    throw error
  }

  if (!data) {
    throw new Error('SALE_NOT_FOUND')
  }
}

export async function deleteSale(saleId: string, userId: string): Promise<void> {
  if (!supabase) {
    throw new Error('MISSING_CONFIG')
  }

  const { data, error } = await supabase
    .from('sales')
    .delete()
    .eq('id', saleId)
    .eq('user_id', userId)
    .select('id')

  if (error) {
    throw error
  }

  if (!data?.length) {
    throw new Error('SALE_NOT_FOUND')
  }
}
