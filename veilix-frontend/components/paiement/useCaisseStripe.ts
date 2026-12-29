'use client'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { loadStripe } from '@stripe/stripe-js/pure'
import type { AvailablePaymentMethods, StripeCheckoutConfirmResult, StripeCheckoutLoadActionsSuccess, StripeExpressCheckoutElementConfirmEvent } from '@stripe/stripe-js'
import type { Lang } from '@/lib/translations'
import { apparenceStripe } from './apparence'
import { resumer, type ResumeCaisse } from './format'

export type PhaseCaisse = 'chargement' | 'pret' | 'echec'
export type ErreurPaiement = { message: string; refus: boolean }
export type IssueExpress = { type: 'annule' } | { type: 'erreur'; erreur: ErreurPaiement }

export type ConfirmationCaisse = (payer: () => Promise<StripeCheckoutConfirmResult>) => Promise<StripeCheckoutConfirmResult | null>
export type SessionCaisse = { cle: string; clientSecret: Promise<string>; publishableKey: string; confirmer: ConfirmationCaisse }
type EtatExpress = 'attente' | 'oui' | 'non'

const DELAI_EXPRESS = 8000

type Options = {
  session: SessionCaisse | null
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

type Etat = { cle: string; phase: PhaseCaisse; resume: ResumeCaisse | null; express: EtatExpress; issueExpress: IssueExpress | null }

function initial(cle: string): Etat {
  return { cle, phase: 'chargement', resume: null, express: 'attente', issueExpress: null }
}

export function useCaisseStripe({ session, lang, hoteExpress, hoteCarte }: Options) {
  const actions = useRef<StripeCheckoutLoadActionsSuccess | null>(null)
  const cle = `${session?.cle ?? ''}:${lang}`
  const [etat, setEtat] = useState<Etat>(() => initial(cle))

  useEffect(() => {
    if (!session) return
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
    loadStripe(session.publishableKey, { locale: lang })
      .then(stripe => {
        if (!actif) return null
        if (!stripe || !hoteCarte.current) throw new Error('stripe')
        const caisse = stripe.initCheckoutElementsSdk({
          clientSecret: session.clientSecret,
          elementsOptions: { appearance: apparenceStripe() },
          adaptivePricing: { allowed: false },
        })
        if (hoteExpress.current) {
          const boutons = caisse.createExpressCheckoutElement({
            buttonHeight: 48,
            buttonTheme: undefined,
            buttonType: { applePay: 'plain', googlePay: 'plain' },
            layout: { maxColumns: 2, maxRows: 0, overflow: 'never' },
            paymentMethodOrder: ['apple_pay', 'google_pay'],
            paymentMethods: { applePay: 'always', googlePay: 'always', paypal: 'never', link: 'never', amazonPay: 'never', klarna: 'never' },
          })
          boutons.on('ready', evenement => maj({ express: moyensDisponibles(evenement.availablePaymentMethods) ? 'oui' : 'non' }))
          boutons.on('loaderror', () => maj({ express: 'non' }))
          boutons.on('availablepaymentmethodschange', evenement => maj({ express: Object.values(evenement.paymentMethods ?? {}).some(moyen => moyen?.available) ? 'oui' : 'non' }))
          boutons.on('cancel', () => maj({ issueExpress: { type: 'annule' } }))
          boutons.on('confirm', (evenement: StripeExpressCheckoutElementConfirmEvent) => {
            const disponibles = actions.current
            if (!disponibles) return
            maj({ issueExpress: null })
            session.confirmer(() => disponibles.confirm({ expressCheckoutConfirmEvent: evenement })).then(resultat => {
              if (!resultat) evenement.paymentFailed({ reason: 'fail' })
              else if (resultat.type === 'success') versRetour(resultat.session.id)
              else maj({ issueExpress: { type: 'erreur', erreur: erreurDe(resultat.error) } })
            })
          })
          boutons.mount(hoteExpress.current)
          nettoyages.push(() => boutons.destroy())
        }
        const carte = caisse.createPaymentElement({ layout: 'tabs', wallets: { applePay: 'never', googlePay: 'never', link: 'never' } })
        carte.on('ready', () => pret('carte'))
        carte.on('loaderror', echec)
        carte.mount(hoteCarte.current)
        nettoyages.push(() => carte.destroy())
        caisse.on('change', ouverte => maj({ resume: resumer(ouverte) }))
        return caisse.loadActions()
      })
      .then(resultat => {
        if (!actif || !resultat) return
        if (resultat.type !== 'success') throw new Error('actions')
        actions.current = resultat.actions
        maj({ resume: resumer(resultat.actions.getSession()) })
        pret('actions')
        const minuterie = window.setTimeout(() => {
          if (actif) setEtat(precedent => (precedent.cle === cle && precedent.express === 'attente' ? { ...precedent, express: 'non' } : precedent))
        }, DELAI_EXPRESS)
        nettoyages.push(() => window.clearTimeout(minuterie))
      })
      .catch(echec)
    return () => {
      actif = false
      actions.current = null
      nettoyages.forEach(nettoyer => nettoyer())
    }
  }, [cle, session, lang, hoteCarte, hoteExpress])

  const confirmer = useCallback(async (email: string): Promise<ErreurPaiement | 'interrompu' | null> => {
    const disponibles = actions.current
    if (!disponibles || !session) return 'interrompu'
    const resultat = await session.confirmer(() => disponibles.confirm({ email }))
    if (!resultat) return 'interrompu'
    if (resultat.type === 'error') return erreurDe(resultat.error)
    versRetour(resultat.session.id)
    return null
  }, [session])

  const courant = etat.cle === cle ? etat : initial(cle)
  return { phase: courant.phase, resume: courant.resume, express: courant.express, issueExpress: courant.issueExpress, confirmer }
}
