import { ask } from '../lib/messages.ts'

const FACES = [['sans', 'Veilix Sans', '400 700'], ['mono', 'Veilix Mono', '400']] as const
let asked = false

export async function loadFonts(): Promise<void> {
  if (asked) return
  asked = true
  const reply = await ask({ type: 'site:fonts' })
  if (!reply.ok) return
  for (const [key, family, weight] of FACES) {
    try {
      const bytes = Uint8Array.from(atob(reply.value[key]), letter => letter.charCodeAt(0))
      document.fonts.add(await new FontFace(family, bytes, { weight }).load())
    } catch {
      return
    }
  }
}
