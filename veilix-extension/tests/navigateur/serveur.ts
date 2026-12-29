import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

export type FakeAlias = {
  id: number
  alias_email: string
  destination_email: string
  label: string | null
  status: 'active' | 'disabled' | 'pending'
  domain_id: number | null
  forwarded_count: number
  blocked_count: number
  undelivered_count: number
  leak_detected_at: string | null
  sites: string[]
  created_at: string
}

export type Call = { method: string; path: string; body: Record<string, unknown> | null }

export type Fault = { method: string; path: RegExp; kind: 'offline' | 'lost' | 'status'; status?: number; detail?: string; times: number }

export class FakeApi {
  aliases: FakeAlias[] = []
  calls: Call[] = []
  faults: Fault[] = []
  hashes = new Set<string>()
  delay = 0
  quota = 100
  opened = '2026-12-12T09:30:15.123456'
  domains: { id: number; domain: string; verified: boolean }[] = []
  created: FakeAlias['status'] = 'active'
  private pending = new Set<number>()
  private next = 100
  private server: Server

  constructor() {
    this.server = createServer((request, response) => { void this.answer(request, response) })
  }

  listen(port: number): Promise<void> {
    return new Promise(resolve => { this.server.listen(port, '127.0.0.1', resolve) })
  }

  close(): Promise<void> {
    this.server.closeAllConnections()
    return new Promise(resolve => { this.server.close(() => resolve()) })
  }

  add(alias: Partial<FakeAlias> = {}): FakeAlias {
    const id = ++this.next
    const full: FakeAlias = { id, alias_email: `a${id}f3c9d2e7@alias.veilix.fr`, destination_email: 'c•••@exemple.fr', label: null, status: 'active', domain_id: null, forwarded_count: 0, blocked_count: 0, undelivered_count: 0, leak_detected_at: null, sites: [], created_at: new Date().toISOString().replace('Z', ''), ...alias }
    this.aliases.push(full)
    if (full.status === 'pending') this.pending.add(id)
    return full
  }

  count(method: string, path: string): number {
    return this.calls.filter(call => call.method === method && call.path === path).length
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = new URL(request.url ?? '/', 'http://x').pathname
    const method = request.method ?? 'GET'
    let raw = ''
    for await (const chunk of request) raw += String(chunk)
    const body = raw ? JSON.parse(raw) as Record<string, unknown> : null
    this.calls.push({ method, path, body })
    const fault = this.faults.find(item => item.times > 0 && item.method === method && item.path.test(path))
    if (fault) fault.times--
    if (fault?.kind === 'offline') return void request.socket.destroy()
    if (this.delay) await new Promise(resolve => { setTimeout(resolve, this.delay) })
    if (fault?.kind === 'status') return this.reply(response, fault.status ?? 500, { detail: fault.detail ?? 'Erreur' })
    const token = (request.headers.authorization ?? '').replace('Bearer ', '')
    const hash = createHash('sha256').update(token).digest('hex')
    if (path === '/extension/session' && method === 'DELETE') {
      this.hashes.delete(hash)
      return this.reply(response, 200, { status: 'deleted' })
    }
    if (!token.startsWith('vlx_') || !this.hashes.has(hash)) return this.reply(response, 401, { detail: 'Clé invalide' })
    const [status, value] = this.handle(method, path, body)
    if (fault?.kind === 'lost') {
      response.writeHead(200, { 'content-type': 'application/json', 'content-length': '500' })
      response.write('{')
      await new Promise(resolve => { setTimeout(resolve, 30) })
      return void request.socket.destroy()
    }
    this.reply(response, status, value)
  }

  private reply(response: ServerResponse, status: number, value: unknown): void {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(JSON.stringify(value))
  }

  private handle(method: string, path: string, body: Record<string, unknown> | null): [number, unknown] {
    if (path === '/key/me') return [200, { plan: 'pro', status: 'active', credits: 0, aliases_used: this.aliases.filter(alias => alias.status !== 'disabled').length, alias_quota: this.quota, created_at: this.opened }]
    if (path === '/domains') return [200, this.domains]
    if (path === '/alias' && method === 'GET') return [200, this.aliases]
    if (path === '/alias' && method === 'POST') return [200, this.add({ sites: typeof body?.site === 'string' ? [registrable(body.site)] : [], label: typeof body?.label === 'string' ? body.label : null, domain_id: typeof body?.domain_id === 'number' ? body.domain_id : null, status: this.created })]
    const match = /^\/alias\/(\d+)(\/enable|\/disable|\/sites)?$/.exec(path)
    const alias = this.aliases.find(item => item.id === Number(match?.[1]))
    if (!alias) return [404, { detail: 'Alias introuvable' }]
    if (method === 'DELETE') {
      this.aliases = this.aliases.filter(item => item !== alias)
      return [200, { status: 'deleted' }]
    }
    if (match?.[2] === '/enable') alias.status = this.pending.has(alias.id) ? 'pending' : 'active'
    else if (match?.[2] === '/disable') alias.status = 'disabled'
    else if (match?.[2] === '/sites') alias.sites = [...new Set((body?.sites as string[]).map(registrable))]
    else alias.label = (body?.label as string) || null
    return [200, alias]
  }
}

function registrable(host: string): string {
  return host.split('.').slice(-2).join('.')
}
