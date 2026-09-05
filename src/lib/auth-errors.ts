type AuthErrorLike = {
  message?: string
  code?: string
}

function asAuthError(error: unknown): AuthErrorLike | null {
  if (!error || typeof error !== 'object') {
    return null
  }

  return error as AuthErrorLike
}

export function getAuthErrorMessage(error: unknown): string {
  const authError = asAuthError(error)
  const code = authError?.code?.toLowerCase() ?? ''
  const message = authError?.message ?? (error instanceof Error ? error.message : '')
  const normalized = message.toLowerCase()

  if (message === 'MISSING_CONFIG' || code === 'missing_config') {
    return 'SpareTrack is not connected yet. Ask your administrator to finish setup.'
  }

  if (
    code === 'invalid_credentials' ||
    code === 'invalid_grant' ||
    normalized.includes('invalid login credentials')
  ) {
    return 'Email or password is incorrect.'
  }

  if (code === 'email_not_confirmed' || normalized.includes('email not confirmed')) {
    return 'This account is not confirmed yet. Ask your administrator for help.'
  }

  if (
    code === 'over_request_rate_limit' ||
    normalized.includes('too many requests') ||
    normalized.includes('rate limit')
  ) {
    return 'Too many attempts. Please wait a moment and try again.'
  }

  if (code === 'user_banned' || normalized.includes('user is banned')) {
    return 'This account has been disabled. Ask your administrator for help.'
  }

  if (code === 'validation_failed' || normalized.includes('invalid email')) {
    return 'Enter a valid email address.'
  }

  if (
    normalized.includes('failed to fetch') ||
    normalized.includes('networkerror') ||
    normalized.includes('network request failed')
  ) {
    return 'Unable to connect. Check your internet connection and try again.'
  }

  return 'Unable to sign in. Please try again.'
}
