'use client'
import { useState, type ReactNode } from 'react'
import { Check, ChevronDown, Lock } from 'lucide-react'
import { Accordion } from '@/components/ui'
import { planDe, type OffreId } from '@/lib/offres'
import type { Lang } from '@/lib/translations'
import { APP } from '@/lib/translations-app'
import { formatMontant, type ResumeCaisse } from './format'
import { economieAnnuelle, libellePrix, lire, type PrixOffres } from './montants'

const VISIBLES = 5

function nomOffre(offre: OffreId, lang: Lang) {
  const t = APP[lang].paiement
  const plan = planDe(offre, lang)
  if (offre === 'pack') return plan.name
  return `${plan.name}, ${(offre === 'pro-mensuel' ? t.monthly : t.yearly).toLowerCase()}`
}

export function Avantages({ offre, lang, avantages }: { offre: OffreId; lang: Lang; avantages: string[] }) {
  const t = APP[lang].paiement
  const [ouvert, setOuvert] = useState(false)
  const plan = planDe(offre, lang)
  const liste = ouvert ? avantages : avantages.slice(0, VISIBLES)
  const caches = avantages.length - VISIBLES
  return (
    <div className="pay-benefits">
      <p className="pay-benefits__lead">{plan.lead ?? t.includes}</p>
      <ul className="pay-benefits__list">
        {liste.map(avantage => (
          <li key={avantage}>
            <Check aria-hidden />
            <span>{avantage}</span>
          </li>
        ))}
      </ul>
      {caches > 0 && (
        <button type="button" className="pay-benefits__more" aria-expanded={ouvert} onClick={() => setOuvert(valeur => !valeur)}>
          {ouvert ? t.seeLess : t.seeAll(avantages.length)}
          <ChevronDown aria-hidden data-open={ouvert || undefined} />
        </button>
      )}
    </div>
  )
}

type RecapProps = {
  offre: OffreId
  lang: Lang
  prix: PrixOffres
  resume: ResumeCaisse | null
  avantages: string[]
  action?: ReactNode
}

function Attente({ className }: { className: string }) {
  return <span className={`ui-skeleton ${className}`} aria-hidden />
}

export function RecapOffre({ offre, lang, prix, resume, avantages, action }: RecapProps) {
  const t = APP[lang].paiement
  const lecture = resume ? lire(resume, lang) : null
  const prixOffre = prix[offre]
  const economie = offre === 'pro-annuel' ? economieAnnuelle(prix) : null
  const prixAffiche = lecture ? lecture.parPeriode : prixOffre ? libellePrix(prixOffre, lang) : null
  const sousTotal = lecture ? lecture.montant : prixOffre ? formatMontant(prixOffre.centimes, prixOffre.devise, lang) : null
  return (
    <section className="pay-recap" aria-labelledby="pay-recap-titre">
      <h2 id="pay-recap-titre" className="pay-recap__title">{t.recap}</h2>
      <div className="pay-recap__features">
        <Avantages offre={offre} lang={lang} avantages={avantages} />
      </div>
      <dl className="pay-lines">
        <div className="pay-line">
          <dt>{nomOffre(offre, lang)}</dt>
          <dd>
            {prixAffiche ?? <Attente className="pay-line__placeholder" />}
            {economie && <span className="pay-line__saving">{t.saving(formatMontant(economie.centimes, economie.devise, lang))}</span>}
          </dd>
        </div>
        <div className="pay-line">
          <dt>{t.subtotal}</dt>
          <dd>{sousTotal ?? <Attente className="pay-line__placeholder" />}</dd>
        </div>
        <div className="pay-line">
          <dt>{t.vat}</dt>
          <dd className="pay-line__muted">{t.vatExempt}</dd>
        </div>
        <div className="pay-line pay-line--total">
          <dt>{t.dueToday}</dt>
          <dd>{lecture ? lecture.aujourdhui : <Attente className="pay-line__placeholder" />}</dd>
        </div>
      </dl>
      <div className="pay-schedule" aria-live="polite">
        {lecture ? (
          <>
            {lecture.essai && <span className="pay-schedule__trial">{t.trial(lecture.essai.jours)}</span>}
            <p className="pay-schedule__text">
              {(lecture.essai ? t.firstCharge : t.nextCharge)(lecture.montant, lecture.date)}
              {t.thenEvery(lecture.chaque)}
            </p>
          </>
        ) : (
          <Attente className="pay-schedule__placeholder" />
        )}
      </div>
      {action}
    </section>
  )
}

export function LienNouvelOnglet({ href, lang, children }: { href: string; lang: Lang; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <span className="sr-only">{lang === 'fr' ? ' (nouvel onglet)' : ' (new tab)'}</span>
    </a>
  )
}

export function MentionsPaiement({ lang, resume }: { lang: Lang; resume: ResumeCaisse | null }) {
  const t = APP[lang].paiement
  const lecture = resume ? lire(resume, lang) : null
  return (
    <div className="pay-legal">
      {lecture && (
        <>
          <p id="pay-detail" className="pay-legal__price">
            {t.expressInfo(lecture.aujourdhui, `${lecture.parPeriode}${t.startingOn(lecture.date)}`)}
          </p>
          <p>
            {t.legalRenewal(lecture.chaque)}
            {lecture.essai && ` ${t.legalTrial}`}
          </p>
        </>
      )}
      <p>{t.legalWithdrawal}<LienNouvelOnglet href="/retractation" lang={lang}>{t.legalWithdrawalLink}</LienNouvelOnglet>.</p>
      <p>
        {t.legalAcceptStart}
        <LienNouvelOnglet href="/conditions-utilisation" lang={lang}>{t.legalTerms}</LienNouvelOnglet>
        {t.legalAcceptMiddle}
        <LienNouvelOnglet href="/confidentialite" lang={lang}>{t.legalPrivacy}</LienNouvelOnglet>
        {t.legalAcceptEnd}
      </p>
      <p className="pay-legal__secure">
        <Lock aria-hidden />
        <span>{t.secured}</span>
      </p>
    </div>
  )
}

export function QuestionsPaiement({ lang, resume }: { lang: Lang; resume: ResumeCaisse | null }) {
  const t = APP[lang].paiement
  const lecture = resume ? lire(resume, lang) : null
  if (!lecture) return null
  return (
    <section className="pay-questions" aria-label={t.questionsTitle}>
      <Accordion items={t.questions(Boolean(lecture.essai))} />
    </section>
  )
}

export function ResumeMobile({ offre, lang, resume, avantages }: { offre: OffreId; lang: Lang; resume: ResumeCaisse | null; avantages: string[] }) {
  const t = APP[lang].paiement
  const lecture = resume ? lire(resume, lang) : null
  return (
    <details className="pay-summary">
      <summary className="pay-summary__head">
        <span className="pay-summary__main">
          <span className="pay-summary__name">{nomOffre(offre, lang)}</span>
          {lecture ? (
            <span className="pay-summary__amounts">
              <span className="pay-summary__today">{t.todayShort(lecture.aujourdhui)}</span>
              <span className="pay-summary__then">{t.thenShort(lecture.montant, lecture.date)}</span>
            </span>
          ) : (
            <Attente className="pay-summary__placeholder" />
          )}
        </span>
        <span className="pay-summary__toggle">
          <span className="sr-only">{t.summary}</span>
          <ChevronDown aria-hidden />
        </span>
      </summary>
      <div className="pay-summary__body">
        <Avantages offre={offre} lang={lang} avantages={avantages} />
      </div>
    </details>
  )
}
