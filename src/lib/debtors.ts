import type { PaymentStatus } from '../types'
import { roundMoney } from '../utils/format'
import { saleItemsLabel } from './sale-items'
import {
  listCreditSales,
  saleCustomerName,
  saleCustomerPhone,
  type SaleWithCustomer,
} from './sales'

export type DebtorTransaction = {
  id: string
  saleDate: string
  createdAt: string
  itemsLabel: string
  total: number
  paid: number
  outstanding: number
  status: PaymentStatus
}

export type Debtor = {
  customerId: string
  name: string
  phone: string | null
  totalPurchases: number
  totalPaid: number
  outstanding: number
  transactions: DebtorTransaction[]
}

export async function listDebtors(userId: string): Promise<Debtor[]> {
  const sales = await listCreditSales(userId)
  return aggregateDebtors(sales)
}

export function aggregateDebtors(sales: SaleWithCustomer[]): Debtor[] {
  const groups = new Map<string, Debtor>()

  for (const sale of sales) {
    if (!sale.customer_id) {
      continue
    }

    const transaction = toTransaction(sale)
    const existing = groups.get(sale.customer_id)

    if (existing) {
      existing.totalPurchases = roundMoney(existing.totalPurchases + sale.total_amount)
      existing.totalPaid = roundMoney(existing.totalPaid + sale.amount_paid)
      existing.outstanding = roundMoney(existing.outstanding + sale.outstanding_amount)
      existing.transactions.push(transaction)
      continue
    }

    groups.set(sale.customer_id, {
      customerId: sale.customer_id,
      name: saleCustomerName(sale),
      phone: saleCustomerPhone(sale),
      totalPurchases: roundMoney(sale.total_amount),
      totalPaid: roundMoney(sale.amount_paid),
      outstanding: roundMoney(sale.outstanding_amount),
      transactions: [transaction],
    })
  }

  return Array.from(groups.values())
    .filter((debtor) => debtor.outstanding > 0)
    .map((debtor) => ({
      ...debtor,
      transactions: sortTransactions(debtor.transactions),
    }))
    .sort((a, b) => {
      if (b.outstanding !== a.outstanding) {
        return b.outstanding - a.outstanding
      }

      return a.name.localeCompare(b.name)
    })
}

export function matchesDebtorSearch(debtor: Debtor, search: string): boolean {
  const query = search.trim().toLowerCase()
  if (!query) {
    return true
  }

  if (debtor.name.toLowerCase().includes(query)) {
    return true
  }

  return (debtor.phone ?? '').toLowerCase().includes(query)
}

function toTransaction(sale: SaleWithCustomer): DebtorTransaction {
  return {
    id: sale.id,
    saleDate: sale.sale_date,
    createdAt: sale.created_at,
    itemsLabel: saleItemsLabel(sale.sale_items),
    total: sale.total_amount,
    paid: sale.amount_paid,
    outstanding: sale.outstanding_amount,
    status: sale.payment_status,
  }
}

function sortTransactions(transactions: DebtorTransaction[]): DebtorTransaction[] {
  return [...transactions].sort((a, b) => {
    if (a.saleDate !== b.saleDate) {
      return a.saleDate < b.saleDate ? 1 : -1
    }

    if (a.createdAt !== b.createdAt) {
      return a.createdAt < b.createdAt ? 1 : -1
    }

    return 0
  })
}
