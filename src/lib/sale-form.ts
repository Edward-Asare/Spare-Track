import type { PaymentStatus, SaleItem } from '../types'
import { roundMoney } from '../utils/format'

export type PaymentMode = 'paid' | 'partial' | 'unpaid'

export type SaleLineValues = {
  key: string
  itemName: string
  quantity: string
  unitPrice: string
}

export type SaleFormValues = {
  items: SaleLineValues[]
  paymentMode: PaymentMode
  amountPaid: string
  customerName: string
  customerPhone: string
}

export type SaleLineErrors = {
  itemName?: string
  quantity?: string
  unitPrice?: string
}

export type SaleFormErrors = {
  items?: string
  itemErrors?: SaleLineErrors[]
  amountPaid?: string
  customerName?: string
  form?: string
}

export type SaleLineDraft = {
  itemName: string
  quantity: number
  unitPrice: number
  lineTotal: number
}

export type SaleDraft = {
  items: SaleLineDraft[]
  totalAmount: number
  amountPaid: number
  outstanding: number
  paymentStatus: PaymentStatus
  paymentMode: PaymentMode
  customerName: string
  customerPhone: string | null
}

export const PAYMENT_OPTIONS: ReadonlyArray<{
  value: PaymentMode
  label: string
  hint: string
}> = [
  { value: 'paid', label: 'Paid in Full', hint: 'Cash sale — no customer needed' },
  { value: 'partial', label: 'Partial Payment', hint: 'Customer name required' },
  { value: 'unpaid', label: 'Pay Later', hint: 'Customer name required' },
]

