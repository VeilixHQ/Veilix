import type { StripeCheckoutSession } from '@stripe/stripe-js'
import type { Lang } from '@/lib/translations'

export type Periode = 'month' | 'year'

export type ResumeCaisse = {
  essai: { fin: number; jours: number } | null
  totalCentimes: number
  prochainCentimes: number
  devise: string
  periode: Periode
  expiree: boolean
}

const REGION: Record<Lang, string> = { fr: 'fr-FR', en: 'en-IE' }

export function resumer(session: StripeCheckoutSession): ResumeCaisse {
  const recurrent = session.recurring
  const essai = recurrent?.trial
  const total = session.total.total.minorUnitsAmount
  return {
    essai: essai ? { fin: essai.trialEnd, jours: essai.trialPeriodDays } : null,
    totalCentimes: total,
    prochainCentimes: recurrent?.dueNext.total.minorUnitsAmount ?? total,
    devise: session.currency,
    periode: recurrent?.interval === 'month' ? 'month' : 'year',
    expiree: session.status.type === 'expired',
  }
}

export function formatMontant(centimes: number, devise: string, lang: Lang) {
  const decimales = centimes % 100 === 0 ? 0 : 2
  return new Intl.NumberFormat(REGION[lang], { style: 'currency', currency: devise.toUpperCase(), minimumFractionDigits: decimales, maximumFractionDigits: decimales }).format(centimes / 100)
}

export function formatDate(secondes: number, lang: Lang) {
  const date = new Date(secondes * 1000)
  const texte = new Intl.DateTimeFormat(REGION[lang], { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
  return lang === 'fr' && date.getDate() === 1 ? texte.replace(/^1 /, '1er ') : texte
}

export function dateApres(periode: Periode, depuis = Date.now()) {
  const date = new Date(depuis)
  const jour = date.getDate()
  date.setMonth(date.getMonth() + (periode === 'month' ? 1 : 12), 1)
  const dernierJour = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  date.setDate(Math.min(jour, dernierJour))
  return Math.floor(date.getTime() / 1000)
}
