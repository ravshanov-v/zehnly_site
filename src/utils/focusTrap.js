const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function getFocusableElements(container) {
  if (!container) return []

  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      element.getAttribute('aria-hidden') !== 'true' &&
      element.getClientRects().length > 0
  )
}

export function trapTabKey(event, container) {
  if (event.key !== 'Tab') return false

  const focusable = getFocusableElements(container)

  if (focusable.length === 0) {
    event.preventDefault()
    container?.focus?.()
    return true
  }

  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  const active = document.activeElement

  if (!container?.contains(active)) {
    event.preventDefault()
    first.focus()
    return true
  }

  if (event.shiftKey) {
    if (active === first || active === container) {
      event.preventDefault()
      last.focus()
      return true
    }
  } else if (active === last) {
    event.preventDefault()
    first.focus()
    return true
  }

  return false
}
