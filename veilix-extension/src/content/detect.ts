export type FieldHints = {
  type: string
  autocomplete: string
  inputmode: string
  names: string[]
  labels: string[]
  multiple: boolean
}

const EMAIL_WORD = /(^|[^a-z])(e[-_ ]?mails?|courriels?|correo|adresse[-_ ]?(e[-_ ]?)?mail|mail)([^a-z]|$)/
const OTHER_WORD = /(^|[^a-z])(objet|subject|sujet|search|recherche|rechercher|filter|filtre|password|passe|code|otp|captcha|message|commentaire|comment|title|titre|template|modele|coupon|url|token|smtp|imap|host|serveur|server|port)([^a-z]|$)/
const PLACEHOLDER = /[^\s@]+@[^\s@]+\.[a-z]{2,}/
const LABEL_MAX = 80

export function words(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

export function looksLikeEmail(hints: FieldHints): boolean {
  if (hints.multiple) return false
  if (hints.type === 'email') return true
  if (hints.type !== 'text') return false
  const tokens = hints.autocomplete.toLowerCase().split(/\s+/)
  if (tokens.includes('email')) return true
  if (tokens.includes('one-time-code') || tokens.some(token => token.startsWith('cc-'))) return false
  const texts = [...hints.names, ...hints.labels.filter(label => label.length <= LABEL_MAX)].map(words)
  if (texts.some(text => OTHER_WORD.test(text))) return false
  if (hints.inputmode.toLowerCase() === 'email') return true
  return texts.some(text => EMAIL_WORD.test(text) || PLACEHOLDER.test(text))
}

function labelsOf(field: HTMLInputElement): string[] {
  const root = field.getRootNode() as Document | ShadowRoot
  const referenced = (field.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map(id => root.getElementById(id))
  return [...Array.from(field.labels ?? []), ...referenced].map(label => label?.textContent?.trim() ?? '').filter(Boolean)
}

export function hintsOf(field: HTMLInputElement): FieldHints {
  return {
    type: field.type,
    autocomplete: field.getAttribute('autocomplete') ?? '',
    inputmode: field.getAttribute('inputmode') ?? '',
    names: [field.name, field.id, field.placeholder, field.getAttribute('aria-label') ?? ''].filter(Boolean),
    labels: field.type === 'text' ? labelsOf(field) : [],
    multiple: field.type === 'email' && field.multiple,
  }
}

export function isEmailField(node: unknown): node is HTMLInputElement {
  return node instanceof HTMLInputElement && !node.disabled && !node.readOnly && looksLikeEmail(hintsOf(node))
}

export function isVisible(field: HTMLInputElement): boolean {
  if (!field.isConnected) return false
  const box = field.getBoundingClientRect()
  if (box.width < 80 || box.height < 16) return false
  return field.checkVisibility({ opacityProperty: true, visibilityProperty: true })
}

const CANDIDATES = 'input[type="email" i], input[type="text" i], input:not([type])'

export function emailFields(root: ParentNode = document): HTMLInputElement[] {
  return Array.from(root.querySelectorAll<HTMLInputElement>(CANDIDATES)).filter(isEmailField)
}
