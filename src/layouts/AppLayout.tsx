import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { BottomNav } from '../components/BottomNav'
import { Sidebar } from '../components/Sidebar'

export function AppLayout() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  return (
    <div className="min-h-svh bg-stone-50 print:bg-white">
      <Sidebar mobileOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />

      <div className="lg:pl-64 print:pl-0">
        <header className="sticky top-0 z-20 flex min-h-16 items-center gap-3 border-b border-stone-200 bg-white px-3 pt-[env(safe-area-inset-top)] print:hidden lg:hidden">
          <button
            type="button"
            aria-label="Open navigation"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-stone-700 hover:bg-stone-100"
            onClick={() => setMobileNavOpen(true)}
          >
            <MenuIcon />
          </button>
          <span className="text-lg font-semibold text-stone-900">SpareTrack</span>
        </header>

        <main className="p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-8 print:p-0">
          <Outlet />
        </main>
      </div>

      <BottomNav />
    </div>
  )
}

function MenuIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className="h-7 w-7"
      aria-hidden="true"
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  )
}
