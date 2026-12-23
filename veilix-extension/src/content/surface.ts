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

export function parentFor(field: Element | null): Element {
  return field?.closest('dialog:modal') ?? document.fullscreenElement ?? document.documentElement
}

function exposed(host: HTMLElement): boolean {
  let opacity = 1
  for (let element: Element | null = host; element; element = element.parentElement) {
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

  constructor(kind: 'icone' | 'panneau' | 'message') {
    this.host = document.createElement('div')
    this.host.setAttribute('data-veilix', kind)
    const style: Record<string, string> = { 'all': 'initial', 'position': 'absolute', 'top': '0', 'left': '0', 'width': '0', 'height': '0', 'z-index': '2147483647', 'display': 'block' }
    for (const [name, value] of Object.entries(style)) this.host.style.setProperty(name, value, 'important')
    this.root = this.host.attachShadow({ mode: SHADOW })
    dress(this.root)
    this.root.addEventListener('click', event => {
      if (exposed(this.host)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }, true)
    for (const type of CONTAINED) this.host.addEventListener(type, event => event.stopPropagation())
  }

  attach(parent: Element): void {
    if (this.host.parentElement !== parent) parent.append(this.host)
  }

  place(element: HTMLElement, x: number, y: number): void {
    const origin = this.host.getBoundingClientRect()
    element.style.setProperty('transform', `translate(${Math.round(x - origin.left)}px, ${Math.round(y - origin.top)}px)`)
  }

  remove(): void {
    this.host.remove()
  }
}
