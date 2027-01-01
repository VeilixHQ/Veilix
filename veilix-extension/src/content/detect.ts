import { purposeOf } from './quiet.ts'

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

type Root = Document | ShadowRoot
type Labels = Map<string, HTMLLabelElement[]>

let book: Map<Root, Labels> | null = null

function labelled(root: Root): Labels {
  const known = book?.get(root)
  if (known) return known
  const labels: Labels = new Map()
  for (const label of root.querySelectorAll<HTMLLabelElement>('label[for]')) labels.set(label.htmlFor, [...labels.get(label.htmlFor) ?? [], label])
  book?.set(root, labels)
  return labels
}

function labelsFor(field: HTMLInputElement, root: Root): HTMLElement[] {
  if (!book) return Array.from(field.labels ?? [])
  const around = field.closest('label')
  return [...field.id ? labelled(root).get(field.id) ?? [] : [], ...around ? [around] : []]
}

function labelsOf(field: HTMLInputElement): string[] {
  const root = field.getRootNode() as Root
  const referenced = (field.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map(id => root.getElementById(id))
  return [...labelsFor(field, root), ...referenced].map(label => label?.textContent?.trim() ?? '').filter(Boolean)
}

export function hintsOf(field: HTMLInputElement): FieldHints {
  return {
    type: field.type,
    autocomplete: purposeOf(field),
    inputmode: field.getAttribute('inputmode') ?? '',
    names: [field.name, field.id, field.placeholder, field.getAttribute('aria-label') ?? ''].filter(Boolean),
    labels: field.type === 'text' ? labelsOf(field) : [],
    multiple: field.type === 'email' && field.multiple,
  }
}

export function isEmailField(node: unknown): node is HTMLInputElement {
  return node instanceof HTMLInputElement && !node.disabled && !node.readOnly && looksLikeEmail(hintsOf(node))
}

const SIGN_IN = /(^|[^a-z])(log[-_ ]?in|sign[-_ ]?in|connexion|se[-_ ]connecter|identification)([^a-z]|$)/
const SIGN_UP = /(^|[^a-z])(sign[-_ ]?up|register|registration|inscription|s[-_ ]inscrire|create[-_ ]?account|creer[-_ ]un[-_ ]compte)([^a-z]|$)/

export type FormHints = { passwords: string[]; names: string[] }

export function looksLikeSignIn({ passwords, names }: FormHints): boolean {
  if (passwords.some(token => token.includes('new-password'))) return false
  if (passwords.some(token => token.includes('current-password'))) return true
  if (passwords.length > 1) return false
  const texts = names.map(words)
  return texts.some(text => SIGN_IN.test(text)) && !texts.some(text => SIGN_UP.test(text))
}

export function signingIn(field: HTMLInputElement): boolean {
  const { form } = field
  if (!form) return false
  const passwords = [...form.querySelectorAll<HTMLInputElement>('input[type="password" i]')].map(input => (input.getAttribute('autocomplete') ?? '').toLowerCase())
  return looksLikeSignIn({ passwords, names: [form.id, form.getAttribute('name') ?? '', form.getAttribute('action') ?? '', location.pathname] })
}

const GECKO = globalThis.chrome?.runtime?.getURL('').startsWith('moz-') ?? false

const QUIET = 'html, body, form, label, label :not(button), textarea, select, option, input:not([type="submit"], [type="button"], [type="image"])'

export function sends(hit: unknown): boolean {
  return hit instanceof Element && !hit.matches(QUIET)
}

export function shared(field: HTMLInputElement): boolean {
  if (field.form?.querySelector('input[type="password" i]:autofill')) return true
  return GECKO && signingIn(field)
}

const MIN_OPACITY = 0.5
const FILTERED = /opacity\(([\d.]+)(%?)\)/g

function opacityOf(field: Element): number {
  let total = 1
  for (let element: Element | null = field; element; element = element.assignedSlot ?? element.parentElement ?? hostOf(element)) {
    const { opacity, filter } = getComputedStyle(element)
    total *= Number(opacity || 1)
    for (const [, amount, percent] of filter.matchAll(FILTERED)) total *= Number(amount) / (percent ? 100 : 1)
  }
  return total
}

function hostOf(element: Element): Element | null {
  const root = element.getRootNode()
  return root instanceof ShadowRoot ? root.host : null
}

export function isVisible(field: HTMLInputElement): boolean {
  if (!field.isConnected) return false
  const box = field.getBoundingClientRect()
  if (box.width < 80 || box.height < 16) return false
  return field.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && opacityOf(field) >= MIN_OPACITY
}

export function inView(field: HTMLInputElement): boolean {
  const { top, bottom, left, right } = field.getBoundingClientRect()
  return top >= 0 && left >= 0 && bottom <= innerHeight && right <= document.documentElement.clientWidth
}

const CANDIDATES = 'input[type="email" i], input[type="text" i], input:not([type])'

export function emailFields(roots: Iterable<Root> = [document]): HTMLInputElement[] {
  book = new Map()
  try {
    return Array.from(roots).flatMap(root => Array.from(root.querySelectorAll<HTMLInputElement>(CANDIDATES)).filter(isEmailField))
  } finally {
    book = null
  }
}

export function openRoots(node: Document | ShadowRoot | Element): ShadowRoot[] {
  const own = node instanceof Element && node.shadowRoot ? [node.shadowRoot] : []
  const inner = Array.from(node.querySelectorAll('*'), element => element.shadowRoot).filter(root => root !== null)
  return [...own, ...inner].flatMap(root => [root, ...openRoots(root)])
}

export function focused(): Element | null {
  let active = document.activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  return active
}