export function createSaleLineKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return `line-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function createEmptySaleLine(): SaleLineValues {
  return {
    key: createSaleLineKey(),
    itemName: '',
    quantity: '1',
    unitPrice: '',
  }
}

export function emptySaleForm(): SaleFormValues {
  return {
    items: [createEmptySaleLine()],
    paymentMode: 'paid',
    amountPaid: '',
    customerName: '',
    customerPhone: '',
  }
}

export function parseQuantity(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') {
    return null
  }

  if (!/^\d+$/.test(trimmed)) {
    return null
  }

  return Number(trimmed)
}

export function parseMoney(raw: string): number | null {
  const trimmed = raw.trim().replace(/,/g, '')
  if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
    return null
  }

  if (!/^-?\d*(\.\d*)?$/.test(trimmed)) {
    return null
  }

  const value = Number(trimmed)
  if (!Number.isFinite(value)) {
    return null
  }

  return roundMoney(value)
}

export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim()
  return trimmed === '' ? null : trimmed
}

export function deriveLineTotal(quantity: string, unitPrice: string): number | null {
  const parsedQuantity = parseQuantity(quantity)
  const parsedPrice = parseMoney(unitPrice)
  if (
    parsedQuantity === null ||
    parsedQuantity <= 0 ||
    parsedPrice === null ||
    parsedPrice < 0
  ) {
    return null
  }

  return roundMoney(parsedQuantity * parsedPrice)
}

export function deriveSaleTotals(values: SaleFormValues): {
  lineTotals: Array<number | null>
  totalAmount: number | null
  amountPaid: number | null
  outstanding: number | null
  paymentStatus: PaymentStatus | null
} {
  const lineTotals = values.items.map((item) =>
    deriveLineTotal(item.quantity, item.unitPrice),
  )
  const validTotals = lineTotals.filter((total): total is number => total !== null)
  const totalAmount =
    validTotals.length > 0
      ? roundMoney(validTotals.reduce((sum, total) => sum + total, 0))
      : null

  let amountPaid: number | null = null
  if (totalAmount !== null) {
    if (values.paymentMode === 'paid') {
      amountPaid = totalAmount
    } else if (values.paymentMode === 'unpaid') {
      amountPaid = 0
    } else {
      amountPaid = parseMoney(values.amountPaid)
    }
  }

  const outstanding =
    totalAmount !== null && amountPaid !== null
      ? roundMoney(totalAmount - amountPaid)
      : null

  let paymentStatus: PaymentStatus | null = null
  if (totalAmount !== null && amountPaid !== null) {
    if (amountPaid === totalAmount) {
      paymentStatus = 'paid'
    } else if (amountPaid === 0) {
      paymentStatus = 'unpaid'
    } else {
      paymentStatus = 'partial'
    }
  }

  return { lineTotals, totalAmount, amountPaid, outstanding, paymentStatus }
}

function validateSaleLine(item: SaleLineValues): SaleLineErrors {
  const errors: SaleLineErrors = {}

  if (!item.itemName.trim()) {
    errors.itemName = 'Enter the item or spare part.'
  }

  const quantity = parseQuantity(item.quantity)
  if (item.quantity.trim() === '') {
    errors.quantity = 'Enter the quantity.'
  } else if (quantity === null || quantity <= 0) {
    errors.quantity = 'Quantity must be a whole number greater than 0.'
  }

  const unitPrice = parseMoney(item.unitPrice)
  if (item.unitPrice.trim() === '') {
    errors.unitPrice = 'Enter the unit price.'
  } else if (unitPrice === null) {
    errors.unitPrice = 'Enter a valid unit price.'
  } else if (unitPrice < 0) {
    errors.unitPrice = 'Unit price cannot be negative.'
  }

  return errors
}

export function validateSaleForm(
  values: SaleFormValues,
): { ok: true; draft: SaleDraft } | { ok: false; errors: SaleFormErrors } {
  const errors: SaleFormErrors = {}

  if (values.items.length === 0) {
    errors.items = 'Add at least one item.'
  }

  const itemErrors = values.items.map(validateSaleLine)
  if (itemErrors.some((line) => line.itemName || line.quantity || line.unitPrice)) {
    errors.itemErrors = itemErrors
  }

  const lineDrafts: SaleLineDraft[] = []
  if (!errors.items && !errors.itemErrors) {
    for (const item of values.items) {
      const quantity = parseQuantity(item.quantity)
      const unitPrice = parseMoney(item.unitPrice)
      if (quantity === null || unitPrice === null) {
        continue
      }

      lineDrafts.push({
        itemName: item.itemName.trim(),
        quantity,
        unitPrice,
        lineTotal: roundMoney(quantity * unitPrice),
      })
    }
  }

  const totalAmount =
    lineDrafts.length > 0
      ? roundMoney(lineDrafts.reduce((sum, item) => sum + item.lineTotal, 0))
      : null

  if (totalAmount !== null && totalAmount < 0) {
    errors.form = 'Total cannot be negative.'
  }

  const needsCustomer = values.paymentMode !== 'paid'

  let amountPaid: number | null = null
  if (totalAmount !== null) {
    if (values.paymentMode === 'paid') {
      amountPaid = totalAmount
    } else if (values.paymentMode === 'unpaid') {
      amountPaid = 0
      if (totalAmount === 0) {
        errors.form = 'Pay later cannot be used when the total is GH₵ 0.00.'
      }
    } else if (totalAmount === 0) {
      errors.form = 'Partial payment cannot be used when the total is GH₵ 0.00.'
    } else if (values.amountPaid.trim() === '') {
      errors.amountPaid = 'Enter the amount paid.'
    } else {
      const parsedPaid = parseMoney(values.amountPaid)
      if (parsedPaid === null) {
        errors.amountPaid = 'Enter a valid amount paid.'
      } else if (parsedPaid < 0) {
        errors.amountPaid = 'Amount paid cannot be negative.'
      } else if (parsedPaid > totalAmount) {
        errors.amountPaid = 'Amount paid cannot be more than the total.'
      } else if (parsedPaid === 0) {
        errors.amountPaid = 'For a partial payment, amount paid must be greater than 0.'
      } else if (parsedPaid === totalAmount) {
        errors.amountPaid = 'For a partial payment, amount paid must be less than the total.'
      } else {
        amountPaid = parsedPaid
      }
    }
  }

  if (needsCustomer && !values.customerName.trim()) {
    errors.customerName = 'Enter the customer name.'
  }

  if (
    Object.keys(errors).length > 0 ||
    totalAmount === null ||
    amountPaid === null ||
    lineDrafts.length === 0
  ) {
    return { ok: false, errors }
  }

  const outstanding = roundMoney(totalAmount - amountPaid)
  const paymentStatus: PaymentStatus =
    amountPaid === totalAmount ? 'paid' : amountPaid === 0 ? 'unpaid' : 'partial'

  return {
    ok: true,
    draft: {
      items: lineDrafts,
      totalAmount,
      amountPaid,
      outstanding,
      paymentStatus,
      paymentMode: values.paymentMode,
      customerName: values.customerName.trim(),
      customerPhone: normalizePhone(values.customerPhone),
    },
  }
}

export function formValuesFromSale(input: {
  items: Array<Pick<SaleItem, 'item_name' | 'quantity' | 'unit_price'>>
  paymentStatus: PaymentStatus
  amountPaid: number
  customerName: string
  customerPhone: string | null
}): SaleFormValues {
  const items =
    input.items.length > 0
      ? input.items.map((item) => ({
          key: createSaleLineKey(),
          itemName: item.item_name,
          quantity: String(item.quantity),
          unitPrice: roundMoney(item.unit_price).toFixed(2),
        }))
      : [createEmptySaleLine()]

  return {
    items,
    paymentMode: input.paymentStatus,
    amountPaid:
      input.paymentStatus === 'partial' ? roundMoney(input.amountPaid).toFixed(2) : '',
    customerName: input.customerName,
    customerPhone: input.customerPhone ?? '',
  }
}

export function firstSaleFormErrorField(
  errors: SaleFormErrors,
): string | null {
  if (errors.items) {
    return 'add-item'
  }

  if (errors.itemErrors) {
    for (let index = 0; index < errors.itemErrors.length; index += 1) {
      const line = errors.itemErrors[index]
      if (line?.itemName) {
        return `item-${index}-name`
      }
      if (line?.quantity) {
        return `item-${index}-quantity`
      }
      if (line?.unitPrice) {
        return `item-${index}-unit-price`
      }
    }
  }

  if (errors.amountPaid) {
    return 'amount-paid'
  }
  if (errors.customerName) {
    return 'customer-name'
  }
  return null
}
