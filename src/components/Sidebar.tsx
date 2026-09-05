import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { cn } from '../utils/cn'
import { Button } from './ui/Button'

const navItems = [
  { to: '/dashboard', label: 'Dashboard', end: true },
  { to: '/sales', label: 'Sales', end: true },
  { to: '/sales/new', label: 'Record Sale', end: false },
  { to: '/debtors', label: 'Debtors', end: false },
  { to: '/daily-sales', label: 'Daily Sales', end: false },
  { to: '/reports', label: 'Reports', end: false },
] as const

type SidebarProps = {
  mobileOpen: boolean
  onClose: () => void
}

export function Sidebar({ mobileOpen, onClose }: SidebarProps) {
  const { signOut } = useAuth()
  const [isSigningOut, setIsSigningOut] = useState(false)

  async function handleLogout() {
    setIsSigningOut(true)

    try {
      await signOut()
    } catch {
      setIsSigningOut(false)
    }
  }

  return (
    <>
      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-stone-900/50 print:hidden lg:hidden"
          onClick={onClose}
        />
      ) : null}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-72 flex-col bg-stone-900 text-stone-100 print:hidden',
          'transition-transform duration-200 ease-out',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          'lg:w-64 lg:translate-x-0',
        )}
      >
        <div className="flex min-h-16 items-center justify-between px-5 pt-[env(safe-area-inset-top)] lg:h-14 lg:pt-0">
          <span className="text-lg font-semibold tracking-tight">SpareTrack</span>
          <button
            type="button"
            aria-label="Close navigation"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-stone-300 hover:bg-stone-800 hover:text-white lg:hidden"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 px-3 py-4">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onClose}
              className={({ isActive }) =>
                cn(
                  'block rounded-lg px-3 py-3 text-base font-medium',
                  isActive
                    ? 'bg-amber-600 text-white'
                    : 'text-stone-300 hover:bg-stone-800 hover:text-white',
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-stone-800 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button
            variant="ghost"
            className="w-full justify-start"
            onClick={() => void handleLogout()}
            disabled={isSigningOut}
          >
            {isSigningOut ? 'Signing out…' : 'Log out'}
          </Button>
        </div>
      </aside>
    </>
  )
}

function CloseIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className="h-6 w-6"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  )
}
