'use client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ContentShell } from '@/components/content/ContentShell'
import { Button, ButtonLink, Input, Notice } from '@/components/ui'
import { useLang } from '@/hooks/useLang'
import { ApiError, resiliation, type ContratAResilier } from '@/lib/api'
import { RESILIATION } from '@/lib/resiliation'
import '@/components/retractation/retractation.css'

type Textes = (typeof RESILIATION)[keyof typeof RESILIATION]
type Refus = 'expired' | 'invalid' | 'unavailable'
type Erreur = keyof Textes['errors']

let jetonLu = ''

function suivreAdresse(prevenir: () => void) {
  window.addEventListener('hashchange', prevenir)
  return () => window.removeEventListener('hashchange', prevenir)
}

function lireJeton(): string {
  const recu = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t')
  if (recu) {
    jetonLu = recu
    window.history.replaceState(null, '', window.location.pathname)
  }
  return jetonLu
}

function sansJeton(): string {
  return ''
}

function jour(iso: string, t: Textes) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function refusDe(cause: unknown): Refus {
  if (!(cause instanceof ApiError)) return 'unavailable'
  if (cause.message === 'LINK_EXPIRED') return 'expired'
  return cause.status === 400 || cause.status === 422 ? 'invalid' : 'unavailable'
}

function erreurDe(cause: unknown, defaut: Erreur): Erreur {
  if (cause instanceof ApiError && cause.status === 429) return 'limited'
  if (cause instanceof ApiError && cause.status === 422) return 'invalid'
  return defaut
}

export default function Resiliation() {
  const [lang, setLang] = useLang()
  const t = RESILIATION[lang]
  const jeton = useSyncExternalStore(suivreAdresse, lireJeton, sansJeton)
  const [contrat, setContrat] = useState<ContratAResilier | null>(null)
  const [fait, setFait] = useState(false)
  const [refus, setRefus] = useState<Refus | null>(null)
  const [envoyee, setEnvoyee] = useState<string | null>(null)
  const [erreur, setErreur] = useState<Erreur | null>(null)
  const [envoi, setEnvoi] = useState(false)
  const [essai, setEssai] = useState(0)
  const nom = useRef<HTMLInputElement>(null)
  const email = useRef<HTMLInputElement>(null)
  const reference = useRef<HTMLInputElement>(null)
  const resultat = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!jeton) return
    let actif = true
    resiliation.apercu(jeton).then(
      trouve => { if (actif) { setRefus(null); setContrat(trouve) } },
      cause => { if (actif) { setContrat(null); setRefus(refusDe(cause)) } },
    )
    return () => { actif = false }
  }, [jeton, essai])

  useEffect(() => {
    if (fait || envoyee) resultat.current?.focus()
  }, [fait, envoyee])

  async function executer(action: () => Promise<void>, defaut: Erreur) {
    if (envoi) return
    setEnvoi(true)
    setErreur(null)
    try {
      await action()
    } catch (cause) {
      const motif = refusDe(cause)
      if (defaut === 'confirm' && motif !== 'unavailable') {
        setContrat(null)
        setRefus(motif)
      } else {
        setErreur(erreurDe(cause, defaut))
      }
    } finally {
      setEnvoi(false)
    }
  }

  function demander(event: React.FormEvent) {
    event.preventDefault()
    const adresse = email.current?.value.trim() ?? ''
    void executer(async () => {
      await resiliation.demander({ name: nom.current?.value.trim() ?? '', payment_email: adresse, reference: reference.current?.value.trim() ?? '' })
      setEnvoyee(adresse)
    }, 'send')
  }

  function confirmer() {
    void executer(async () => {
      setContrat(await resiliation.confirmer(jeton))
      setFait(true)
    }, 'confirm')
  }

  const chargement = jeton !== '' && !contrat && !refus
  const formulaire = !contrat && !chargement && !envoyee && refus !== 'unavailable'
  const fin = contrat?.ends_on ? jour(contrat.ends_on, t) : ''

  return (
    <ContentShell breadcrumb={t.breadcrumb} lang={lang} setLang={setLang} article={false}>
      <div className="doc-head doc-head--tight">
        <h1 className="ui-h1">{t.title}</h1>
        <p className="doc-body">{t.intro}</p>
      </div>

      {chargement && <div className="ui-skeleton retract__loading" role="status"><span className="sr-only">{t.loading}</span></div>}

      <div className="retract" ref={resultat} tabIndex={-1}>
        {envoyee && <Notice tone="ok" role="status" title={t.sentTitle}>{t.sent(envoyee)}</Notice>}
        {refus === 'expired' && !envoyee && <Notice tone="warn" title={t.expiredTitle}>{t.expired}</Notice>}
        {refus === 'invalid' && !envoyee && <Notice tone="warn" title={t.invalidTitle}>{t.invalid}</Notice>}
        {refus === 'unavailable' && <Notice tone="warn" title={t.unavailableTitle}>{t.unavailable}</Notice>}
        {refus === 'unavailable' && <Button variant="secondary" onClick={() => { setRefus(null); setEssai(essai + 1) }}>{t.retry}</Button>}
        {contrat?.payment_pending && <Notice tone="warn" title={t.pendingTitle}>{t.pending}</Notice>}
        {contrat?.state === 'ended' && <Notice tone="info" role="status" title={t.endedTitle}>{t.ended}</Notice>}
        {contrat?.state === 'ending' && <Notice tone={fait ? 'ok' : 'info'} role="status" title={fait ? t.doneTitle : t.alreadyTitle}>{fait ? t.done(fin) : t.already(fin)}</Notice>}
        {erreur && <Notice tone="err" role="alert">{t.errors[erreur]}</Notice>}

        {contrat && contrat.state !== 'ended' && (
          <section className="doc-card">
            <h2 className="doc-card__title">{t.contractTitle}</h2>
            <dl className="retract__facts">
              <div><dt>{t.offer}</dt><dd>{contrat.offer ? t.offers[contrat.offer] : t.unknownOffer}</dd></div>
              <div><dt>{t.contractReference}</dt><dd>{contrat.reference}</dd></div>
              {fin && <div><dt>{t.endsOn}</dt><dd>{fin}</dd></div>}
            </dl>
            <p className="doc-body">{t.consequences}{contrat.offer === 'pack' && t.consequencesPack}</p>
            {contrat.state === 'active' && <Button variant="danger-solid" size="lg" block loading={envoi} pendingLabel={t.confirming} onClick={confirmer}>{t.confirm}</Button>}
          </section>
        )}

        {formulaire && (
          <>
            <section className="doc-card">
              <h2 className="doc-card__title">{t.withKeyTitle}</h2>
              <p className="doc-body">{t.withKey}</p>
              <ButtonLink href="/settings?onglet=abonnement" variant="secondary">{t.settings}</ButtonLink>
            </section>
            <section className="doc-card">
              <h2 className="doc-card__title">{t.withoutKeyTitle}</h2>
              <p className="doc-body">{t.withoutKey}</p>
              <form className="contact-form" method="post" onSubmit={demander}>
                <Input ref={nom} label={t.name} type="text" autoComplete="name" maxLength={100} required />
                <Input ref={email} label={t.paymentEmail} help={t.paymentEmailHelp} type="email" autoComplete="email" required />
                <Input ref={reference} label={t.reference} help={t.referenceHelp} type="text" autoComplete="off" maxLength={80} />
                <Button type="submit" size="lg" block loading={envoi} pendingLabel={t.sending}>{t.send}</Button>
              </form>
              <p className="retract__privacy">{t.privacy}</p>
            </section>
          </>
        )}
      </div>
    </ContentShell>
  )
}
