export const STATUS_PAGE_URL = 'https://status.veilix.fr'

export type ServiceState = 'operational' | 'degraded' | 'downtime' | 'maintenance'

export type ServiceDay = { day: string; state: ServiceState }

export type Service = { name: string; state: ServiceState; availability: number; days: ServiceDay[] }

export type StatusSnapshot = { state: ServiceState; services: Service[]; checkedAt: string }

const STATES: readonly ServiceState[] = ['operational', 'degraded', 'downtime', 'maintenance']

function asState(value: unknown): ServiceState | null {
  return typeof value === 'string' && (STATES as readonly string[]).includes(value) ? (value as ServiceState) : null
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

export function parseStatusPage(raw: unknown, checkedAt: string): StatusSnapshot | null {
  const root = record(raw)
  const attributes = record(record(root?.data)?.attributes)
  const state = asState(attributes?.aggregate_state)
  if (!state) return null
  const included = Array.isArray(root?.included) ? root.included : []
  const services: Service[] = []
  for (const item of included) {
    const entry = record(item)
    if (entry?.type !== 'status_page_resource') continue
    const attrs = record(entry.attributes)
    const name = typeof attrs?.public_name === 'string' ? attrs.public_name.slice(0, 80) : null
    const serviceState = asState(attrs?.status)
    const availability = typeof attrs?.availability === 'number' && Number.isFinite(attrs.availability) ? Math.min(1, Math.max(0, attrs.availability)) : null
    if (!name || !serviceState || availability === null) continue
    const history = Array.isArray(attrs?.status_history) ? attrs.status_history : []
    const days: ServiceDay[] = []
    for (const h of history.slice(-90)) {
      const day = record(h)
      const dayState = asState(day?.status)
      if (dayState && typeof day?.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day.day)) days.push({ day: day.day, state: dayState })
    }
    services.push({ name, state: serviceState, availability, days })
  }
  return { state, services, checkedAt }
}

export const STATUS_TEXT = {
  fr: {
    operational: 'Tous les services fonctionnent',
    degraded: 'Service perturbé',
    downtime: 'Panne en cours',
    maintenance: 'Maintenance en cours',
    unknown: 'État du service',
    short: { operational: 'Tout fonctionne', degraded: 'Service perturbé', downtime: 'Panne en cours', maintenance: 'En maintenance' },
    service: { operational: 'Opérationnel', degraded: 'Perturbé', downtime: 'En panne', maintenance: 'En maintenance' },
  },
  en: {
    operational: 'All systems operational',
    degraded: 'Degraded performance',
    downtime: 'Ongoing outage',
    maintenance: 'Maintenance in progress',
    unknown: 'Service status',
    short: { operational: 'All operational', degraded: 'Degraded service', downtime: 'Ongoing outage', maintenance: 'Maintenance' },
    service: { operational: 'Operational', degraded: 'Degraded', downtime: 'Down', maintenance: 'Maintenance' },
  },
} as const
