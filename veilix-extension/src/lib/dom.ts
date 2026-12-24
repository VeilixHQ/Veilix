type Child = Node | string | null | undefined | false
type Props = {
  class?: string
  text?: string
  on?: Partial<{ [K in keyof HTMLElementEventMap]: (event: HTMLElementEventMap[K]) => void }>
  [attribute: string]: unknown
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (name === 'text') element.textContent = String(value)
    else if (name === 'on') for (const [event, listener] of Object.entries(value as object)) element.addEventListener(event, listener as EventListener)
    else element.setAttribute(name, value === true ? '' : String(value))
  }
  element.append(...children.filter((child): child is Node | string => child !== null && child !== undefined && child !== false))
  return element
}

const SVG = 'http://www.w3.org/2000/svg'

export const ICONS = {
  copy: ['M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z', 'M16 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  back: ['M15 5l-7 7 7 7'],
  next: ['M9 5l7 7-7 7'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M20 20l-4-4'],
  settings: ['M4 7h9', 'M17 7h3', 'M4 17h3', 'M11 17h9', 'M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', 'M9 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
  expand: ['M14 4h6v6', 'M20 4l-7 7', 'M10 20H4v-6', 'M4 20l7-7'],
  home: ['M4 11l8-7 8 7', 'M6 9.5V19a1 1 0 0 0 1 1h3v-5h4v5h3a1 1 0 0 0 1-1V9.5'],
  shield: ['M12 3.5l7 2.5v5.5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z', 'M9 12l2.2 2.2L15 10.3'],
  warn: ['M12 4.5l8.5 15h-17z', 'M12 10.5v4', 'M12 17v.01'],
  stop: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M6.5 6.5l11 11'],
  link: ['M10.5 13.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1', 'M13.5 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1'],
  filter: ['M4 7h16', 'M7 12h10', 'M10 17h4'],
  more: ['M12 6v.01', 'M12 12v.01', 'M12 18v.01'],
  plus: ['M12 5v14', 'M5 12h14'],
  down: ['M7 10l5 5 5-5'],
  mail: ['M5 6h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z', 'M4.5 7.5L12 13l7.5-5.5'],
  insert: ['M4 12h11', 'M11 8l4 4-4 4', 'M20 5v14'],
} as const

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>, ...children: Node[]): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
  element.append(...children)
  return element
}

export function icon(name: keyof typeof ICONS): SVGSVGElement {
  return svg('svg', { 'viewBox': '0 0 24 24', 'aria-hidden': 'true', 'class': 'icone' }, ...ICONS[name].map(d => svg('path', { d })))
}

const MARK = [
  '91.00,14.06 68.80,15.23 44.84,62.37 44.45,46.40 9.00,33.35 9.39,39.97 10.75,47.76 12.90,54.19 16.60,61.39 22.05,68.80 29.06,76.00 38.61,83.60 43.28,86.71 44.25,86.71 64.12,68.99',
  '44.84,42.70 44.64,20.88 39.58,13.09 23.80,14.45 16.40,16.40 9.00,19.71 9.19,30.81',
]

export function mark(): SVGSVGElement {
  return svg('svg', { 'viewBox': '8 12.5 84 75', 'aria-hidden': 'true', 'class': 'marque' }, ...MARK.map(points => svg('polygon', { points })))
}

type ButtonOptions = {
  label: string
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'final'
  symbol?: keyof typeof ICONS
  iconOnly?: boolean
  name?: string
  disabled?: boolean
  block?: boolean
  act: () => unknown
}

export function button({ label, kind = 'secondary', symbol, iconOnly, name, disabled, block, act }: ButtonOptions): HTMLButtonElement {
  return h('button', {
    'type': 'button',
    'class': ['btn', `btn--${kind}`, iconOnly && 'btn--icone', block && 'btn--bloc'].filter(Boolean).join(' '),
    'aria-label': iconOnly ? label : name,
    'title': iconOnly ? label : undefined,
    'disabled': disabled,
    'on': { click: event => { if (event.isTrusted && event.detail < 2) void act() } },
  }, symbol ? icon(symbol) : null, iconOnly ? null : h('span', { text: label }))
}

export function spinner(label: string): HTMLElement {
  return h('div', { class: 'attente', role: 'status' }, h('span', { 'class': 'rond', 'aria-hidden': 'true' }), h('span', { text: label }))
}

export function tile(name: string | null): HTMLElement {
  const letter = name?.match(/[\p{L}\p{N}]/u)?.[0]
  return h('span', { 'class': 'vignette', 'aria-hidden': 'true' }, letter ? letter.toLocaleUpperCase() : icon('mail'))
}

const COPIED_MS = 1800

export function copyButton(label: string, done: string, act: () => Promise<boolean>): HTMLButtonElement {
  let timer: ReturnType<typeof setTimeout> | undefined
  const show = (copied: boolean) => {
    control.replaceChildren(icon(copied ? 'check' : 'copy'))
    control.classList.toggle('btn--fait', copied)
    control.setAttribute('aria-label', copied ? done : label)
  }
  const control = button({ label, kind: 'ghost', symbol: 'copy', iconOnly: true, act: async () => {
    if (!await act()) return
    clearTimeout(timer)
    show(true)
    timer = setTimeout(() => show(false), COPIED_MS)
  } })
  return control
}

export function address(value: string, className: string): HTMLElement {
  const at = value.lastIndexOf('@')
  return at < 1 ? h('span', { class: className, text: value }) : h('span', { class: className }, value.slice(0, at), h('wbr'), value.slice(at))
}

export function addressBox(value: string, control: HTMLElement): HTMLElement {
  return h('div', { class: 'boite' }, address(value, 'adresse'), control)
}

export function success(text: string): HTMLElement {
  return h('p', { class: 'reussite', role: 'status' }, h('span', { 'class': 'reussite__rond', 'aria-hidden': 'true' }, icon('check')), h('span', { text }))
}

export function chooser(select: HTMLSelectElement, quiet = false): HTMLElement {
  return h('span', { class: quiet ? 'choix choix--discret' : 'choix' }, select, icon('down'))
}
