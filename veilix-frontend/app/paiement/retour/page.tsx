'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button, ButtonLink } from '@/components/Button'
import { Notice } from '@/components/ui'
import { CadrePaiement } from '@/components/paiement/CadrePaiement'
import { LIEN_CHROME } from '@/components/extension/navigateur'
import { CLE_OFFRE, lireStockage, viderStockage } from '@/lib/stockage-paiement'
import { billing, type EtatSession } from '@/lib/api'
import { getIdentity } from '@/lib/crypto'
import { lienPaiement, lireOffre } from '@/lib/offres'
import { APP } from '@/lib/translations-app'
import { useLang } from '@/hooks/useLang'
import '@/components/app/app.css'
import '@/components/paiement/paiement.css'

const APRES_PAIEMENT = '/extension?abonnement=actif'
const INTERVALLE = 2000
const ESSAIS = 20

type Etat = 'verification' | 'actif' | 'epuise' | 'essai' | 'termine' | 'attente' | 'lent' | 'ouvert' | 'expire' | 'echec'

const FERMETURES: Record<NonNullable<EtatSession['closed']>, Etat> = { sold_out: 'epuise', trial_used: 'essai', ended: 'termine' }

export default function RetourPaiement() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [lang, setLang] = useLang()
  const t = APP[lang].paiement
  const sessionId = searchParams.get('session_id')
  const [tentative, setTentative] = useState(0)
  const [etat, setEtat] = useState<{ cle: number; valeur: Etat } | null>(null)
  const titre = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    let actuel = true
    let minuteur: ReturnType<typeof setTimeout> | undefined
    const fixer = (valeur: Etat) => {
      if (actuel) setEtat({ cle: tentative, valeur })
    }
    const verifier = async (essai: number) => {
      try {
        const reponse = await billing.session(sessionId ?? '')
        if (!actuel) return
        if (reponse.status === 'complete' && reponse.access) {
          viderStockage()
          fixer('actif')
          window.location.replace(APRES_PAIEMENT)
          return
        }
        if (reponse.closed) {
          viderStockage()
          return fixer(FERMETURES[reponse.closed])
        }
        if (reponse.status === 'complete') {
          if (essai >= ESSAIS) return fixer('lent')
          fixer('attente')
          minuteur = setTimeout(() => verifier(essai + 1), INTERVALLE)
          return
        }
        fixer(reponse.status === 'expired' ? 'expire' : 'ouvert')
      } catch {
        fixer('echec')
      }
    }
    const lancer = async () => {
      if (!sessionId) {
        router.replace(lienPaiement(lireOffre(lireStockage(CLE_OFFRE) || null)))
        return
      }
      const identite = await getIdentity()
      if (!actuel) return
      if (!identite) {
        router.replace('/access')
        return
      }
      verifier(1)
    }
    lancer()
    return () => {
      actuel = false
      if (minuteur) clearTimeout(minuteur)
    }
  }, [sessionId, tentative, router])

  const courant = etat && etat.cle === tentative ? etat.valeur : 'verification'

  useEffect(() => {
    if (courant !== 'verification' && courant !== 'attente') titre.current?.focus()
  }, [courant])

  const reprendre = <ButtonLink href={lienPaiement(lireOffre(lireStockage(CLE_OFFRE) || null))} variant="primary" size="sm" action="pay">{t.resume}</ButtonLink>
  const offres = <ButtonLink href="/pricing" variant="primary" size="sm">{t.offers}</ButtonLink>
  const reverifier = <Button variant="secondary" size="sm" action="refresh" onClick={() => setTentative(valeur => valeur + 1)}>{t.checkAgain}</Button>

  return (
    <CadrePaiement lang={lang} setLang={setLang}>
      <div className="pay-state pay-return">
        <h1 ref={titre} tabIndex={-1} className="pay-heading">{t.title}</h1>
        {(courant === 'verification' || courant === 'attente') && (
          <div className="pay-return__wait" role="status">
            <span className="ui-spinner" aria-hidden />
            <div>
              <p className="pay-return__title">{courant === 'verification' ? t.returnChecking : t.returnPending}</p>
              {courant === 'attente' && <p className="pay-return__help">{t.returnPendingHelp}</p>}
            </div>
          </div>
        )}
        {courant === 'actif' && (
          <Notice tone="ok" role="status" title={t.returnActive} actions={<ButtonLink href={APRES_PAIEMENT} variant="primary" size="sm">{t.returnContinue}</ButtonLink>}>
            <p>{LIEN_CHROME ? t.returnActiveHelp : t.returnReadyHelp}</p>
          </Notice>
        )}
        {courant === 'lent' && (
          <Notice tone="info" role="status" title={t.returnSlow} actions={reverifier}>
            <p>{t.returnSlowHelp}</p>
          </Notice>
        )}
        {courant === 'epuise' && (
          <Notice tone="warn" role="alert" title={t.returnSoldOut} actions={offres}>
            <p>{t.returnSoldOutHelp}</p>
          </Notice>
        )}
        {courant === 'essai' && (
          <Notice tone="warn" role="alert" title={t.returnTrialUsed} actions={offres}>
            <p>{t.returnTrialUsedHelp}</p>
          </Notice>
        )}
        {courant === 'termine' && (
          <Notice tone="info" role="status" title={t.returnEnded} actions={offres}>
            <p>{t.returnEndedHelp}</p>
          </Notice>
        )}
        {courant === 'ouvert' && (
          <Notice tone="warn" role="alert" title={t.returnOpen} actions={reprendre}>
            <p>{t.returnOpenHelp}</p>
          </Notice>
        )}
        {courant === 'expire' && (
          <Notice tone="warn" role="alert" title={t.returnExpired} actions={reprendre}>
            <p>{t.returnExpiredHelp}</p>
          </Notice>
        )}
        {courant === 'echec' && (
          <Notice tone="err" role="alert" title={t.returnFailed} actions={reverifier}>
            <p>{t.returnFailedHelp}</p>
          </Notice>
        )}
      </div>
    </CadrePaiement>
  )
}
