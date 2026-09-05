import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { AuthContext } from './auth-context'

type AuthProviderProps = {
  children: ReactNode
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [session, setSession] = useState<Session | null>(null)
  const [isInitializing, setIsInitializing] = useState(isSupabaseConfigured)

  useEffect(() => {
    if (!supabase) {
      return
    }

    const client = supabase
    let isMounted = true

    void client.auth
      .getSession()
      .then(async ({ data }) => {
        if (!isMounted) {
          return
        }

        const nextSession = data.session
        if (!nextSession) {
          setSession(null)
          setIsInitializing(false)
          return
        }

        const { data: userData, error } = await client.auth.getUser()
        if (!isMounted) {
          return
        }

        if (error) {
          const status = 'status' in error ? error.status : undefined
          setSession(status === 401 || status === 403 ? null : nextSession)
        } else {
          setSession(userData.user ? nextSession : null)
        }
        setIsInitializing(false)
      })
      .catch(() => {
        if (!isMounted) {
          return
        }

        setIsInitializing(false)
      })

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) {
      throw new Error('MISSING_CONFIG')
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      throw error
    }
  }, [])

  const signOut = useCallback(async () => {
    if (!supabase) {
      return
    }

    const { error } = await supabase.auth.signOut()
    if (error) {
      throw error
    }
  }, [])

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      isInitializing,
      signIn,
      signOut,
    }),
    [isInitializing, session, signIn, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
