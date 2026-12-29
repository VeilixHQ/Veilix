'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ContentShell } from '@/components/content/ContentShell'
import { Button, ButtonLink, Input, Notice, Select } from '@/components/ui'
import { useLang } from '@/hooks/useLang'
import { AccuseRecu, Faits, erreurDe, issueDe, jour, montant, type Accuse, type ErreurRetractation } from '@/components/retractation/AccuseRecu'
import { ApiError, billing, checkAuth, type EtatRetractation } from '@/lib/api'
import { RETRACTATION, type OffreId } from '@/lib/retractation'

type Vue = 'chargement' | 'contrat' | 'expire' | 'termine' | 'recue' | 'aucun' | 'indisponible' | 'sans-cle'
type Refus = NonNullable<EtatRetractation['reason']>

const VUES: Record<Refus, Vue> = { none: 'aucun', ended: 'termine', expired: 'expire', received: 'recue' }
const SANS_FORMULAIRE: Vue[] = ['expire', 'termine', 'recue']
const OFFRES: OffreId[] = ['pro-mensuel', 'pro-annuel', 'pack']

export default function Retractation() {
  const [lang, setLang] = useLang()
  const t = RETRACTATION[lang]
  const [vue, setVue] = useState<Vue>('chargement')
  const [etat, setEtat] = useState<EtatRetractation | null>(null)
  const [accuse, setAccuse] = useState<Accuse | null>(null)
  const [erreur, setErreur] = useState<ErreurRetractation | null>(null)
  const [envoi, setEnvoi] = useState(false)
  const nom = useRef<HTMLInputElement>(null)
  const email = useRef<HTMLInputElement>(null)
  const emailPaiement = useRef<HTMLInputElement>(null)
  const offre = useRef<HTMLSelectElement>(null)
  const souscrit = useRef<HTMLInputElement>(null)
  const recu = useRef<HTMLDivElement>(null)

  const charger = useCallback(async (): Promise<[Vue, EtatRetractation | null]> => {
    if (!(await checkAuth())) return ['sans-cle', null]
    try {
      const recuEtat = await billing.retractation()
      return [recuEtat.eligible ? 'contrat' : VUES[recuEtat.reason ?? 'none'], recuEtat]
    } catch (cause) {
      return [cause instanceof ApiError && cause.status === 503 ? 'aucun' : 'indisponible', null]
    }
  }, [])

  useEffect(() => {
    let actif = true
    charger().then(([suivante, suivant]) => {
      if (!actif) return
      setEtat(suivant)
      setVue(suivante)
    })
    return () => { actif = false }
  }, [charger])

  useEffect(() => {
    if (accuse) recu.current?.focus()
  }, [accuse])

  async function envoyer(event: React.FormEvent) {
    event.preventDefault()
    if (envoi) return
    const declaration = { name: nom.current?.value.trim() ?? '', email: email.current?.value.trim() ?? '' }
    setEnvoi(true)
    setErreur(null)
    try {
      if (vue === 'contrat') {
        const resultat = await billing.seRetracter(declaration)
        setAccuse({ resultat, nom: declaration.name, email: declaration.email, offre: etat?.offer ?? null, souscrit: etat?.subscribed_on ?? null })
      } else {
        const demande = { ...declaration, payment_email: emailPaiement.current?.value.trim() ?? '', offer: offre.current?.value as OffreId, subscribed_on: souscrit.current?.value ?? '' }
        const resultat = await billing.demanderRetractation(demande)
        setAccuse({ resultat, nom: declaration.name, email: declaration.email, offre: demande.offer, souscrit: demande.subscribed_on })
      }
    } catch (cause) {
      const nature = erreurDe(cause)
      if (nature !== 'expired') return setErreur(nature)
      const [suivante, suivant] = await charger()
      setEtat(suivant)
      setVue(suivante)
      setErreur(suivante === 'recue' ? null : nature)
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <ContentShell breadcrumb={t.breadcrumb} lang={lang} setLang={setLang} article={false}>
      <div className="doc-head doc-head--tight">
        <h1 className="ui-h1">{t.title}</h1>
        <p className="doc-body">{t.intro}</p>
      </div>

      {vue === 'chargement' && <div className="ui-skeleton retract__loading" role="status"><span className="sr-only">{t.loading}</span></div>}

      {accuse ? (
        <div className="retract" ref={recu} tabIndex={-1}>
          <Notice tone="ok" role="status" title={accuse.resultat.status === 'done' ? t.doneTitle : t.receivedTitle}>
            <p>{issueDe(accuse, t)}</p>
          </Notice>
          <AccuseRecu accuse={accuse} t={t} />
        </div>
      ) : vue !== 'chargement' && (
        <div className="retract">
          {vue === 'contrat' && etat && (
            <section className="doc-card">
              <h2 className="doc-card__title">{t.contractTitle}</h2>
              <Faits lignes={[
                [t.offer, etat.offer ? t.offers[etat.offer] : t.unknownOffer],
                ...(etat.subscribed_on ? [[t.subscribedOn, jour(etat.subscribed_on, t)] as [string, string]] : []),
                ...(etat.last_day ? [[t.lastDay, jour(etat.last_day, t)] as [string, string]] : []),
                [t.refund, etat.refundable > 0 ? montant(etat.refundable, etat.currency ?? 'eur', t) : t.noRefund],
              ]} />
            </section>
          )}
          {vue === 'expire' && <Notice tone="info" title={t.expiredTitle} actions={<ButtonLink href="/settings" variant="secondary" size="sm">{t.settings}</ButtonLink>}>{etat?.last_day ? t.expired(jour(etat.last_day, t)) : null}</Notice>}
          {vue === 'termine' && <Notice tone="info" title={t.endedTitle}>{t.ended}</Notice>}
          {vue === 'recue' && <Notice tone="info" role="status" title={t.alreadyTitle}>{t.already}</Notice>}
          {vue === 'aucun' && <Notice tone="info" title={t.noneTitle}>{t.none}</Notice>}
          {vue === 'indisponible' && <Notice tone="warn" title={t.unavailableTitle}>{t.unavailable}</Notice>}
          {vue === 'contrat' && <Notice tone="warn" title={t.consequencesTitle}>{t.consequences}</Notice>}
          {erreur && <Notice tone="err" role="alert">{t.errors[erreur]}</Notice>}
          {!SANS_FORMULAIRE.includes(vue) && (
            <section className="doc-card">
              <h2 className="doc-card__title">{t.statementTitle}</h2>
              <p className="doc-body">{t.statement}</p>
              <form className="contact-form" method="post" onSubmit={envoyer}>
                <Input ref={nom} label={t.name} type="text" autoComplete="name" maxLength={100} required />
                <Input ref={email} label={t.email} type="email" autoComplete="email" required />
                {vue !== 'contrat' && (
                  <>
                    <Input ref={emailPaiement} label={t.paymentEmail} help={t.paymentEmailHelp} type="email" autoComplete="email" required />
                    <Select ref={offre} label={t.offer} defaultValue="" required>
                      <option value="" disabled>{t.chooseOffer}</option>
                      {OFFRES.map(id => <option key={id} value={id}>{t.offers[id]}</option>)}
                    </Select>
                    <Input ref={souscrit} label={t.subscribedOn} type="date" min="2026-12-01" max={new Date().toLocaleDateString('sv-SE')} required />
                  </>
                )}
                <Button type="submit" variant="danger-solid" size="lg" block loading={envoi} pendingLabel={t.confirming}>{t.confirm}</Button>
              </form>
              <p className="retract__privacy">{t.privacy}</p>
            </section>
          )}
        </div>
      )}
    </ContentShell>
  )
}
