import { leaveForPayment } from '@/lib/crypto'

const PAYMENT_HOSTS = ['checkout.stripe.com', 'billing.stripe.com']

export class PaymentRedirectError extends Error {}

export function paymentTarget(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const target = new URL(value)
    if (target.protocol !== 'https:' || target.username || target.password || target.port) return null
    return PAYMENT_HOSTS.includes(target.hostname) ? target.toString() : null
  } catch {
    return null
  }
}

export function goToPayment(value: unknown): void {
  const target = paymentTarget(value)
  if (!target) throw new PaymentRedirectError('PAYMENT_URL_REFUSED')
  leaveForPayment()
  window.location.assign(target)
}
