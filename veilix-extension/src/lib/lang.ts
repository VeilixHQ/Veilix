import type { LangChoice } from './types.ts'

export type Lang = 'fr' | 'en'

export function resolveLang(choice: LangChoice): Lang {
  if (choice !== 'auto') return choice
  return chrome.i18n.getUILanguage().toLowerCase().startsWith('fr') ? 'fr' : 'en'
}
