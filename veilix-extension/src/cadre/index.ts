import type { ToFrame } from '../lib/frame.ts'
import { h } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import { resolveTheme } from '../lib/theme.ts'
import { Page } from './page.ts'
import { Panel, REMEASURE_MS } from './panel.ts'

function tell(page: Page, { text, state }: Extract<ToFrame, { type: 'tell' }>): void {
  const root = document.documentElement
  root.dataset.theme = resolveTheme(state.theme)
  root.lang = state.lang
  const box = h('p', { class: 'annonce', role: 'status' })
  document.body.replaceChildren(box)
  box.textContent = text
  const measure = (): void => {
    const height = box.offsetHeight
    if (height) page.post({ type: 'shape', height, light: true, done: true })
    else setTimeout(measure, REMEASURE_MS)
  }
  measure()
  new ResizeObserver(measure).observe(box)
}

async function welcome(event: MessageEvent): Promise<void> {
  const [port] = event.ports
  const token = (event.data as { token?: unknown } | null)?.token
  if (event.source !== parent || !port || typeof token !== 'string') return
  const claim = await ask({ type: 'frame:claim', token })
  if (!claim.ok || !claim.value) return
  removeEventListener('message', listen)
  let panel: Panel | null = null
  const page = new Page(port, message => {
    if (message.type === 'tell') return tell(page, message)
    panel ??= new Panel(page)
    if (message.type !== 'answer') panel.receive(message)
  })
  page.post({ type: 'ready' })
}

const listen = (event: MessageEvent): void => { void welcome(event) }

if (parent !== window) addEventListener('message', listen)
