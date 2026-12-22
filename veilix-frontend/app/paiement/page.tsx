'use client'
import { Suspense, useEffect, useRef, useState } from 'react'
import { preload } from 'react-dom'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button, ButtonLink } from '@/components/Button'
import { Notice } from '@/components/ui'
import { Caisse } from '@/components/paiement/Caisse'
import { CadrePaiement } from '@/components/paiement/CadrePaiement'
import { prixDepuis, type PrixOffres } from '@/components/paiement/montants'
import type { SessionCaisse } from '@/components/paiement/useCaisseStripe'
import { CLE_EMAIL, CLE_OFFRE, ecrireStockage, lireStockage } from '@/components/paiement/stockage'
import { ApiError, billing, getOffres, type PackAvailability } from '@/lib/api'
import { getIdentity } from '@/lib/crypto'
import { avantages, lienInscription, lienPaiement, lireOffre, planEtIntervalle, type OffreId } from '@/lib/offres'
import { APP } from '@/lib/translations-app'
import { useLang } from '@/hooks/useLang'
import '@/components/app/app.css'
import '@/components/paiement/paiement.css'

const SCRIPT_STRIPE = 'https://js.stripe.com/endive/stripe.js'
const ABONNEMENTS_ACTIFS = ['trialing', 'active', 'past_due']

type Etat =
  | { type: 'pret'; session: SessionCaisse }
  | { type: 'abonne' }
  | { type: 'ferme' }
  | { type: 'refus'; message: string }
  | { type: 'erreur' }

type Catalogue = { prix: PrixOffres; places: PackAvailability | null; domaines: boolean }

function chargeeAilleurs() {
  const entree = performance.getEntriesByType('navigation')[0]
  return entree !== undefined && !/^\/(en\/)?paiement\/?$/.test(new URL(entree.name).pathname)
}

function actif(statut: string | null) {
  return statut !== null && ABONNEMENTS_ACTIFS.includes(statut)
}

function PaiementContenu() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [lang, setLang] = useLang()
  const t = APP[lang].paiement
  const offreUrl = lireOffre(searchParams.get('offre'))
  const [choisie, setChoisie] = useState<{ depuis: OffreId; valeur: OffreId } | null>(null)
  const offre = choisie && choisie.depuis === offreUrl ? choisie.valeur : offreUrl
  const [tentative, setTentative] = useState(0)
  const cle = `${offre}:${tentative}`
  const [etat, setEtat] = useState<{ cle: string; valeur: Etat } | null>(null)
  const [catalogue, setCatalogue] = useState<Catalogue>({ prix: {}, places: null, domaines: true })
  const [email, setEmail] = useState(() => lireStockage(CLE_EMAIL))
  const requete = useRef(0)

  useEffect(() => {
    let actuel = true
    getOffres()
      .then(offres => {
        if (actuel) setCatalogue({ prix: prixDepuis(offres.offers), places: offres.pack, domaines: offres.custom_domains })
      })
      .catch(() => undefined)
    return () => {
      actuel = false
    }
  }, [])

  useEffect(() => {
    ecrireStockage(CLE_OFFRE, offre)
  }, [offre])

  useEffect(() => {
    const numero = ++requete.current
    const courant = () => numero === requete.current
    const fixer = (valeur: Etat) => {
      if (courant()) setEtat({ cle, valeur })
    }
    const lancer = async () => {
      if (chargeeAilleurs()) {
        window.location.replace(window.location.href)
        return
      }
      const identite = await getIdentity()
      if (!courant()) return
      if (!identite) {
        router.replace(lienInscription(offre))
        return
      }
      preload(SCRIPT_STRIPE, { as: 'script' })
      try {
        const statut = await billing.status()
        if (!courant()) return
        if (actif(statut.subscription_status)) return fixer({ type: 'abonne' })
        if (!statut.open || !statut.publishable_key) return fixer({ type: 'ferme' })
        const { plan, interval } = planEtIntervalle(offre)
        const demande = billing.checkout(plan, interval, lang)
        const clientSecret = new Promise<string>(resoudre => {
          demande.then(caisse => resoudre(caisse.client_secret), () => undefined)
        })
        fixer({ type: 'pret', session: { cle: String(numero), clientSecret, publishableKey: statut.publishable_key } })
        await demande
      } catch (error) {
        if (!courant()) return
        if (error instanceof ApiError && error.status === 409) {
          const statut = await billing.status().catch(() => null)
          if (statut && actif(statut.subscription_status)) return fixer({ type: 'abonne' })
          return fixer({ type: 'refus', message: error.message })
        }
        if (error instanceof ApiError && error.status === 503) return fixer({ type: 'ferme' })
        fixer({ type: 'erreur' })
      }
    }
    lancer()
  }, [cle, offre, router, lang])

  function changerOffre(suivante: OffreId) {
    if (suivante === offre) return
    setChoisie({ depuis: offreUrl, valeur: suivante })
    router.replace(lienPaiement(suivante), { scroll: false })
  }

  function changerEmail(valeur: string) {
    setEmail(valeur)
    ecrireStockage(CLE_EMAIL, valeur)
  }

  const courant = etat && etat.cle === cle ? etat.valeur : null
  const session = courant?.type === 'pret' ? courant.session : null

  return (
    <CadrePaiement lang={lang} setLang={setLang}>
      {courant === null || courant.type === 'pret' ? (
        <Caisse
          offre={offre}
          lang={lang}
          session={session}
          prix={catalogue.prix}
          places={catalogue.places}
          avantages={avantages(offre, lang, catalogue.domaines)}
          email={email}
          onEmail={changerEmail}
          onChangerOffre={changerOffre}
          onRecharger={() => setTentative(valeur => valeur + 1)}
        />
      ) : (
        <div className="pay-state">
          <h1 className="pay-heading">{t.heading}</h1>
          {courant.type === 'abonne' && (
            <Notice tone="info" role="status" title={t.subscribed} actions={<ButtonLink href="/settings?onglet=abonnement" variant="primary" size="sm">{t.manage}</ButtonLink>}>
              <p>{t.subscribedHelp}</p>
            </Notice>
          )}
          {courant.type === 'ferme' && (
            <Notice tone="info" role="status" title={t.closed} actions={<ButtonLink href="/pricing" variant="secondary" size="sm">{t.offers}</ButtonLink>}>
              <p>{t.closedHelp}</p>
            </Notice>
          )}
          {courant.type === 'refus' && (
            <Notice tone="warn" role="alert" title={t.refused} actions={<ButtonLink href="/pricing" variant="secondary" size="sm">{t.offers}</ButtonLink>}>
              <p>{courant.message}</p>
            </Notice>
          )}
          {courant.type === 'erreur' && (
            <Notice tone="err" role="alert" title={t.failed} actions={<Button variant="secondary" size="sm" action="refresh" onClick={() => setTentative(valeur => valeur + 1)}>{t.retry}</Button>} />
          )}
        </div>
      )}
    </CadrePaiement>
  )
}

export default function Paiement() {
  return (
    <Suspense fallback={<div className="pay-shell" />}>
      <PaiementContenu />
    </Suspense>
  )
}
