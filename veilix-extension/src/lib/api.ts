import { API_URL, REQUEST_TIMEOUT_MS } from './config.ts'
import { VeilixError, codeFromResponse } from './errors.ts'
import type { Account, Alias, AliasStatus, Domain } from './types.ts'

type Json = Record<string, unknown>

export type NewAlias = {
  site?: string
  label?: string
  short?: boolean
  domain_id?: number
}

function invalid(): never {
  throw new VeilixError('invalid')
}

function record(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : invalid()
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : invalid()
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : invalid()
}

function optionalText(value: unknown): string | null {
  return value === null || value === undefined ? null : text(value)
}

function whole(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : invalid()
}

function status(value: unknown): AliasStatus {
  return value === 'active' || value === 'disabled' || value === 'pending' ? value : invalid()
}

const ADDRESS = /^[^\s@<>"(),:;[\]\\\p{C}]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/iu

export function parseAlias(value: unknown): Alias {
  const data = record(value)
  const address = text(data.alias_email)
  if (!ADDRESS.test(address)) invalid()
  return {
    id: whole(data.id),
    address,
    destination: text(data.destination_email),
    label: optionalText(data.label),
    status: status(data.status),
    forwarded: whole(data.forwarded_count ?? 0),
    blocked: whole(data.blocked_count ?? 0),
    leakAt: optionalText(data.leak_detected_at),
    sites: list(data.sites ?? []).map(text),
    createdAt: optionalText(data.created_at),
  }
}

export function parseAccount(value: unknown): Account {
  const data = record(value)
  return { plan: text(data.plan), used: whole(data.aliases_used), quota: data.alias_quota === null || data.alias_quota === undefined ? null : whole(data.alias_quota), openedAt: typeof data.created_at === 'string' ? data.created_at : null }
}

export function parseDomains(value: unknown): Domain[] {
  return list(value).map(record).filter(item => item.verified === true).map(item => ({ id: whole(item.id), name: text(item.domain) }))
}

function readable(value: unknown): Alias[] {
  try {
    return [parseAlias(value)]
  } catch {
    return []
  }
}

const late = (error: unknown): boolean => error instanceof DOMException && error.name === 'TimeoutError'

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>

export class Api {
  private readonly token: string
  private readonly send: Fetcher
  clock: number | null = null

  constructor(token: string, send: Fetcher = (url, init) => fetch(url, init)) {
    this.token = token
    this.send = send
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    let response: Response
    try {
      response = await this.send(`${API_URL}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      })
    } catch (error) {
      throw new VeilixError(late(error) ? 'timeout' : navigator.onLine === false ? 'offline' : 'unreachable')
    }
    this.clock = Date.parse(response.headers.get('Date') ?? '') || null
    let data: unknown
    try {
      data = await response.json()
    } catch (error) {
      if (late(error)) throw new VeilixError('timeout')
      throw new VeilixError(response.ok ? 'invalid' : codeFromResponse(response.status, null, path, response.headers.get('Retry-After')))
    }
    if (!response.ok) {
      const detail = typeof data === 'object' && data !== null ? (data as Json).detail : null
      throw new VeilixError(codeFromResponse(response.status, detail, path, response.headers.get('Retry-After')))
    }
    return data
  }

  async account(): Promise<Account> {
    return parseAccount(await this.request('GET', '/key/me'))
  }

  async domains(): Promise<Domain[]> {
    return parseDomains(await this.request('GET', '/domains'))
  }

  async aliases(): Promise<Alias[]> {
    const items = list(await this.request('GET', '/alias'))
    const aliases = items.flatMap(readable)
    return items.length && !aliases.length ? invalid() : aliases
  }

  async create(body: NewAlias): Promise<Alias> {
    return parseAlias(await this.request('POST', '/alias', body))
  }

  async setActive(id: number, active: boolean): Promise<Alias> {
    return parseAlias(await this.request('PATCH', `/alias/${id}/${active ? 'enable' : 'disable'}`))
  }

  async setLabel(id: number, label: string): Promise<Alias> {
    return parseAlias(await this.request('PATCH', `/alias/${id}`, { label }))
  }

  async setSites(id: number, sites: string[]): Promise<Alias> {
    return parseAlias(await this.request('PUT', `/alias/${id}/sites`, { sites }))
  }

  async remove(id: number): Promise<void> {
    await this.request('DELETE', `/alias/${id}`)
  }

  async close(): Promise<void> {
    await this.request('DELETE', '/extension/session')
  }
}
