import { normalizeHost } from './sites.ts'
import type { Settings } from './types.ts'

export const DEFAULTS: Settings = {
  theme: 'system',
  lang: 'auto',
  detect: true,
  suggest: true,
  prefer: 'existing',
  iconClick: 'panel',
  insert: 'direct',
  short: false,
  domainId: null,
  history: true,
  notifications: false,
  mutedSites: [],
  sort: 'recent',
}

function choice<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? value as T : fallback
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

export function readSettings(stored: unknown): Settings {
  const data = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>
  const muted = Array.isArray(data.mutedSites) ? data.mutedSites : []
  return {
    theme: choice(data.theme, ['system', 'light', 'dark'], DEFAULTS.theme),
    lang: choice(data.lang, ['auto', 'fr', 'en'], DEFAULTS.lang),
    detect: flag(data.detect, DEFAULTS.detect),
    suggest: flag(data.suggest, DEFAULTS.suggest),
    prefer: choice(data.prefer, ['existing', 'new'], DEFAULTS.prefer),
    iconClick: choice(data.iconClick, ['panel', 'direct'], DEFAULTS.iconClick),
    insert: choice(data.insert, ['direct', 'ask'], DEFAULTS.insert),
    short: flag(data.short, DEFAULTS.short),
    domainId: typeof data.domainId === 'number' && Number.isSafeInteger(data.domainId) ? data.domainId : null,
    history: flag(data.history, DEFAULTS.history),
    notifications: flag(data.notifications, DEFAULTS.notifications),
    mutedSites: [...new Set(muted.filter((host): host is string => typeof host === 'string' && normalizeHost(host) === host))],
    sort: choice(data.sort, ['recent', 'used', 'name', 'blocked'], DEFAULTS.sort),
  }
}
