import { parseMoney } from './sale-form'

export type PaymentFormValues = {
  amountPaid: string
  paymentDate: string
}

export type PaymentFormErrors = {
  amountPaid?: string
  paymentDate?: string
}

export type PaymentDraft = {
  amount: number
  paymentDate: string
}

export function emptyPaymentForm(paymentDate: string): PaymentFormValues {
  return {
    amountPaid: '',
    paymentDate,
  }
}

export function validatePaymentForm(
  values: PaymentFormValues,
  outstanding: number,
): { ok: true; draft: PaymentDraft } | { ok: false; errors: PaymentFormErrors } {
  const errors: PaymentFormErrors = {}
  const paymentDate = values.paymentDate.trim()

  if (!paymentDate) {
    errors.paymentDate = 'Enter the payment date.'
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
    errors.paymentDate = 'Enter a valid payment date.'
  }

  if (outstanding <= 0) {
    errors.amountPaid = 'This customer has no outstanding balance.'
  } else if (values.amountPaid.trim() === '') {
    errors.amountPaid = 'Enter the amount paid.'
  } else {
    const amount = parseMoney(values.amountPaid)
    if (amount === null) {
      errors.amountPaid = 'Enter a valid amount paid.'
    } else if (amount < 0) {
      errors.amountPaid = 'Amount paid cannot be negative.'
    } else if (amount === 0) {
      errors.amountPaid = 'Amount paid must be greater than 0.'
    } else if (amount > outstanding) {
      errors.amountPaid = 'Amount paid cannot be more than the outstanding balance.'
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors }
  }

  const amount = parseMoney(values.amountPaid)
  if (amount === null) {
    return { ok: false, errors: { amountPaid: 'Enter a valid amount paid.' } }
  }

  return {
    ok: true,
    draft: {
      amount,
      paymentDate,
    },
  }
}

export function firstPaymentFormErrorField(
  errors: PaymentFormErrors,
): 'amount-paid' | 'payment-date' | null {
  if (errors.amountPaid) {
    return 'amount-paid'
  }
  if (errors.paymentDate) {
    return 'payment-date'
  }
  return null
}
