export function FullPageSpinner() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-stone-50">
      <div
        className="h-8 w-8 animate-spin rounded-full border-2 border-stone-300 border-t-amber-600"
        role="status"
        aria-label="Loading"
      />
    </div>
  )
}
