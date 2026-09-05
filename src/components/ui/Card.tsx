import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../../utils/cn'

type CardProps = HTMLAttributes<HTMLDivElement> & {
  title?: string
  children: ReactNode
}

export function Card({ title, children, className, ...props }: CardProps) {
  return (
    <section
      className={cn(
        'rounded-xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5',
        className,
      )}
      {...props}
    >
      {title ? (
        <h2 className="mb-4 text-lg font-semibold text-stone-900">{title}</h2>
      ) : null}
      {children}
    </section>
  )
}
