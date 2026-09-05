import { forwardRef, type InputHTMLAttributes } from 'react'
import { cn } from '../../utils/cn'

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: string
  error?: string
  prefix?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, id, className, prefix, ...props },
  ref,
) {
  return (
    <div className="flex flex-col gap-2">
      {label ? (
        <label htmlFor={id} className="text-base font-medium text-stone-700">
          {label}
        </label>
      ) : null}
      <div className={prefix ? 'relative' : undefined}>
        {prefix ? (
          <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-base font-medium text-stone-500">
            {prefix}
          </span>
        ) : null}
        <input
          {...props}
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          className={cn(
            'w-full min-h-12 rounded-lg border border-stone-300 bg-white px-3.5 py-3 text-base text-stone-900',
            'placeholder:text-stone-400',
            'focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20',
            'disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-500',
            prefix && 'pl-[4.5rem]',
            error && 'border-red-500 focus:border-red-500 focus:ring-red-500/20',
            className,
          )}
        />
      </div>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </div>
  )
})
