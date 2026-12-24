import type { ErrorCode } from './types.ts'

export class VeilixError extends Error {
  code: ErrorCode

  constructor(code: ErrorCode) {
    super(code)
    this.name = 'VeilixError'
    this.code = code
  }
}

export function codeOf(error: unknown): ErrorCode {
  return error instanceof VeilixError ? error.code : 'unknown'
}

const DETAILS: Record<string, ErrorCode> = {
  DEVICE_LIMIT: 'device-limit',
  PAYMENT_REQUIRED: 'payment',
  LIMIT_REACHED_PRO: 'quota-pro',
  LIMIT_REACHED: 'quota',
  NO_CREDITS: 'credits',
  NO_DESTINATION: 'destination',
  DESTINATION_LIMIT: 'destination-limit',
  SITE_INVALID: 'site',
  PACK_REQUIRED: 'domain',
  DOMAIN_NOT_VERIFIED: 'domain',
  CUSTOM_DOMAINS_UNAVAILABLE: 'domain',
}

const BRIEF_S = 3600

export function codeFromResponse(status: number, detail: unknown, path: string, wait: string | null = null): ErrorCode {
  const known = typeof detail === 'string' ? DETAILS[detail] : undefined
  if (known) return known
  if (status === 401) return 'expired'
  if (status === 402) return 'payment'
  if (status === 403) return 'suspended'
  if (status === 404) return path === '/alias' ? 'domain' : 'gone'
  if (status === 429) return wait !== null && Number(wait) <= BRIEF_S ? 'busy' : 'rate'
  if (status >= 500) return 'server'
  return 'refused'
}

export const UNCERTAIN: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['offline', 'unreachable', 'timeout', 'server', 'invalid'])
