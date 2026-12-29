'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button, ButtonLink } from '@/components/Button'
import { Notice } from '@/components/ui'
import { Caisse } from './Caisse'
import { CadrePaiement } from './CadrePaiement'
import { prixDepuis, type PrixOffres } from './montants'
import { chargeeAilleurs } from './navigation'
import type { ConfirmationCaisse, SessionCaisse } from './useCaisseStripe'
import { CLE_EMAIL, CLE_OFFRE, ecrireStockage, lireStockage } from '@/lib/stockage-paiement'
import { ApiError, billing, getOffres, type PackAvailability } from '@/lib/api'
import { getIdentity, onIdentityChange, onSessionChange } from '@/lib/crypto'
import { avantages, lienInscription, lienPaiement, lireOffre, planEtIntervalle, type OffreId } from '@/lib/offres'
import { APP } from '@/lib/translations-app'
import { useLang } from '@/hooks/useLang'
import { usePageRestored } from '@/hooks/usePageRestored'
import '@/components/app/app.css'
import './paiement.css'

const ABONNEMENTS_ACTIFS = ['trialing', 'active', 'past_due']

type Etat =
  | { type: 'pret'; session: SessionCaisse }
  | { type: 'abonne' }
  | { type: 'ferme' }
  | { type: 'refus'; message: string }
  | { type: 'erreur' }

type Catalogue = { prix: PrixOffres; places: PackAvailability | null; domaines: boolean }

function actif(statut: string | null) {
  return statut !== null && ABONNEMENTS_ACTIFS.includes(statut)
}

async function lireCompte() {
  const identite = await getIdentity().catch(() => null)
  return identite?.keyId ?? null
}

export function PagePaiement() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [lang, setLang] = useLang()
  const t = APP[lang].paiement
  const offreUrl = lireOffre(searchParams.get('offre'))
  const [choisie, setChoisie] = useState<{ depuis: OffreId; valeur: OffreId } | null>(null)
  const offre = choisie && choisie.depuis === offreUrl ? choisie.valeur : offreUrl
  const [tentative, setTentative] = useState(0)
  const [ouverture, setOuverture] = useState(0)
  const cle = `${offre}:${tentative}:${ouverture}`
  const [etat, setEtat] = useState<{ cle: string; valeur: Etat } | null>(null)
  const [catalogue, setCatalogue] = useState<Catalogue>({ prix: {}, places: null, domaines: true })
  const [email, setEmail] = useState(() => lireStockage(CLE_EMAIL))
  const requete = useRef(0)
  const compte = useRef<string | null>(null)
  const confirmation = useRef(false)

  const rouvrir = useCallback(() => {
    compte.current = null
    setEmail('')
    ecrireStockage(CLE_EMAIL, '')
    setOuverture(valeur => valeur + 1)
  }, [])

  const suivreCompte = useCallback(async () => {
    const actuel = await lireCompte()
    if (compte.current !== null && !confirmation.current && actuel !== compte.current) rouvrir()
  }, [rouvrir])

  usePageRestored(() => {
    confirmation.current = false
    suivreCompte()
  })

  useEffect(() => {
    const oublierIdentite = onIdentityChange(suivreCompte)
    const oublierSession = onSessionChange(changement => {
      if (changement !== 'activity') suivreCompte()
    })
    return () => {
      oublierIdentite()
      oublierSession()
    }
  }, [suivreCompte])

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
      const titulaire = identite.keyId
      compte.current = titulaire
      const confirmer: ConfirmationCaisse = async payer => {
        if ((await lireCompte()) !== titulaire) {
          if (courant()) rouvrir()
          return null
        }
        if (!courant()) return null
        confirmation.current = true
        const resultat = await payer().finally(() => {
          confirmation.current = false
        })
        if (resultat.type === 'error') suivreCompte()
        return resultat
      }
      const { plan, interval } = planEtIntervalle(offre)
      const demande = billing.checkout(plan, interval, lang, tentative > 0)
      const clientSecret = new Promise<string>(resoudre => {
        demande.then(caisse => resoudre(caisse.client_secret), () => undefined)
      })
      try {
        const statut = await billing.status()
        if (!courant()) return
        if (actif(statut.subscription_status)) return fixer({ type: 'abonne' })
        if (!statut.open || !statut.publishable_key) return fixer({ type: 'ferme' })
        fixer({ type: 'pret', session: { cle: String(numero), clientSecret, publishableKey: statut.publishable_key, confirmer } })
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
  }, [cle, offre, router, lang, tentative, rouvrir, suivreCompte])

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
            <Notice tone="info" role="status" title={t.subscribed} actions={<><ButtonLink href="/settings?onglet=abonnement" variant="primary" size="sm">{t.manage}</ButtonLink><ButtonLink href="/paiement/offre" external variant="secondary" size="sm">{APP[lang].changement.title}</ButtonLink></>}>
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
