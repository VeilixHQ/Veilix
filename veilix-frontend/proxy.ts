import { NextRequest, NextResponse } from 'next/server'

function apiOrigin(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000').origin
  } catch {
    return 'http://127.0.0.1:8000'
  }
}

const PAIEMENT = /^\/(en\/)?paiement(\/|$)/

function loopback(host: string | null): boolean {
  const name = (host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase()
  return name === 'localhost' || name === '127.0.0.1' || name === '::1'
}

function buildContentSecurityPolicy(nonce: string, isDev: boolean, paiement: boolean, local = false): string {
  const connectSources = ["'self'", apiOrigin()]
  if (paiement) {
    connectSources.push('https://api.stripe.com')
  }
  if (isDev) {
    connectSources.push('ws://localhost:*', 'ws://127.0.0.1:*')
  }

  const directives = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self'${isDev ? " 'unsafe-inline'" : ''}`,
    "style-src-attr 'unsafe-inline'",
    "font-src 'self'",
    `img-src 'self' blob: data:${paiement ? ' https://*.stripe.com' : ''}`,
    `connect-src ${connectSources.join(' ')}`,
    "manifest-src 'self'",
    paiement ? 'frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com' : "frame-src 'none'",
    "worker-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ]
  if (!isDev && !local) {
    directives.push('upgrade-insecure-requests')
  }
  return directives.join('; ')
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const contentSecurityPolicy = buildContentSecurityPolicy(nonce, process.env.NODE_ENV === 'development', PAIEMENT.test(request.nextUrl.pathname), loopback(request.headers.get('host')))

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('x-veilix-lang', /^\/en(\/|$)/.test(request.nextUrl.pathname) ? 'en' : 'fr')
  requestHeaders.set('Content-Security-Policy', contentSecurityPolicy)

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  })
  response.headers.set('Content-Security-Policy', contentSecurityPolicy)
  return response
}

export const config = {
  matcher: [
    '/((?!_next/static/|_next/image$|favicon\\.ico$).*)',
  ],
}
