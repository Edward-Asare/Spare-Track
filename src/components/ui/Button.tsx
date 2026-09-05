import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '../../utils/cn'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-amber-600 text-white hover:bg-amber-700 focus-visible:outline-amber-600',
  secondary:
    'border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 focus-visible:outline-stone-400',
  ghost:
    'text-stone-300 hover:bg-stone-800 hover:text-white focus-visible:outline-stone-400',
  danger:
    'bg-red-600 text-white hover:bg-red-700 focus-visible:outline-red-600',
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-10 px-3 py-2 text-sm',
  md: 'min-h-12 px-4 py-3 text-base',
  lg: 'min-h-14 px-5 py-3.5 text-lg',
}

function buttonClassName(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
) {
  return cn(
    'inline-flex items-center justify-center rounded-lg font-medium transition-colors',
    'touch-manipulation select-none',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
    'disabled:cursor-not-allowed disabled:opacity-50',
    variantClasses[variant],
    sizeClasses[size],
  )
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button type={type} className={cn(buttonClassName(variant, size), className)} {...props} />
  )
}

type ButtonLinkProps = {
  to: string
  variant?: ButtonVariant
  size?: ButtonSize
  className?: string
  children: ReactNode
}

export function ButtonLink({
  to,
  variant = 'primary',
  size = 'md',
  className,
  children,
}: ButtonLinkProps) {
  return (
    <Link to={to} className={cn(buttonClassName(variant, size), className)}>
      {children}
    </Link>
  )
}
