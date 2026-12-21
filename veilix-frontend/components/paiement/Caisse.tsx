'use client'
import { useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/Button'
import { Input, Notice } from '@/components/ui'
import type { PackAvailability } from '@/lib/api'
import { EMAIL_PATTERN } from '@/lib/beta'
import { usePageRestored } from '@/hooks/usePageRestored'
import type { OffreId } from '@/lib/offres'
import type { Lang } from '@/lib/translations'
import { APP } from '@/lib/translations-app'
import { ChoixOffre } from './ChoixOffre'
import { lire, type PrixOffres } from './montants'
import { LienNouvelOnglet, MentionsPaiement, RecapOffre, ResumeMobile } from './RecapOffre'
import { useCaisseStripe, type ErreurPaiement } from './useCaisseStripe'

type CaisseProps = {
  offre: OffreId
  lang: Lang
  session: { clientSecret: string; publishableKey: string } | null
  prix: PrixOffres
  places: PackAvailability | null
  avantages: string[]
  email: string
  onEmail: (email: string) => void
  onChangerOffre: (offre: OffreId) => void
  onRecharger: () => void
}

export function Caisse({ offre, lang, session, prix, places, avantages, email, onEmail, onChangerOffre, onRecharger }: CaisseProps) {
  const t = APP[lang].paiement
  const hoteExpress = useRef<HTMLDivElement>(null)
  const hoteCarte = useRef<HTMLDivElement>(null)
  const champEmail = useRef<HTMLInputElement>(null)
  const verrou = useRef(false)
  const [erreurEmail, setErreurEmail] = useState<string | null>(null)
  const [erreurPaiement, setErreurPaiement] = useState<{ cle: string; valeur: ErreurPaiement } | null>(null)
  const [envoi, setEnvoi] = useState(false)
  usePageRestored(() => {
    verrou.current = false
    setEnvoi(false)
  })
  const caisse = useCaisseStripe({
    clientSecret: session?.clientSecret ?? null,
    publishableKey: session?.publishableKey ?? null,
    lang,
    hoteExpress,
    hoteCarte,
  })
  const cle = session?.clientSecret ?? ''
  const lecture = caisse.resume ? lire(caisse.resume, lang) : null
  const expiree = caisse.resume?.expiree ?? false
  const chargement = session === null || caisse.phase === 'chargement'
  const pret = caisse.phase === 'pret' && lecture !== null && !expiree
  const express = caisse.express && caisse.phase === 'pret' && lecture !== null && !expiree
  const erreur = erreurPaiement && erreurPaiement.cle === cle ? erreurPaiement.valeur : null

  function verifierEmail(valeur: string) {
    return EMAIL_PATTERN.test(valeur.trim()) ? null : t.emailInvalid
  }

  async function payer(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault()
    if (verrou.current || !pret) return
    const invalide = verifierEmail(email)
    setErreurEmail(invalide)
    if (invalide) {
      champEmail.current?.focus()
      return
    }
    verrou.current = true
    setEnvoi(true)
    setErreurPaiement(null)
    const resultat = await caisse.confirmer(email.trim())
    if (resultat) {
      setErreurPaiement({ cle, valeur: resultat })
      verrou.current = false
      setEnvoi(false)
    }
  }

  const bouton = (
    <Button
      type="submit"
      variant="primary"
      size="lg"
      block
      action="pay"
      className="pay-submit"
      disabled={!pret}
      loading={envoi}
      pendingLabel={t.paying}
    >
      {lecture ? t.subscribe(lecture.aujourdhui, lecture.parPeriode) : t.subscribeLabel}
    </Button>
  )

  return (
    <form className="pay-grid" onSubmit={payer} noValidate aria-busy={chargement || undefined}>
      <ResumeMobile offre={offre} lang={lang} resume={caisse.resume} avantages={avantages} />
      <div className="pay-col">
        <h1 className="pay-heading">{t.heading}</h1>
        <ChoixOffre offre={offre} lang={lang} prix={prix} places={places} onChange={onChangerOffre} />
        {expiree && (
          <Notice tone="warn" role="alert" title={t.expired} actions={<Button variant="secondary" size="sm" action="refresh" onClick={onRecharger}>{t.reload}</Button>}>
            <p>{t.expiredHelp}</p>
          </Notice>
        )}
        {caisse.phase === 'echec' ? (
          <Notice tone="err" role="alert" title={t.loadFailed} actions={<Button variant="secondary" size="sm" action="refresh" onClick={caisse.reessayer}>{t.retry}</Button>}>
            <p>{t.loadFailedHelp}</p>
          </Notice>
        ) : (
          <div className="pay-fields" data-loading={chargement || undefined}>
            <section className="pay-express" data-visible={express || undefined} aria-labelledby="pay-express-titre" aria-hidden={express ? undefined : true}>
              <h2 id="pay-express-titre" className="pay-section-title">{t.express}</h2>
              {lecture && (
                <p className="pay-express__info">
                  {t.expressInfo(lecture.aujourdhui, `${lecture.parPeriode}${t.startingOn(lecture.date)}`)}
                </p>
              )}
              <p className="pay-express__terms">
                {t.expressTerms}
                <LienNouvelOnglet href="/conditions-utilisation" lang={lang}>{t.legalTerms}</LienNouvelOnglet>
                {t.legalAcceptEnd}
              </p>
              <div ref={hoteExpress} className="pay-express__host" />
              {caisse.issueExpress?.type === 'annule' && <p className="pay-express__note" role="status">{t.expressCancelled}</p>}
              {caisse.issueExpress?.type === 'erreur' && (
                <p className="pay-error" role="alert">
                  {caisse.issueExpress.erreur.message}
                  {caisse.issueExpress.erreur.refus && ` ${t.declinedHelp}`}
                </p>
              )}
            </section>
            {express && (
              <p className="pay-divider">
                <span>{t.or}</span>
              </p>
            )}
            <div className="pay-card">
              {!express && <h2 className="pay-section-title">{t.card}</h2>}
              <Input
                ref={champEmail}
                type="email"
                label={t.email}
                help={t.emailHelp}
                error={erreurEmail ?? undefined}
                autoComplete="email"
                inputMode="email"
                spellCheck={false}
                className="pay-input"
                value={email}
                onChange={evenement => {
                  onEmail(evenement.target.value)
                  if (erreurEmail) setErreurEmail(verifierEmail(evenement.target.value))
                }}
                onBlur={() => {
                  if (email.trim()) setErreurEmail(verifierEmail(email))
                }}
              />
              <div className="pay-card__frame">
                <div ref={hoteCarte} className="pay-card__host" />
                {chargement && (
                  <div className="pay-card__skeleton" role="status">
                    <span className="sr-only">{t.loading}</span>
                    <span className="ui-skeleton pay-card__bar" aria-hidden />
                    <span className="ui-skeleton pay-card__bar" aria-hidden />
                    <span className="pay-card__row" aria-hidden>
                      <span className="ui-skeleton pay-card__bar" />
                      <span className="ui-skeleton pay-card__bar" />
                    </span>
                    <span className="ui-skeleton pay-card__bar" aria-hidden />
                  </div>
                )}
              </div>
              {erreur && (
                <p className="pay-error" role="alert">
                  {erreur.message}
                  {erreur.refus && ` ${t.declinedHelp}`}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
      <aside className="pay-aside" aria-labelledby="pay-recap-titre">
        <div className="pay-aside__sticky">
          <RecapOffre offre={offre} lang={lang} prix={prix} resume={caisse.resume} avantages={avantages} action={bouton} />
          <MentionsPaiement lang={lang} resume={caisse.resume} />
        </div>
      </aside>
    </form>
  )
}
