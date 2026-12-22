'use client'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { loadStripe } from '@stripe/stripe-js/pure'
import type { AvailablePaymentMethods, StripeCheckoutLoadActionsSuccess, StripeExpressCheckoutElementConfirmEvent } from '@stripe/stripe-js'
import type { Lang } from '@/lib/translations'
import { apparenceStripe } from './apparence'
import { resumer, type ResumeCaisse } from './format'

export type PhaseCaisse = 'chargement' | 'pret' | 'echec'
export type ErreurPaiement = { message: string; refus: boolean }
export type IssueExpress = { type: 'annule' } | { type: 'erreur'; erreur: ErreurPaiement }

type Options = {
  clientSecret: string | null
  publishableKey: string | null
  lang: Lang
  hoteExpress: RefObject<HTMLDivElement | null>
  hoteCarte: RefObject<HTMLDivElement | null>
}

function moyensDisponibles(moyens: AvailablePaymentMethods | undefined) {
  return moyens !== undefined && Object.values(moyens).some(Boolean)
}

function versRetour(sessionId: string) {
  window.location.assign(new URL(`/paiement/retour?session_id=${encodeURIComponent(sessionId)}`, window.location.origin).href)
}

function erreurDe(erreur: { message: string; code: string | null }): ErreurPaiement {
  return { message: erreur.message, refus: erreur.code === 'paymentFailed' }
}

type Etat = { cle: string; phase: PhaseCaisse; resume: ResumeCaisse | null; express: boolean; issueExpress: IssueExpress | null }

function initial(cle: string): Etat {
  return { cle, phase: 'chargement', resume: null, express: false, issueExpress: null }
}

export function useCaisseStripe({ clientSecret, publishableKey, lang, hoteExpress, hoteCarte }: Options) {
  const actions = useRef<StripeCheckoutLoadActionsSuccess | null>(null)
  const [tentative, setTentative] = useState(0)
  const cle = `${clientSecret ?? ''}:${lang}:${tentative}`
  const [etat, setEtat] = useState<Etat>(() => initial(cle))

  useEffect(() => {
    if (!clientSecret || !publishableKey) return
    let actif = true
    const nettoyages: (() => void)[] = []
    const prets = new Set<string>()
    const maj = (partiel: Partial<Etat>) => {
      if (actif) setEtat(precedent => ({ ...(precedent.cle === cle ? precedent : initial(cle)), ...partiel }))
    }
    const pret = (partie: string) => {
      prets.add(partie)
      if (prets.has('carte') && prets.has('actions')) maj({ phase: 'pret' })
    }
    const echec = () => maj({ phase: 'echec' })
    actions.current = null
    loadStripe(publishableKey, { locale: lang })
      .then(stripe => {
        if (!actif) return null
        if (!stripe || !hoteCarte.current) throw new Error('stripe')
        const caisse = stripe.initCheckoutElementsSdk({
          clientSecret,
          elementsOptions: { appearance: apparenceStripe() },
          adaptivePricing: { allowed: false },
        })
        const carte = caisse.createPaymentElement({ layout: 'tabs', wallets: { applePay: 'never', googlePay: 'never', link: 'never' } })
        carte.on('ready', () => pret('carte'))
        carte.on('loaderror', echec)
        carte.mount(hoteCarte.current)
        nettoyages.push(() => carte.destroy())
        if (hoteExpress.current) {
          const boutons = caisse.createExpressCheckoutElement({
            buttonHeight: 48,
            buttonTheme: undefined,
            buttonType: { applePay: 'plain', googlePay: 'plain' },
            layout: { maxColumns: 3, maxRows: 0, overflow: 'never' },
            paymentMethodOrder: ['apple_pay', 'google_pay', 'paypal'],
            paymentMethods: { applePay: 'always', googlePay: 'always', paypal: 'auto', link: 'never', amazonPay: 'never', klarna: 'never' },
          })
          boutons.on('ready', evenement => maj({ express: moyensDisponibles(evenement.availablePaymentMethods) }))
          boutons.on('loaderror', () => maj({ express: false }))
          boutons.on('availablepaymentmethodschange', evenement => maj({ express: Object.values(evenement.paymentMethods ?? {}).some(moyen => moyen?.available) }))
          boutons.on('cancel', () => maj({ issueExpress: { type: 'annule' } }))
          boutons.on('confirm', (evenement: StripeExpressCheckoutElementConfirmEvent) => {
            const disponibles = actions.current
            if (!disponibles) return
            maj({ issueExpress: null })
            disponibles.confirm({ expressCheckoutConfirmEvent: evenement }).then(resultat => {
              if (resultat.type === 'success') versRetour(resultat.session.id)
              else maj({ issueExpress: { type: 'erreur', erreur: erreurDe(resultat.error) } })
            })
          })
          boutons.mount(hoteExpress.current)
          nettoyages.push(() => boutons.destroy())
        }
        caisse.on('change', session => maj({ resume: resumer(session) }))
        return caisse.loadActions()
      })
      .then(resultat => {
        if (!actif || !resultat) return
        if (resultat.type !== 'success') throw new Error('actions')
        actions.current = resultat.actions
        maj({ resume: resumer(resultat.actions.getSession()) })
        pret('actions')
      })
      .catch(echec)
    return () => {
      actif = false
      actions.current = null
      nettoyages.forEach(nettoyer => nettoyer())
    }
  }, [cle, clientSecret, publishableKey, lang, hoteCarte, hoteExpress])

  const confirmer = useCallback(async (email: string): Promise<ErreurPaiement | null> => {
    const disponibles = actions.current
    if (!disponibles) return null
    const resultat = await disponibles.confirm({ email })
    if (resultat.type === 'error') return erreurDe(resultat.error)
    versRetour(resultat.session.id)
    return null
  }, [])

  const reessayer = useCallback(() => setTentative(valeur => valeur + 1), [])

  const courant = etat.cle === cle ? etat : initial(cle)
  return { phase: courant.phase, resume: courant.resume, express: courant.express, issueExpress: courant.issueExpress, confirmer, reessayer }
}
