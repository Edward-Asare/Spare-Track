import { Card } from './ui/Card'

export function SummaryCard({
  label,
  value,
  hint,
}: {
  label: string
  value: string
  hint: string
}) {
  return (
    <Card className="min-w-0">
      <p className="text-xs font-medium uppercase tracking-wide text-stone-500 sm:text-sm sm:normal-case sm:tracking-normal sm:text-stone-600">
        {label}
      </p>
      <p className="mt-2 text-xl font-semibold tracking-tight break-words text-stone-900 tabular-nums sm:text-2xl">
        {value}
      </p>
      <p className="mt-1 text-xs leading-snug text-stone-500 sm:text-sm">{hint}</p>
    </Card>
  )
}
