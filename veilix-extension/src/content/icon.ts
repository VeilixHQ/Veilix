import { h, mark } from '../lib/dom.ts'
import { Surface, holds, parentFor } from './surface.ts'
import { isVisible } from './detect.ts'

const SIZE = 28
const MARGIN = 6
const OCCUPIED = 28
const GAP = 4
const LEVELS = 3
const CROWD = 8
const AROUND = 24
const PIN_MS = 100
const SHARES = [0, 0.25, 0.5, 0.75, 1]

function offsetIn(field: HTMLInputElement, rtl: boolean): number {
  const style = getComputedStyle(field)
  const padding = parseFloat(rtl ? style.paddingLeft : style.paddingRight) || 0
  return padding >= OCCUPIED ? padding : MARGIN
}

export class FieldIcon {
  readonly field: HTMLInputElement
  readonly button: HTMLButtonElement
  private readonly surface = new Surface('icone')
  private readonly box: HTMLElement
  private readonly moved: () => void
  private spot = ''
  private pinning: ReturnType<typeof setTimeout> | undefined
  private pinned: IntersectionObserver | null = null

  constructor(field: HTMLInputElement, label: string, open: (field: HTMLInputElement) => void, moved: () => void) {
    this.moved = moved
    this.field = field
    this.button = h('button', {
      'type': 'button',
      'class': 'repere',
      'tabindex': '-1',
      'aria-label': label,
      'title': label,
      'on': {
        mousedown: event => event.preventDefault(),
        click: event => { if (event.isTrusted) open(field) },
      },
    }, mark())
    this.box = h('div', { class: 'v repere-cadre', hidden: true }, this.button)
    this.surface.root.append(this.box)
  }

  dress(theme: string, label: string): void {
    this.box.dataset.theme = theme
    this.button.setAttribute('aria-label', label)
    this.button.title = label
  }

  private where(): string {
    const { x, y, width, height } = this.field.getBoundingClientRect()
    return [x, y, width, height].map(Math.round).join()
  }

  private follow(): void {
    const spot = this.where()
    if (spot === this.spot) return
    this.release()
    this.spot = spot
    this.pinning = setTimeout(() => this.pin(), PIN_MS)
  }

  private pin(): void {
    const { top, right, bottom, left } = this.field.getBoundingClientRect()
    const { clientWidth, clientHeight } = document.documentElement
    const rootMargin = [top, clientWidth - right, clientHeight - bottom, left].map(side => `${-Math.floor(side)}px`).join(' ')
    this.pinned = new IntersectionObserver(() => { if (this.where() !== this.spot) this.moved() }, { rootMargin, threshold: SHARES })
    this.pinned.observe(this.field)
  }

  private release(): void {
    clearTimeout(this.pinning)
    this.pinned?.disconnect()
    this.pinned = null
    this.spot = ''
  }

  update(): void {
    if (!isVisible(this.field)) {
      this.release()
      this.box.hidden = true
      return
    }
    this.follow()
    this.surface.attach(parentFor(this.field))
    this.box.hidden = false
    const size = this.box.getBoundingClientRect().width || SIZE
    const box = this.field.getBoundingClientRect()
    const rtl = getComputedStyle(this.field).direction === 'rtl'
    const inset = offsetIn(this.field, rtl)
    const y = box.top + (box.height - size) / 2
    const x = this.beside(rtl ? box.left + inset : box.right - inset - size, y, size, box, rtl)
    this.box.hidden = this.covered(x + size / 2, y + size / 2)
    if (!this.box.hidden) this.surface.place(this.box, x, y)
  }

  private beside(start: number, y: number, size: number, box: DOMRect, rtl: boolean): number {
    const obstacles = this.neighbours(box)
    let x = start
    for (let turn = 0; turn <= obstacles.length; turn++) {
      const hit = obstacles.find(other => other.left < x + size && other.right > x && other.top < y + size && other.bottom > y)
      if (!hit) return rtl ? Math.min(x, box.left + box.width / 2) === x ? x : start : x >= box.left + box.width / 2 ? x : start
      x = rtl ? hit.right + GAP : hit.left - GAP - size
    }
    return start
  }

  private neighbours(box: DOMRect): DOMRect[] {
    const found: DOMRect[] = []
    let inner: Element = this.field
    for (let level = 0; level < LEVELS; level++) {
      const parent = inner.parentElement
      if (!parent || parent.childElementCount > CROWD) break
      for (const child of parent.children) {
        if (child === inner || child.hasAttribute('data-veilix') || child.matches('label, script, style')) continue
        const rect = child.getBoundingClientRect()
        const within = rect.width > 0 && rect.width < box.width / 2 && rect.left < box.right && rect.right > box.left && rect.top < box.bottom && rect.bottom > box.top
        if (within && child.checkVisibility({ opacityProperty: true, visibilityProperty: true })) found.push(rect)
      }
      if (parent.getBoundingClientRect().height > box.height * 2) break
      inner = parent
    }
    return found
  }

  private fits(rect: DOMRect): boolean {
    const box = this.field.getBoundingClientRect()
    return rect.left >= box.left - AROUND && rect.right <= box.right + AROUND && rect.top >= box.top - AROUND && rect.bottom <= box.bottom + AROUND
  }

  private covered(x: number, y: number): boolean {
    let root: Document | ShadowRoot = document
    let top: Element | undefined
    for (;;) {
      top = root.elementsFromPoint(x, y).find(element => !element.hasAttribute('data-veilix'))
      if (!top?.shadowRoot || !holds(top, this.field) || top.shadowRoot === root) break
      root = top.shadowRoot
    }
    if (!top || top === this.field || holds(top, this.field)) return false
    return !this.field.parentElement?.contains(top) || !this.fits(top.getBoundingClientRect())
  }

  owns(event: Event): boolean {
    return event.composedPath().includes(this.surface.host)
  }

  remove(): void {
    this.release()
    this.surface.remove()
  }
}
