import type { Theme } from './types.ts'

const dark = matchMedia('(prefers-color-scheme: dark)')

export function resolveTheme(theme: Theme): 'light' | 'dark' {
  if (theme !== 'system') return theme
  return dark.matches ? 'dark' : 'light'
}

export function onSystemTheme(listener: () => void): void {
  dark.addEventListener('change', listener)
}
