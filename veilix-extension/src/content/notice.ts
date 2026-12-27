import { h } from '../lib/dom.ts'
import { resolveTheme } from '../lib/theme.ts'
import type { SiteState } from '../lib/types.ts'
import { Link } from './link.ts'
import { Surface, parentFor } from './surface.ts'

const MESSAGE_MS = 6000

let shown: Surface | null = null
let speaking: Link | null = null

function lay(state: SiteState, content: Node | string): HTMLElement {
  shown?.remove()
  speaking?.drop()
  speaking = null
  const surface = new Surface('message')
  shown = surface
  const box = h('div', { 'class': 'v annonce', 'data-theme': resolveTheme(state.theme) }, content)
  surface.root.append(box)
  surface.attach(parentFor(null))
  setTimeout(() => {
    surface.remove()
    if (shown !== surface) return
    speaking?.drop()
    speaking = null
  }, MESSAGE_MS)
  return box
}

export function announce(state: SiteState, text: string, bare = text): void {
  const link = new Link(message => {
    if (message.type !== 'shape') return
    box.style.height = `${message.height}px`
    box.classList.remove('annonce--cachee')
  }, () => warn(state, bare))
  const box = lay(state, link.frame)
  speaking = link
  box.classList.add('annonce--cadre', 'annonce--cachee')
  link.post({ type: 'tell', text, state })
}

export function warn(state: SiteState, text: string): void {
  lay(state, h('p', { role: 'alert', text }))
}
