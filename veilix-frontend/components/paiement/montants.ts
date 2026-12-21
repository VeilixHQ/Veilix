import type { OffreStripe } from '@/lib/api'
import type { OffreId } from '@/lib/offres'
import type { Lang } from '@/lib/translations'
import { APP } from '@/lib/translations-app'
import { dateApres, formatDate, formatMontant, type Periode, type ResumeCaisse } from './format'

export type Prix = { centimes: number; devise: string; periode: Periode }
export type PrixOffres = Partial<Record<OffreId, Prix>>

export function prixDepuis(offres: OffreStripe[]): PrixOffres {
  const prix: PrixOffres = {}
  for (const offre of offres) prix[offre.id] = { centimes: offre.amount, devise: offre.currency, periode: offre.interval === 'monthly' ? 'month' : 'year' }
  return prix
}

export function economieAnnuelle(prix: PrixOffres): { centimes: number; devise: string } | null {
  const mensuel = prix['pro-mensuel']
  const annuel = prix['pro-annuel']
  if (!mensuel || !annuel || mensuel.devise !== annuel.devise) return null
  const ecart = mensuel.centimes * 12 - annuel.centimes
  return ecart > 0 ? { centimes: ecart, devise: annuel.devise } : null
}

export function libellePrix(prix: Prix, lang: Lang) {
  const t = APP[lang].paiement
  return t.perPeriod(formatMontant(prix.centimes, prix.devise, lang), t.period[prix.periode])
}

export type Lecture = {
  aujourdhui: string
  montant: string
  parPeriode: string
  chaque: string
  date: string
  essai: { jours: number; fin: string } | null
}

export function lire(resume: ResumeCaisse, lang: Lang): Lecture {
  const t = APP[lang].paiement
  const montant = formatMontant(resume.prochainCentimes, resume.devise, lang)
  const essai = resume.essai ? { jours: resume.essai.jours, fin: formatDate(resume.essai.fin, lang) } : null
  return {
    aujourdhui: formatMontant(resume.totalCentimes, resume.devise, lang),
    montant,
    parPeriode: t.perPeriod(montant, t.period[resume.periode]),
    chaque: t.every[resume.periode],
    date: essai ? essai.fin : formatDate(dateApres(resume.periode), lang),
    essai,
  }
}
