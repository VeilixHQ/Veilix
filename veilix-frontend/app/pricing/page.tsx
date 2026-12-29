'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ArrowRight, CalendarCheck, Check, CircleX, Lock, RotateCcw } from 'lucide-react'
import { UndecidedForm } from '@/components/UndecidedForm'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Accordion, Button, ButtonLink, Container, Meter, Notice, Segmented } from '@/components/ui'
import '@/components/pricing/pricing.css'
import { T } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { ApiError, ChangementOffre, PackAvailability, billing, checkAuth, getPackAvailability } from '@/lib/api'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { FAQS } from '@/lib/pricing-faq'
import { useLang } from '@/hooks/useLang'
import { goToPayment } from '@/lib/payment'
import { PLANS, PlanData, lienPaiement, offreDe } from '@/lib/offres'
import { APP } from '@/lib/translations-app'
import { usePageRestored } from '@/hooks/usePageRestored'

const PACK_REFRESH_MS = 60_000

const TEXT = {
  fr: {
    left: (n: number, total: number) => `${n} packs restants sur ${total}`,
    full: 'Complet',
    reserved: 'Packs de lancement déjà réservés',
    monthly: 'Mensuel',
    yearlyLabel: 'Annuel',
    saving: '−33 %',
    today: '14\u00a0jours d’essai gratuit',
    opening: 'Ouverture le 5\u00a0janvier 2027, avec 14\u00a0jours d’essai gratuit',
    packRefund: 'Remboursable pendant 14\u00a0jours',
    packTerms: 'payé dès l’abonnement',
    packOpening: 'Ouverture le 5\u00a0janvier 2027, remboursable pendant 14\u00a0jours',
    stop: 'Si vous arrêtez\u00a0: vos alias sont conservés, mais ne transfèrent plus après la fin de la période payée. Changez vos adresses avant cette date.',
    tax: 'Prix TTC. TVA non applicable, article 293\u00a0B du CGI.',
    more: 'Une autre question\u00a0? Écrivez-nous à',
    redirect: 'Redirection sécurisée vers Stripe…',
    subscribed: 'Vous avez déjà un abonnement. Carte, factures et résiliation se gèrent depuis votre espace Stripe.',
    manage: 'Gérer mon abonnement',
    portalFailed: 'Espace de paiement indisponible pour le moment.',
  },
  en: {
    left: (n: number, total: number) => `${n} of ${total} packs left`,
    full: 'Sold out',
    reserved: 'Launch packs already reserved',
    monthly: 'Monthly',
    yearlyLabel: 'Yearly',
    saving: '−33%',
    today: '14-day free trial',
    opening: 'Opens January 5, 2027, with a 14-day free trial',
    packRefund: 'Refundable for 14\u00a0days',
    packTerms: 'paid when you subscribe',
    packOpening: 'Opens January 5, 2027, refundable for 14\u00a0days',
    stop: 'If you stop: your aliases are kept, but no longer forward messages after the end of the paid period. Change your addresses before that date.',
    tax: 'All prices include taxes. VAT not applicable, article 293 B of the French Tax Code.',
    more: 'Another question? Write to us at',
    redirect: 'Secure redirect to Stripe…',
    subscribed: 'You already have a subscription. Card, invoices and cancellation are handled in your Stripe space.',
    manage: 'Manage my subscription',
    portalFailed: 'The payment space is unavailable right now.',
  },
}

const SAFETY: Record<'fr' | 'en', { label: string; items: { icon: typeof CalendarCheck; title: string; text: string }[] }> = {
  fr: {
    label: 'Vos garanties',
    items: [
      { icon: CalendarCheck, title: '0 € pendant 14 jours', text: 'Avec le plan Pro, aucun débit avant la fin de l’essai.' },
      { icon: RotateCcw, title: 'Droit de rétractation', text: '14 jours à partir de l’abonnement, sans justification, en ligne.' },
      { icon: CircleX, title: 'Résiliable en ligne', text: 'En quelques clics depuis vos paramètres, sans appel ni formulaire.' },
      { icon: Lock, title: 'Paiement par Stripe', text: 'Veilix ne conserve ni votre carte ni votre e-mail de facturation.' },
    ],
  },
  en: {
    label: 'Your guarantees',
    items: [
      { icon: CalendarCheck, title: '€0 for 14 days', text: 'With Pro, nothing is charged before the trial ends.' },
      { icon: RotateCcw, title: 'Right of withdrawal', text: '14 days from the moment you subscribe, no reason needed, online.' },
      { icon: CircleX, title: 'Cancel online', text: 'A few clicks from your settings, no call, no form.' },
      { icon: Lock, title: 'Payment by Stripe', text: 'Veilix keeps neither your card nor your billing email.' },
    ],
  },
}

