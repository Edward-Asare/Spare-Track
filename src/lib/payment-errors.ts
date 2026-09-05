type PaymentErrorLike = {
  message?: string
  code?: string
}

function asPaymentError(error: unknown): PaymentErrorLike | null {
  if (!error || typeof error !== 'object') {
    return null
  }

  return error as PaymentErrorLike
}

export function getPaymentErrorMessage(error: unknown): string {
  const paymentError = asPaymentError(error)
  const code = paymentError?.code?.toLowerCase() ?? ''
  const message = paymentError?.message ?? (error instanceof Error ? error.message : '')
  const normalized = message.toLowerCase()

  if (message === 'MISSING_CONFIG' || code === 'missing_config') {
    return 'SpareTrack is not connected to the database.'
  }

  if (message === 'PAYMENT_FAILED' || normalized.includes('could not be fully applied')) {
    return 'Could not record this payment. Check the amount and try again.'
  }

  if (message === 'CUSTOMER_NOT_FOUND' || code === 'p0002' || normalized.includes('customer not found')) {
    return 'This customer could not be found.'
  }

  if (normalized.includes('no outstanding balance')) {
    return 'This customer has no outstanding balance.'
  }

  if (normalized.includes('cannot exceed outstanding') || normalized.includes('greater than outstanding')) {
    return 'Amount paid cannot be more than the outstanding balance.'
  }

  if (normalized.includes('must be greater than 0') || normalized.includes('amount must be greater')) {
    return 'Amount paid must be greater than 0.'
  }

  if (normalized.includes('payment date is required')) {
    return 'Enter the payment date.'
  }

  if (
    code === '42501' ||
    normalized.includes('not authenticated') ||
    normalized.includes('jwt')
  ) {
    return 'You must be signed in to record a payment.'
  }

  if (
    normalized.includes('failed to fetch') ||
    normalized.includes('networkerror') ||
    normalized.includes('network request failed')
  ) {
    return 'Unable to record this payment. Check your internet connection and try again.'
  }

  if (code === '23514' || code === '23502' || code === '23503' || code === 'p0001') {
    return 'Could not record this payment. Check the amount and try again.'
  }

  return 'Could not record this payment. Please try again.'
}
