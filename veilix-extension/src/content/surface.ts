import { SHADOW } from '../lib/config.ts'

declare const __PAGE_CSS__: string

const CONTAINED = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'touchend', 'focusin', 'focusout', 'keydown', 'keyup', 'keypress', 'input', 'change'] as const

let sheet: CSSStyleSheet | null = null

function dress(root: ShadowRoot): void {
  try {
    if (!sheet) {
      sheet = new CSSStyleSheet()
      sheet.replaceSync(__PAGE_CSS__)
    }
    root.adoptedStyleSheets = [sheet]
    if (root.adoptedStyleSheets.length === 1) return
  } catch {
    sheet = null
  }
  const style = document.createElement('style')
  style.textContent = __PAGE_CSS__
  root.append(style)
}

function above(element: Element): Element | null {
  const root = element.getRootNode()
  return element.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
}

export function holds(ancestor: Element, element: Element): boolean {
  for (let step: Element | null = element; step; step = above(step)) if (step === ancestor) return true
  return false
}

const TOP = ':popover-open, dialog:modal, :fullscreen'
const hosts = new WeakSet<Element>()

function inside(element: Element): ShadowRoot | null {
  return (element as Element & { openOrClosedShadowRoot?: ShadowRoot | null }).openOrClosedShadowRoot ?? element.shadowRoot
}

export function dialogsAround(host: Element): HTMLDialogElement[] {
  const around: HTMLDialogElement[] = []
  for (let step = above(host); step; step = above(step)) if (step.matches('dialog:modal')) around.push(step as HTMLDialogElement)
  return around
}

export function crowded(around: Element[], root: Document | ShadowRoot = document): boolean {
  if (root === document && CSS.supports('selector(:active-view-transition)') && document.documentElement.matches(':active-view-transition')) return true
  for (const element of root.querySelectorAll(TOP)) if (!hosts.has(element) && !around.includes(element)) return true
  for (const element of root.querySelectorAll('*')) {
    const shadow = hosts.has(element) ? null : inside(element)
    if (shadow && crowded(around, shadow)) return true
  }
  return false
}

const RAISED = ['dialog:modal', ':popover-open', ':fullscreen']

export function parentFor(field: Element | null): Element {
  for (let step = field; step; step = above(step)) if (RAISED.some(state => step?.matches(state))) return step
  return document.fullscreenElement ?? document.documentElement
}

function exposed(host: HTMLElement): boolean {
  let opacity = 1
  for (let element: Element | null = host; element; element = above(element)) {
    const style = getComputedStyle(element)
    if (style.visibility !== 'visible' || style.filter.includes('opacity(')) return false
    opacity *= Number(style.opacity)
  }
  const own = getComputedStyle(host)
  return opacity > 0.9 && own.clipPath === 'none' && own.filter === 'none' && own.maskImage === 'none' && own.mixBlendMode === 'normal'
}

export class Surface {
  readonly host: HTMLElement
  readonly root: ShadowRoot
  private readonly raised: boolean

  constructor(kind: 'icone' | 'panneau' | 'message') {
    this.raised = kind !== 'icone'
    this.host = document.createElement('div')
    this.host.setAttribute('data-veilix', kind)
    hosts.add(this.host)
    if (this.raised) this.host.setAttribute('popover', 'manual')
    const style: Record<string, string> = { 'all': 'initial', 'position': 'absolute', 'top': '0', 'left': '0', 'width': '0', 'height': '0', 'z-index': '2147483647', 'display': 'block' }
    for (const [name, value] of Object.entries(style)) this.host.style.setProperty(name, value, 'important')
    this.root = this.host.attachShadow({ mode: SHADOW })
    dress(this.root)
    this.root.addEventListener('click', event => {
      if (this.shown) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }, true)
    for (const type of CONTAINED) this.host.addEventListener(type, event => event.stopPropagation())
  }

  attach(parent: Element): boolean {
    const moved = this.host.parentElement !== parent || !this.host.isConnected
    if (moved) parent.append(this.host)
    this.raise()
    return moved
  }

  get front(): boolean {
    return !this.raised || this.host.matches(':popover-open')
  }

  get shown(): boolean {
    return this.front && exposed(this.host)
  }

  raise(): void {
    if (!this.raised) return
    try {
      if (this.host.getAttribute('popover') !== 'manual') this.host.setAttribute('popover', 'manual')
      if (this.host.matches(':popover-open')) this.host.hidePopover()
      this.host.showPopover()
    } catch {
      return
    }
  }

  place(element: HTMLElement, x: number, y: number): void {
    const origin = this.host.getBoundingClientRect()
    const scale = element.offsetWidth ? element.getBoundingClientRect().width / element.offsetWidth || 1 : 1
    element.style.setProperty('transform', `translate(${Math.round((x - origin.left) / scale)}px, ${Math.round((y - origin.top) / scale)}px)`)
  }

  remove(): void {
    this.host.remove()
  }
}
