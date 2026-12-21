'use client'
import { Suspense, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button, ButtonLink } from '@/components/Button'
import { Notice } from '@/components/ui'
import { EntetePaiement, PiedPaiement } from '@/components/paiement/EntetePaiement'
import { CLE_OFFRE, lireStockage, viderStockage } from '@/components/paiement/stockage'
import { billing } from '@/lib/api'
import { getIdentity } from '@/lib/crypto'
import { lienPaiement, lireOffre } from '@/lib/offres'
import { APP } from '@/lib/translations-app'
import { useLang } from '@/hooks/useLang'
import '@/components/app/app.css'
import '@/components/paiement/paiement.css'

const INTERVALLE = 2000
const ESSAIS = 20

type Etat = 'verification' | 'actif' | 'attente' | 'lent' | 'ouvert' | 'expire' | 'echec'

function RetourContenu() {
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
          return fixer('actif')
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
  const reverifier = <Button variant="secondary" size="sm" action="refresh" onClick={() => setTentative(valeur => valeur + 1)}>{t.checkAgain}</Button>

  return (
    <div className="pay-shell">
      <EntetePaiement lang={lang} setLang={setLang} />
      <main id="contenu" className="pay-main">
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
            <Notice tone="ok" role="status" title={t.returnActive} actions={<ButtonLink href="/dashboard" variant="primary" size="sm">{t.dashboard}</ButtonLink>}>
              <p>{t.returnActiveHelp}</p>
            </Notice>
          )}
          {courant === 'lent' && (
            <Notice tone="info" role="status" title={t.returnSlow} actions={reverifier}>
              <p>{t.returnSlowHelp}</p>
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
      </main>
      <PiedPaiement lang={lang} />
    </div>
  )
}

export default function RetourPaiement() {
  return (
    <Suspense fallback={<div className="pay-shell" />}>
      <RetourContenu />
    </Suspense>
  )
}
