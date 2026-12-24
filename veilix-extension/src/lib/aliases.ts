import { belongsTo } from './sites.ts'
import type { Alias, AliasStatus, Recent } from './types.ts'

export type SortOrder = 'recent' | 'used' | 'name'
export type Filter = 'all' | AliasStatus | 'leak' | 'blocked' | 'unlinked'

const RANK: Record<AliasStatus, number> = { active: 0, pending: 1, disabled: 2 }

export function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
}

export function matchesQuery(alias: Alias, query: string): boolean {
  const wanted = fold(query)
  if (!wanted) return true
  return [alias.address, alias.label ?? '', ...alias.sites].some(field => fold(field).includes(wanted))
}

export function matchesFilter(alias: Alias, filter: Filter): boolean {
  if (filter === 'all') return true
  if (filter === 'leak') return alias.leakAt !== null
  if (filter === 'blocked') return alias.blocked > 0
  if (filter === 'unlinked') return alias.sites.length === 0
  return alias.status === filter
}

export function newestFirst(a: Alias, b: Alias): number {
  return b.id - a.id
}

export function forSite(aliases: Alias[], host: string | null): Alias[] {
  if (!host) return []
  return aliases
    .filter(alias => alias.sites.some(site => belongsTo(host, site)))
    .sort((a, b) => RANK[a.status] - RANK[b.status] || newestFirst(a, b))
}

function lastUse(recents: Recent[], id: number): number {
  return recents.reduce((latest, recent) => (recent.id === id ? Math.max(latest, recent.at) : latest), 0)
}

export function sortAliases(aliases: Alias[], order: SortOrder, recents: Recent[]): Alias[] {
  const list = [...aliases]
  if (order === 'used') return list.sort((a, b) => lastUse(recents, b.id) - lastUse(recents, a.id) || newestFirst(a, b))
  if (order === 'name') return list.sort((a, b) => (a.label ?? a.address).localeCompare(b.label ?? b.address) || newestFirst(a, b))
  return list.sort(newestFirst)
}
