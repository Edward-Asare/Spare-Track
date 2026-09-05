type PageHeaderProps = {
  title: string
  description?: string
  className?: string
}

export function PageHeader({ title, description, className }: PageHeaderProps) {
  return (
    <header className={className ?? 'mb-5 sm:mb-6'}>
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{title}</h1>
      {description ? <p className="mt-1 text-base text-stone-600">{description}</p> : null}
    </header>
  )
}
