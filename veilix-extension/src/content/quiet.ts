const SILENT = 'one-time-code'

let held: { field: HTMLInputElement; before: string | null } | null = null

const closed = ({ form }: HTMLInputElement): boolean => form?.getAttribute('autocomplete')?.trim().toLowerCase() === 'off'

export function purposeOf(field: HTMLInputElement): string {
  const now = field.getAttribute('autocomplete')
  return (held?.field === field && now === SILENT ? held.before : now) ?? ''
}

export function release(only?: EventTarget): void {
  if (!held || (only && only !== held.field)) return
  const { field, before } = held
  held = null
  if (field.getAttribute('autocomplete') !== SILENT) return
  const known = before || (closed(field) ? null : 'email')
  if (known === null) field.removeAttribute('autocomplete')
  else field.setAttribute('autocomplete', known)
}

export function hush(field: HTMLInputElement): void {
  if (held?.field === field && field.getAttribute('autocomplete') === SILENT) return
  release()
  held = { field, before: field.getAttribute('autocomplete') }
  field.setAttribute('autocomplete', SILENT)
}
