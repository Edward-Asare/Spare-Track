import { NavLink } from 'react-router-dom'
import { cn } from '../utils/cn'

const items = [
  { to: '/dashboard', label: 'Home', end: true, icon: HomeIcon, emphasize: false },
  { to: '/sales', label: 'Sales', end: true, icon: SalesIcon, emphasize: false },
  { to: '/sales/new', label: 'Sale', end: false, icon: RecordIcon, emphasize: true },
  { to: '/debtors', label: 'Debtors', end: false, icon: DebtorsIcon, emphasize: false },
  { to: '/daily-sales', label: 'Daily', end: false, icon: DailyIcon, emphasize: false },
  { to: '/reports', label: 'Reports', end: false, icon: ReportsIcon, emphasize: false },
] as const

export function BottomNav() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] print:hidden lg:hidden"
    >
      <ul className="grid grid-cols-6">
        {items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              aria-label={item.emphasize ? 'Record Sale' : undefined}
              className={({ isActive }) =>
                cn(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium',
                  'touch-manipulation',
                  isActive ? 'text-amber-700' : 'text-stone-500',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'flex h-8 w-8 items-center justify-center',
                      item.emphasize && 'rounded-full bg-amber-600 text-white',
                      !item.emphasize && isActive && 'text-amber-700',
                    )}
                  >
                    <item.icon className="h-6 w-6" />
                  </span>
                  <span>{item.label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function HomeIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" />
    </svg>
  )
}

function SalesIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
      <path d="M5 5h14v4H5zM5 13h14v6H5zM9 17h.01M9 9h.01" />
    </svg>
  )
}

function RecordIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function DebtorsIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
      <path d="M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1" />
      <circle cx="10" cy="8" r="3" />
      <path d="M20 19v-1a3.5 3.5 0 0 0-2.5-3.35" />
      <path d="M16.5 5.1a3 3 0 0 1 0 5.8" />
    </svg>
  )
}

function DailyIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M8 3v4M16 3v4M4 10h16" />
    </svg>
  )
}

function ReportsIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
      <path d="M5 19V9M10 19V5M15 19v-6M20 19V8" />
    </svg>
  )
}
