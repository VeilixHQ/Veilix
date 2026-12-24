import { belongsTo } from './sites.ts'
import type { Account, Alias, AliasStatus, Recent, SortOrder } from './types.ts'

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

export function nameOf(alias: Alias): string {
  return alias.label ?? alias.sites[0] ?? alias.address
}

export function matchedSite(alias: Alias, query: string): string | null {
  const wanted = fold(query)
  return (wanted && alias.sites.find(site => fold(site).includes(wanted))) || null
}

export function needsCheck(alias: Alias): boolean {
  return alias.leakAt !== null && alias.status !== 'disabled'
}

export function waits(alias: Alias): boolean {
  return alias.status === 'pending' && alias.leakAt === null
}

export function matchesFilter(alias: Alias, filter: Filter): boolean {
  if (filter === 'all') return true
  if (filter === 'leak') return needsCheck(alias)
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
  if (order === 'name') return list.sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base', numeric: true }) || newestFirst(a, b))
  if (order === 'blocked') return list.sort((a, b) => b.blocked - a.blocked || newestFirst(a, b))
  return list.sort(newestFirst)
}

export function roomLeft(account: Account | null | undefined): number {
  return account?.quota ? Math.max(0, account.quota - account.used) : Infinity
}

export function fullness(account: Account | null | undefined): 'quota' | 'quota-pro' | null {
  if (!account?.quota || account.used < account.quota) return null
  return account.plan === 'pro' ? 'quota-pro' : 'quota'
}
