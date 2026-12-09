import { APP } from './translations-app'
import type { Lang } from './translations'

export function planLabel(plan: string | null | undefined, lang: Lang = 'fr') {
  return (plan && APP[lang].plans[plan]) || 'Pro'
}
