'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { loadStripe } from '@stripe/stripe-js/pure'
import { Check, Minus } from 'lucide-react'
import { Button, ButtonLink } from '@/components/Button'
import { LIEN_CHROME, LIEN_FIREFOX } from '@/components/extension/navigateur'
import { Notice } from '@/components/ui'
import { ApiError, billing, getOffres, type ChangementOffre as Changement } from '@/lib/api'
import { getIdentity } from '@/lib/crypto'
import { avantages, planDe } from '@/lib/offres'
import { goToPayment } from '@/lib/payment'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'
import { usePageRestored } from '@/hooks/usePageRestored'
import { CadrePaiement } from './CadrePaiement'
import { formatDate, formatMontant } from './format'
import { chargeeAilleurs } from './navigation'
import { LienNouvelOnglet } from './RecapOffre'
import '@/components/app/app.css'
import './paiement.css'

const INTERVALLE = 2000
const ESSAIS = 20
const ABONNEMENT = '/settings?onglet=abonnement'

type Alerte = 'refuse' | 'verification' | 'recalcule' | 'echec' | 'portail'
type Fin = 'pack' | 'pro' | 'garde' | 'attente' | 'epuise'
type Vue = { type: 'chargement' } | { type: 'ferme' } | { type: 'panne' } | { type: 'pret'; changement: Changement; domaines: boolean }

function jour(iso: string | null, lang: Lang) {
  return iso ? formatDate(Date.parse(`${iso}T12:00:00Z`) / 1000, lang) : ''
}

function attendre(delai: number) {
  return new Promise(resoudre => setTimeout(resoudre, delai))
}

async function attendreLeResultat(continuer: () => boolean): Promise<Changement | null> {
  for (let essai = 0; essai < ESSAIS && continuer(); essai += 1) {
    const lu = await billing.changement().catch(() => null)
    if (lu && (lu.current === 'pack' || lu.current === null)) return lu
    await attendre(INTERVALLE)
  }
  return null
}

