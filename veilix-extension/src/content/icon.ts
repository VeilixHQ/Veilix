import { h, mark } from '../lib/dom.ts'
import { Surface, parentFor } from './surface.ts'
import { isVisible } from './detect.ts'

const SIZE = 28
const MARGIN = 6
const OCCUPIED = 28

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

  constructor(field: HTMLInputElement, label: string, open: (field: HTMLInputElement) => void) {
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

  update(): void {
    if (!isVisible(this.field)) {
      this.box.hidden = true
      return
    }
    this.surface.attach(parentFor(this.field))
    const box = this.field.getBoundingClientRect()
    const rtl = getComputedStyle(this.field).direction === 'rtl'
    const inset = offsetIn(this.field, rtl)
    const x = rtl ? box.left + inset : box.right - inset - SIZE
    const y = box.top + (box.height - SIZE) / 2
    this.box.hidden = this.covered(x + SIZE / 2, y + SIZE / 2)
    if (!this.box.hidden) this.surface.place(this.box, x, y)
  }

  private covered(x: number, y: number): boolean {
    const root = this.field.getRootNode() as Document | ShadowRoot
    const top = root.elementsFromPoint(x, y).find(element => !element.hasAttribute('data-veilix'))
    if (!top || top === this.field || top.contains(this.field)) return false
    return !this.field.parentElement?.contains(top)
  }

  owns(event: Event): boolean {
    return event.composedPath().includes(this.surface.host)
  }

  remove(): void {
    this.surface.remove()
  }
}
