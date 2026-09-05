export function printReports(sectionId?: string): void {
  const previousTitle = document.title
  document.title = 'SpareTrack Reports'

  function cleanup() {
    document.body.removeAttribute('data-print-section')
    document.title = previousTitle
    window.removeEventListener('afterprint', cleanup)
  }

  window.addEventListener('afterprint', cleanup)

  if (sectionId) {
    document.body.setAttribute('data-print-section', sectionId)
  } else {
    document.body.removeAttribute('data-print-section')
  }

  window.print()
}