export default function Pricing() {
  const signupOpen = useSignupOpen()
  const [lang, setLang] = useLang()
  const [proYearly, setProYearly] = useState(true)
  const t = T[lang]
  const pt = PT[lang].pricing
  const plans = (PLANS as Record<string, PlanData[]>)[lang] ?? PLANS.fr
  const tx = (TEXT as Record<string, typeof TEXT.fr>)[lang] ?? TEXT.fr
  const faqs = (FAQS as Record<string, { q: string; a: string }[]>)[lang] ?? FAQS.fr
  const safety = (SAFETY as Record<string, typeof SAFETY.fr>)[lang] ?? SAFETY.fr
  const [pack, setPack] = useState<PackAvailability | null>(null)
  const [canPay, setCanPay] = useState(false)
  const [paymentRequired, setPaymentRequired] = useState(false)
  const [subscribed, setSubscribed] = useState(false)
  const [changement, setChangement] = useState<ChangementOffre | null>(null)
  const [openingPortal, setOpeningPortal] = useState(false)
  usePageRestored(() => setOpeningPortal(false))
  const [payError, setPayError] = useState('')

  useEffect(() => {
    let active = true
    checkAuth()
      .then(signedIn => (signedIn ? billing.status() : null))
      .then(status => {
        if (!active || !status) return
        setCanPay(status.open)
        const abonne = ['trialing', 'active', 'past_due'].includes(status.subscription_status ?? '')
        setSubscribed(abonne)
        if (abonne && status.open) billing.changement().then(lu => { if (active) setChangement(lu) }).catch(() => {})
        setPaymentRequired(new URLSearchParams(window.location.search).get('paiement') === 'requis')
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const undecided = signupOpen && !subscribed
  const soldOut = pack !== null && pack.remaining <= 0


  async function openPortal() {
    setOpeningPortal(true)
    setPayError('')
    try {
      const { url } = await billing.portal()
      goToPayment(url)
    } catch (error) {
      setPayError(error instanceof ApiError ? error.message : tx.portalFailed)
      setOpeningPortal(false)
    }
  }

  useEffect(() => {
    let active = true
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      getPackAvailability()
        .then(data => { if (active) setPack(data) })
        .catch(() => {})
    }
    refresh()
    const timer = window.setInterval(refresh, PACK_REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  return (
    <div lang={lang}>
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" />
      <main id="contenu">
        <section className="pricing-hero">
          <Container>
            <h1 className="ui-h1">{pt.title}</h1>
            <p className="ui-lead pre-line">{pt.subtitle}</p>
            <div className="pricing-hero__notes">
              {paymentRequired && canPay && (
                <Notice role="status">
                  {lang === 'fr'
                    ? "Votre clé est prête. Choisissez une offre et enregistrez votre moyen de paiement pour activer votre compte. Le montant à payer aujourd’hui s’affiche avant de valider."
                    : 'Your key is ready. Pick a plan and add your payment method to activate your account. The amount due today is shown before you confirm.'}
                  {' '}{lang === 'fr' ? 'Vous ne voulez plus de ce compte\u00a0?' : 'No longer want this account?'} <Link href="/settings?onglet=donnees" className="ui-link">{lang === 'fr' ? 'Supprimer mon compte' : 'Delete my account'}</Link>
                </Notice>
              )}
              {subscribed && (
                <Notice role="status" actions={<Button size="sm" action="external" loading={openingPortal} pendingLabel={tx.redirect} onClick={openPortal}>{tx.manage}</Button>}>
                  {tx.subscribed}
                </Notice>
              )}
              {payError && <Notice tone="err" role="alert">{payError}</Notice>}
            </div>
          </Container>
        </section>

        <section aria-label={pt.kicker}>
          <Container>
            <div className="plans">
              {plans.map(plan => {
                const highlight = !!plan.highlight
                const isPack = highlight
                const planId = isPack ? 'pack' : 'pro'
                const hasToggle = !!plan.monthly
                const cur = hasToggle && !proYearly ? plan.monthly! : plan.yearly
                const href = !signupOpen ? startHref(signupOpen, lang) : hasToggle ? `${plan.href}&billing=${proYearly ? 'yearly' : 'monthly'}` : plan.href
                const interval = planId !== 'pro' || proYearly ? 'yearly' : 'monthly'
                return (
                  <article key={plan.name} className="plan" data-highlight={highlight || undefined}>
                    <div className="plan__head">
                      <div>
                        <h2 className="ui-h2">{plan.name}</h2>
                        <p className="ui-muted">{plan.desc}</p>
                      </div>
                    </div>
                    <div className="plan__billing" data-empty={!hasToggle && !(isPack && pack) || undefined}>
                      {hasToggle ? (
                        <Segmented
                          label={lang === 'fr' ? 'Facturation' : 'Billing'}
                          value={proYearly ? 'yearly' : 'monthly'}
                          onChange={v => setProYearly(v === 'yearly')}
                          options={[{ value: 'monthly', label: tx.monthly }, { value: 'yearly', label: <>{tx.yearlyLabel}<span className="plan__saving">{tx.saving}</span></> }]}
                        />
                      ) : isPack && pack ? (
                        <div className="plan__stock" aria-live="polite">
                          <span>{soldOut ? tx.full : tx.left(pack.remaining, pack.total)}</span>
                          <Meter value={pack.taken} max={pack.total} label={tx.reserved} />
                        </div>
                      ) : null}
                    </div>
                    <div className="plan__pricing">
                      <div className="plan__price">
                        <span className="plan__amount">{cur.price}</span>
                        <span className="ui-muted">{cur.period}</span>
                      </div>
                      <p className="plan__sub ui-muted">{cur.sub}</p>
                    </div>
                    <div className="plan__cta">
                      {!subscribed && (<>
                        {isPack && soldOut ? (
                          <Button variant="secondary" size="lg" block disabled>{tx.full}</Button>
                        ) : canPay ? (
                          <ButtonLink href={lienPaiement(offreDe(planId, interval))} external onClick={() => billing.prepare(planId, interval, lang)} variant={highlight ? 'primary' : 'secondary'} size="lg" block action="pay">
                            {plan.cta}
                          </ButtonLink>
                        ) : (
                          <ButtonLink href={href} variant={highlight ? 'primary' : 'secondary'} size="lg" block iconEnd={<ArrowRight />}>
                            {signupOpen ? plan.cta : t.waitlist.cta}
                          </ButtonLink>
                        )}
                        {!(isPack && soldOut) && (signupOpen || canPay
                          ? <p className="plan__reassure"><strong>{isPack ? tx.packRefund : tx.today}</strong>, {isPack ? tx.packTerms : cur.then}</p>
                          : <p className="plan__reassure">{isPack ? tx.packOpening : tx.opening}</p>)}
                      </>)}
                      {subscribed && changement?.target === (isPack ? 'pack' : 'pro-annuel') && !changement.blocked && !changement.scheduled && (
                        <ButtonLink href="/paiement/offre" external variant={highlight ? 'primary' : 'secondary'} size="lg" block>
                          {isPack ? APP[lang].changement.toPack : APP[lang].changement.toPro}
                        </ButtonLink>
                      )}
                    </div>
                    <div className="plan__features">
                      <p className="plan__lead">{plan.lead}</p>
                      <ul>
                        {plan.features.map(f => (
                          <li key={f}><Check aria-hidden />{f}</li>
                        ))}
                      </ul>
                      {plan.planned && <p className="plan__planned">{plan.planned}</p>}
                    </div>
                  </article>
                )
              })}
            </div>
          </Container>
        </section>

        <section aria-label={safety.label} className="pricing-safety">
          <Container>
            <ul className="safety">
              {safety.items.map(item => (
                <li key={item.title}>
                  <item.icon aria-hidden />
                  <div>
                    <strong>{item.title}</strong>
                    <span>{item.text}</span>
                  </div>
                </li>
              ))}
            </ul>
            <p className="pricing-tax">{tx.stop}</p>
            <p className="pricing-tax">{tx.tax}</p>
          </Container>
        </section>

        <section className={`pricing-section${undecided ? '' : ' pricing-section--last'}`}>
          <Container>
            <div className="pricing-faq">
              <div>
                <h2 className="ui-h2">{pt.faqTitle}</h2>
                <p className="pricing-faq__more">{tx.more} <a href="mailto:support@veilix.fr" className="ui-link">support@veilix.fr</a></p>
              </div>
              <Accordion items={faqs} />
            </div>
          </Container>
        </section>

        {undecided && (
          <section className="pricing-section pricing-section--last" aria-labelledby="undecided-title">
            <Container>
              <div className="pricing-undecided">
                <div>
                  <h2 id="undecided-title" className="ui-h2">{t.undecided.title}</h2>
                  <p className="pricing-faq__more">{t.undecided.intro}</p>
                </div>
                <UndecidedForm lang={lang} />
              </div>
            </Container>
          </section>
        )}
      </main>
      <SiteFooter t={t} />
    </div>
  )
}