export function ChangementOffre() {
  const router = useRouter()
  const [lang, setLang] = useLang()
  const t = APP[lang].changement
  const [vue, setVue] = useState<Vue>({ type: 'chargement' })
  const [tentative, setTentative] = useState(0)
  const [envoi, setEnvoi] = useState(false)
  const [ouverture, setOuverture] = useState(false)
  const [alerte, setAlerte] = useState<Alerte | null>(null)
  const [fin, setFin] = useState<Fin | null>(null)
  const verrou = useRef(false)
  const present = useRef(true)
  const titre = useRef<HTMLHeadingElement>(null)
  usePageRestored(() => setOuverture(false))

  useEffect(() => {
    present.current = true
    let actuel = true
    const lire = async () => {
      if (chargeeAilleurs()) {
        window.location.replace(window.location.href)
        return
      }
      if (!(await getIdentity())) {
        if (actuel) router.replace('/access')
        return
      }
      try {
        const [changement, domaines] = await Promise.all([billing.changement(), getOffres().then(offres => offres.custom_domains, () => true)])
        if (!actuel) return
        if (changement.target === null) window.location.replace('/pricing')
        else setVue({ type: 'pret', changement, domaines })
      } catch (error) {
        if (actuel) setVue({ type: error instanceof ApiError && error.status === 503 ? 'ferme' : 'panne' })
      }
    }
    lire()
    return () => {
      actuel = false
      present.current = false
    }
  }, [router, tentative])

  useEffect(() => {
    if (fin) titre.current?.focus()
  }, [fin])

  async function relire() {
    const changement = await billing.changement()
    setVue(precedente => (precedente.type === 'pret' ? { ...precedente, changement } : precedente))
  }

  async function verifier(secret: string, cle: string): Promise<boolean> {
    const stripe = await loadStripe(cle, { locale: lang })
    if (!stripe) return false
    const resultat = await stripe.handleNextAction({ clientSecret: secret })
    return !resultat.error
  }

  async function activer() {
    const lu = await attendreLeResultat(() => present.current)
    if (lu?.current === null) return setFin('epuise')
    if (lu) setVue(precedente => (precedente.type === 'pret' ? { ...precedente, changement: lu } : precedente))
    setFin(lu ? 'pack' : 'attente')
  }

  async function envoyer(changement: Changement, cible: 'pack' | 'pro-annuel') {
    const resultat = await billing.changer(cible, cible === 'pack' && !changement.scheduled ? changement.due : 0)
    if (resultat.status === 'refused') return setAlerte('refuse')
    if (resultat.status === 'sold_out') return setFin('epuise')
    if (resultat.status === 'action' && !(await verifier(resultat.client_secret ?? '', resultat.publishable_key ?? ''))) return setAlerte('verification')
    if (resultat.status !== 'done') return activer()
    await relire().catch(() => undefined)
    setFin(cible === 'pro-annuel' ? 'pro' : changement.scheduled ? 'garde' : 'pack')
  }

  async function confirmer(changement: Changement, cible: 'pack' | 'pro-annuel') {
    if (verrou.current) return
    verrou.current = true
    setEnvoi(true)
    setAlerte(null)
    try {
      await envoyer(changement, cible)
    } catch (error) {
      const recalcule = error instanceof ApiError && error.message === 'AMOUNT_CHANGED'
      if (error instanceof ApiError && error.status === 409) await relire().catch(() => undefined)
      setAlerte(recalcule ? 'recalcule' : 'echec')
    } finally {
      verrou.current = false
      setEnvoi(false)
    }
  }

  async function changerDeCarte() {
    setOuverture(true)
    try {
      goToPayment((await billing.portal()).url)
    } catch {
      setOuverture(false)
      setAlerte('portail')
    }
  }

  const carte = <Button variant="secondary" size="sm" action="external" loading={ouverture} pendingLabel={t.opening} onClick={changerDeCarte}>{t.changeCard}</Button>
  const retour = <ButtonLink href={ABONNEMENT} external variant="secondary" size="sm">{t.backToPlan}</ButtonLink>
  const changement = vue.type === 'pret' ? vue.changement : null
  const versPack = changement?.target === 'pack'
  const prevu = Boolean(changement?.scheduled)
  const entete = fin || !changement ? t.title : versPack ? t.toPack : prevu ? (changement.resumes ? t.keepPack : t.plannedTitle) : t.toPro
  const echeance = jour(changement?.effective_on ?? null, lang)

  function contenu() {
    if (vue.type === 'chargement') {
      return (
        <div className="pay-return__wait" role="status">
          <span className="ui-spinner" aria-hidden />
          <p className="pay-return__title">{t.loading}</p>
        </div>
      )
    }
    if (vue.type === 'ferme') return <Notice tone="info" role="status" title={APP[lang].paiement.closed} actions={retour}><p>{APP[lang].paiement.closedHelp}</p></Notice>
    if (vue.type === 'panne') {
      return (
        <Notice tone="err" role="alert" title={t.unavailable} actions={<Button variant="secondary" size="sm" action="refresh" onClick={() => { setVue({ type: 'chargement' }); setTentative(valeur => valeur + 1) }}>{t.retry}</Button>}>
          <p>{t.unavailableHelp}</p>
        </Notice>
      )
    }
    if (fin) {
      const espace = <ButtonLink href="/dashboard" external variant="primary" size="sm">{t.dashboard}</ButtonLink>
      if (fin === 'epuise') return <Notice tone="warn" role="alert" title={t.lastTaken} actions={<ButtonLink href="/pricing" external variant="primary" size="sm">{t.offers}</ButtonLink>}><p>{t.lastTakenHelp}</p></Notice>
      if (fin === 'attente') return <Notice tone="info" role="status" title={t.pending} actions={espace}><p>{t.pendingHelp}</p></Notice>
      if (fin === 'pro') return <Notice tone="ok" role="status" title={t.doneToPro(echeance)} actions={espace}><p>{t.doneToProHelp}</p></Notice>
      if (fin === 'garde') return <Notice tone="ok" role="status" title={t.kept} actions={espace}><p>{t.keptHelp}</p></Notice>
      return <Notice tone="ok" role="status" title={t.doneToPack} actions={espace}><p>{vue.changement.seat ? t.doneToPackSeat(vue.changement.seat) : t.doneToPackHelp}</p></Notice>
    }
    if (vue.changement.blocked === 'settle') return <Notice tone="warn" role="status" title={t.settle} actions={carte}><p>{t.settleHelp}</p></Notice>
    if (vue.changement.blocked === 'sold_out') return <Notice tone="info" role="status" title={t.soldOut} actions={retour}><p>{t.soldOutHelp}</p></Notice>
    return prevu ? retourPrevu(vue.changement) : detail(vue.changement, vue.domaines)
  }

  function alertes() {
    if (alerte === 'refuse') return <Notice tone="err" role="alert" title={t.refused} actions={carte}><p>{t.refusedHelp}</p></Notice>
    if (alerte === 'verification') return <Notice tone="warn" role="alert" title={t.notVerified}><p>{t.notVerifiedHelp}</p></Notice>
    if (alerte === 'recalcule') return <Notice tone="info" role="status" title={t.recalculated}><p>{t.recalculatedHelp}</p></Notice>
    if (alerte === 'portail') return <Notice tone="err" role="alert" title={APP[lang].settings.portalFailed} />
    if (alerte === 'echec') return <Notice tone="err" role="alert" title={t.failed}><p>{t.failedHelp}</p></Notice>
    return null
  }

  function retourPrevu(prevision: Changement) {
    return (
      <section className="pay-recap">
        <p className="pay-change__lead">{prevision.resumes ? `${t.canceled(echeance)} ${t.keepRenews(echeance)}` : t.plannedText(echeance, formatMontant(prevision.price, prevision.currency, lang))}</p>
        {alertes()}
        <div className="pay-change__actions">
          <Button variant="primary" size="lg" block loading={envoi} pendingLabel={t.saving} onClick={() => confirmer(prevision, 'pack')}>{t.keepPack}</Button>
          <ButtonLink href={ABONNEMENT} external variant="ghost" size="md" block>{t.backToPlan}</ButtonLink>
        </div>
      </section>
    )
  }

  function detail(devis: Changement, domaines: boolean) {
    const montant = (centimes: number) => formatMontant(centimes, devis.currency, lang)
    const prochaine = jour(devis.next_charge_on, lang)
    const premier = versPack && devis.due === 0
    const points = versPack ? avantages('pack', lang, domaines) : t.losses(domaines, Boolean(LIEN_CHROME || LIEN_FIREFOX))
    const remarques = versPack
      ? [devis.ends_trial && t.endsTrial, devis.resumes && t.resumes, devis.seat && t.sameSeat(devis.seat)]
      : [devis.seat && t.keepsSeat(devis.seat), devis.resumes && t.resumes]
    const libelle = versPack ? (premier ? t.confirmLater(montant(devis.price), prochaine) : t.confirmPay(montant(devis.due))) : t.confirmPro(echeance)
    return (
      <section className="pay-recap" aria-label={t.recap}>
        {!versPack && <p className="pay-change__lead">{t.untilThen(echeance)}</p>}
        <div className="pay-benefits">
          <p className="pay-benefits__lead">{versPack ? planDe('pack', lang).lead : t.fromThen(echeance)}</p>
          <ul className="pay-benefits__list" data-perte={!versPack || undefined}>
            {points.map(point => <li key={point}>{versPack ? <Check aria-hidden /> : <Minus aria-hidden />}<span>{point}</span></li>)}
          </ul>
        </div>
        {remarques.some(Boolean) && <div className="pay-schedule pay-change__notes">{remarques.map(remarque => remarque && <p key={remarque} className="pay-schedule__text">{remarque}</p>)}</div>}
        <dl className="pay-lines">
          <div className="pay-line">
            <dt>{versPack ? t.packYear : t.proFrom(echeance)}</dt>
            <dd>{versPack ? montant(devis.price) : t.perYear(montant(devis.price))}</dd>
          </div>
          {devis.credit > 0 && (
            <div className="pay-line">
              <dt>{t.credit}</dt>
              <dd>−{montant(devis.credit)}</dd>
            </div>
          )}
          <div className="pay-line">
            <dt>{APP[lang].paiement.vat}</dt>
            <dd className="pay-line__muted">{APP[lang].paiement.vatExempt}</dd>
          </div>
          <div className="pay-line pay-line--total">
            <dt>{APP[lang].paiement.dueToday}</dt>
            <dd>{montant(devis.due)}</dd>
          </div>
        </dl>
        <p id="changement-suite" className="pay-schedule__text">
          {(versPack && !premier ? APP[lang].paiement.nextCharge : APP[lang].paiement.firstCharge)(montant(devis.price), prochaine)}
          {APP[lang].paiement.thenEvery(APP[lang].paiement.every.year)} {t.savedCard}
        </p>
        {alertes()}
        <div className="pay-change__actions">
          <Button variant="primary" size="lg" block action={versPack ? 'pay' : undefined} className="pay-submit" loading={envoi} pendingLabel={versPack ? APP[lang].paiement.paying : t.saving} aria-describedby="changement-suite" onClick={() => confirmer(devis, versPack ? 'pack' : 'pro-annuel')}>{libelle}</Button>
          <ButtonLink href={ABONNEMENT} external variant="ghost" size="md" block>{versPack ? t.stayPro : t.stayPack}</ButtonLink>
        </div>
        <div className="pay-legal pay-change__legal">
          <p>{versPack ? t.withdrawal : t.reversible}{versPack && <><LienNouvelOnglet href="/retractation" lang={lang}>{APP[lang].paiement.legalWithdrawalLink}</LienNouvelOnglet>.</>}</p>
          <p>{t.acceptStart}<LienNouvelOnglet href="/conditions-utilisation" lang={lang}>{APP[lang].paiement.legalTerms}</LienNouvelOnglet>.</p>
        </div>
      </section>
    )
  }

  return (
    <CadrePaiement lang={lang} setLang={setLang}>
      <div className="pay-state">
        <h1 ref={titre} tabIndex={-1} className="pay-heading">{entete}</h1>
        {contenu()}
      </div>
    </CadrePaiement>
  )
}
