import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { useAuth } from '../hooks/useAuth'
import { getAuthErrorMessage } from '../lib/auth-errors'

type FieldErrors = {
  email?: string
  password?: string
}

function validateLogin(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {}
  const trimmedEmail = email.trim()

  if (!trimmedEmail) {
    errors.email = 'Enter your email address.'
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    errors.email = 'Enter a valid email address.'
  }

  if (!password) {
    errors.password = 'Enter your password.'
  }

  return errors
}

export function LoginPage() {
  const { session, isInitializing, signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  if (isInitializing) {
    return <FullPageSpinner />
  }

  if (session) {
    return <Navigate to="/dashboard" replace />
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const errors = validateLogin(email, password)
    setFieldErrors(errors)
    setFormError(null)

    if (errors.email || errors.password) {
      return
    }

    setIsSubmitting(true)

    try {
      await signIn(email.trim(), password)
    } catch (error) {
      setFormError(getAuthErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-stone-50 px-4">
      <Card className="w-full max-w-md">
        <h1 className="text-2xl font-semibold text-stone-900">SpareTrack</h1>
        <p className="mt-2 text-stone-600">Log in to continue.</p>

        <form className="mt-6 space-y-5" onSubmit={handleSubmit} noValidate>
          {formError ? (
            <p
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
              role="alert"
            >
              {formError}
            </p>
          ) : null}

          <Input
            id="email"
            name="email"
            type="email"
            label="Email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={fieldErrors.email}
            disabled={isSubmitting}
            autoFocus
          />

          <Input
            id="password"
            name="password"
            type="password"
            label="Password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={fieldErrors.password}
            disabled={isSubmitting}
          />

          <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
            {isSubmitting ? 'Signing in…' : 'Log in'}
          </Button>
        </form>

        <p className="mt-4 text-center text-sm text-stone-500">
          Accounts are created by an administrator.
        </p>
      </Card>
    </div>
  )
}
