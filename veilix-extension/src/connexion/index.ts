import { CONNECT_PATH } from '../lib/config.ts'
import { ask } from '../lib/messages.ts'

const FROM = 'veilix-extension'

function post(message: Record<string, unknown>): void {
  window.postMessage({ from: FROM, ...message }, location.origin)
}

async function introduce(): Promise<void> {
  if (location.pathname !== CONNECT_PATH) {
    const present = await ask({ type: 'bridge:present' })
    if (present.ok) post({ type: 'present', connected: present.value })
    return
  }
  const offer = await ask({ type: 'bridge:offer' })
  if (!offer.ok) return
  if (offer.value.connected) post({ type: 'present', connected: true })
  else post({ type: 'offer', tokenHash: offer.value.hash, name: offer.value.name })
}

window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin) return
  const data = event.data as { from?: unknown; type?: unknown } | null
  if (data?.from !== 'veilix-site') return
  if (data.type === 'ready') void introduce()
  if (data.type === 'toolbar') void ask({ type: 'bridge:pinned' }).then(result => { if (result.ok) post({ type: 'toolbar', pinned: result.value }) })
  if (data.type === 'connected') {
    void ask({ type: 'bridge:connected' }).then(result => post(result.ok ? { type: 'confirmed' } : { type: 'failed', reason: result.error }))
  }
})

void introduce()
