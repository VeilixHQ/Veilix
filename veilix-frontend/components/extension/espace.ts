import { getAccount } from '@/lib/api'
import { getIdentity } from '@/lib/crypto'

export type EspaceRelie = 'meme' | 'autre' | 'inconnu'

export async function comparerEspace(ouvertLe: string | null): Promise<EspaceRelie> {
  try {
    if (!ouvertLe || !(await getIdentity())) return 'inconnu'
    const { created_at } = await getAccount()
    if (!created_at) return 'inconnu'
    return created_at === ouvertLe ? 'meme' : 'autre'
  } catch {
    return 'inconnu'
  }
}
