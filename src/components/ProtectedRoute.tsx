import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { FullPageSpinner } from './FullPageSpinner'

export function ProtectedRoute() {
  const { session, isInitializing } = useAuth()

  if (isInitializing) {
    return <FullPageSpinner />
  }

  if (!session) {
    return <Navigate to="/login" replace />
  }

  return <Outlet />
}
