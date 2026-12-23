export type Alias = {
  id: number
  alias_email: string
  destination_email: string
  label: string | null
  status: string
  domain_id?: number | null
  forwarded_count?: number
  blocked_count?: number
  undelivered_count?: number
  leak_detected_at?: string | null
  sites?: string[]
}

export type StatusFilter = 'all' | 'active' | 'disabled' | 'pending'
export type SortOrder = 'recent' | 'forwarded' | 'blocked'

export const STATUS_FILTERS: StatusFilter[] = ['all', 'active', 'disabled', 'pending']
export const SORT_ORDERS: SortOrder[] = ['recent', 'forwarded', 'blocked']

export function normalize(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

export function aliasMatches(alias: Alias, query: string) {
  const q = normalize(query)
  if (!q) return true
  return [alias.alias_email, alias.label ?? '', alias.destination_email, ...(alias.sites ?? [])].some(field => normalize(field).includes(q))
}

export function sortAliases(list: Alias[], order: SortOrder) {
  const sorted = [...list]
  if (order === 'forwarded') return sorted.sort((a, b) => (b.forwarded_count ?? 0) - (a.forwarded_count ?? 0) || b.id - a.id)
  if (order === 'blocked') return sorted.sort((a, b) => (b.blocked_count ?? 0) - (a.blocked_count ?? 0) || b.id - a.id)
  return sorted.sort((a, b) => b.id - a.id)
}
