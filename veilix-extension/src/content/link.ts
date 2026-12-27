import type { FromFrame, ToFrame } from '../lib/frame.ts'
import { ask } from '../lib/messages.ts'

const READY_MS = 5000

function reach(url: string): string {
  const { protocol, origin, host } = new URL(url)
  return protocol === 'chrome-extension:' ? `${protocol}//${chrome.runtime.id}` : origin === 'null' ? `${protocol}//${host}` : origin
}

export class Link {
  readonly frame = document.createElement('iframe')
  private readonly receive: (message: FromFrame) => void
  private readonly lost: () => void
  private port: MessagePort | null = null
  private ready = false
  private closed = false
  private queue: ToFrame[] = []

  constructor(receive: (message: FromFrame) => void, lost: () => void) {
    this.receive = receive
    this.lost = lost
    const url = chrome.runtime.getURL('cadre.html')
    this.frame.className = 'cadre'
    this.frame.title = 'Veilix'
    if ('credentialless' in this.frame) Object.assign(this.frame, { credentialless: true, allow: 'clipboard-write' })
    const token = ask({ type: 'site:frame' })
    let sent = false
    this.frame.addEventListener('load', () => {
      if (!sent) {
        sent = true
        this.frame.contentWindow?.location.replace(url)
        return
      }
      if (this.port) return this.fail()
      void token.then(reply => (reply.ok ? this.greet(reply.value, reach(url)) : this.fail()))
    })
    setTimeout(() => { if (!this.ready) this.fail() }, READY_MS)
  }

  private greet(token: string, origin: string): void {
    const channel = new MessageChannel()
    this.port = channel.port1
    this.port.onmessage = event => {
      const message = event.data as FromFrame
      if (message.type !== 'ready') return this.receive(message)
      this.ready = true
      for (const waiting of this.queue.splice(0)) this.post(waiting)
    }
    this.frame.contentWindow?.postMessage({ token }, origin, [channel.port2])
  }

  private fail(): void {
    if (this.closed) return
    this.drop()
    this.lost()
  }

  get alive(): boolean {
    return !this.closed && this.frame.isConnected
  }

  post(message: ToFrame): void {
    if (this.ready) this.port?.postMessage(message)
    else this.queue.push(message)
  }

  drop(): void {
    this.closed = true
    this.port?.close()
    this.frame.remove()
  }
}
