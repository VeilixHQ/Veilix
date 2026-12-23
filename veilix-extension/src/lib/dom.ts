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
  plus: ['M12 5v14', 'M5 12h14'],
} as const

export function icon(name: keyof typeof ICONS): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', 'icone')
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', d)
    svg.append(path)
  }
  return svg
}

const MARK = [
  '91.00,14.06 68.80,15.23 44.84,62.37 44.45,46.40 9.00,33.35 9.39,39.97 10.75,47.76 12.90,54.19 16.60,61.39 22.05,68.80 29.06,76.00 38.61,83.60 43.28,86.71 44.25,86.71 64.12,68.99',
  '44.84,42.70 44.64,20.88 39.58,13.09 23.80,14.45 16.40,16.40 9.00,19.71 9.19,30.81',
]

export function mark(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '8 12.5 84 75')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', 'marque')
  for (const points of MARK) {
    const polygon = document.createElementNS(SVG, 'polygon')
    polygon.setAttribute('points', points)
    svg.append(polygon)
  }
  return svg
}

type ButtonOptions = {
  label: string
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger'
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
