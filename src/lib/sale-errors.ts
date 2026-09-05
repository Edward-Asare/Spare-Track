type SaleErrorLike = {
  message?: string
  code?: string
}

function asSaleError(error: unknown): SaleErrorLike | null {
  if (!error || typeof error !== 'object') {
    return null
  }

  return error as SaleErrorLike
}

export function getSaleErrorMessage(
  error: unknown,
  action: 'save' | 'delete' = 'save',
): string {
  const saleError = asSaleError(error)
  const code = saleError?.code?.toLowerCase() ?? ''
  const message = saleError?.message ?? (error instanceof Error ? error.message : '')
  const normalized = message.toLowerCase()

  if (message === 'MISSING_CONFIG' || code === 'missing_config') {
    return 'SpareTrack is not connected to the database.'
  }

  if (message === 'SALE_NOT_FOUND' || code === 'p0002' || normalized.includes('sale not found')) {
    return 'This sale could not be found. It may have already been deleted.'
  }

  if (message === 'CUSTOMER_CREATE_FAILED' || normalized.includes('customer name is required')) {
    return 'Enter the customer name for this credit sale.'
  }

  if (
    code === '42501' ||
    normalized.includes('not authenticated') ||
    normalized.includes('jwt')
  ) {
    return action === 'delete'
      ? 'You must be signed in to delete a sale.'
      : 'You must be signed in to save this sale.'
  }

  if (
    normalized.includes('failed to fetch') ||
    normalized.includes('networkerror') ||
    normalized.includes('network request failed')
  ) {
    return action === 'delete'
      ? 'Unable to delete. Check your internet connection and try again.'
      : 'Unable to save. Check your internet connection and try again.'
  }

  if (normalized.includes('cannot be less than recorded payments')) {
    return 'This sale already has later payments. Amount paid cannot be lower than those payments.'
  }

  if (normalized.includes('cannot convert a credit sale with recorded payments')) {
    return 'This sale has later payments, so it cannot be changed into a cash sale.'
  }

  if (normalized.includes('at least one item')) {
    return 'Add at least one item before saving this sale.'
  }

  if (normalized.includes('sum of item line totals')) {
    return 'Could not save this sale. Check the items and totals and try again.'
  }

  if (
    code === '23514' ||
    code === '23502' ||
    code === '23503' ||
    normalized.includes('check constraint')
  ) {
    return action === 'delete'
      ? 'Could not delete this sale. Please try again.'
      : 'Could not save this sale. Check the quantity, price, and payment and try again.'
  }

  return action === 'delete'
    ? 'Could not delete this sale. Please try again.'
    : 'Could not save this sale. Please try again.'
}
