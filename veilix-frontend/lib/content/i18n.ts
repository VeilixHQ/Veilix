import type { Metadata } from 'next'
import type { Lang } from '@/lib/translations'
import { localizedHref } from '@/lib/i18n-routes'
import { articleJsonLd, pageMetadata } from '@/lib/seo'

export type Faq = { q: string; a: string }

export function routePair(frPath: string) {
  return { fr: frPath, en: localizedHref(frPath, 'en') }
}

export function contentMetadata(frPath: string, lang: Lang, meta: { title: string; description: string }): Metadata {
  return pageMetadata({ path: routePair(frPath)[lang], title: meta.title, description: meta.description, lang })
}

type ArticleArgs = { title: string; description: string; published: string; modified: string; breadcrumb: string; faq?: Faq[] }

export function contentJsonLd(frPath: string, lang: Lang, args: ArticleArgs) {
  return articleJsonLd({ path: routePair(frPath)[lang], ...args, lang })
}

const DATE_FORMATS: Record<Lang, Intl.DateTimeFormat> = {
  fr: new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
  en: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
}

export function updatedLabel(iso: string, lang: Lang): string {
  const date = DATE_FORMATS[lang].format(new Date(`${iso}T00:00:00Z`))
  return lang === 'en' ? `Updated ${date}` : `Mis à jour le ${date}`
}

export function price(amount: number, currency: 'EUR' | 'USD'): string {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount)
}
