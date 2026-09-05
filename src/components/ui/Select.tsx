import type { SelectHTMLAttributes } from 'react'
import { cn } from '../../utils/cn'

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label?: string
  error?: string
}

export function Select({
  label,
  error,
  id,
  className,
  children,
  ...props
}: SelectProps) {
  return (
    <div className="flex flex-col gap-2">
      {label ? (
        <label htmlFor={id} className="text-base font-medium text-stone-700">
          {label}
        </label>
      ) : null}
      <select
        id={id}
        className={cn(
          'w-full min-h-12 rounded-lg border border-stone-300 bg-white px-3.5 py-3 text-base text-stone-900',
          'focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20',
          'disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-500',
          error && 'border-red-500 focus:border-red-500 focus:ring-red-500/20',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </div>
  )
}
