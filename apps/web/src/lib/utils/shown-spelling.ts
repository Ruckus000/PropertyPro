/**
 * Words built from a stored status or event name ('cancelled' -> "Cancelled") take the
 * spelling people see, "Canceled" (owner decision 2026-11-30). The stored value is
 * unchanged; call this on the way to the screen.
 */
export function shownSpelling(text: string): string {
  return text.replace(/\b(cancel)l(ed|ing)\b/gi, '$1$2');
}
