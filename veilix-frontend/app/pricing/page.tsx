'use client'
import { useEffect, useState } from 'react'
import { ArrowRight, CalendarCheck, Check, CircleX, Lock, RotateCcw } from 'lucide-react'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Accordion, Button, ButtonLink, Container, Meter, Notice, Segmented } from '@/components/ui'
import '@/components/pricing/pricing.css'
import { T } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { ApiError, BillingInterval, BillingPlan, PackAvailability, billing, checkAuth, getPackAvailability } from '@/lib/api'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { FAQS } from '@/lib/pricing-faq'
import { useLang } from '@/hooks/useLang'
import { goToPayment } from '@/lib/payment'
import { usePageRestored } from '@/hooks/usePageRestored'

const PACK_REFRESH_MS = 60_000

type Price = { price: string; period: string; sub: string; then: string }

type PlanData = {
  name: string
  desc?: string
  lead?: string
  monthly?: Price
  yearly: Price
  features: string[]
  cta: string
  href: string
  highlight?: boolean
  planned?: string
}


const PLANS: Record<'fr' | 'en', PlanData[]> = {
  fr: [
    {
      name: 'Pro',
      desc: 'L’essentiel pour protéger votre boîte mail.',
      lead: 'Inclus\u00a0:',
      monthly: { price: '4,50 €', period: '/ mois', sub: 'Passez à l’annuel\u00a0: 36 € / an, 18 € économisés', then: 'puis 4,50 € par mois' },
      yearly: { price: '36 €', period: '/ an', sub: 'soit 3 € / mois, 18 € de moins qu’en mensuel', then: 'puis 36 € par an' },
      features: [
        '100 alias actifs (les alias désactivés ne comptent pas)',
        '3 boîtes de réception',
        "Réponse depuis l’alias, pièces jointes incluses",
        "Blocage et désactivation en un clic depuis l’e-mail",
      ],
      cta: 'Essayer Pro',
      href: '/access?mode=new&plan=pro',
    },
    {
      name: 'Pack de lancement',
      desc: 'Offre limitée à 100 exemplaires.',
      lead: 'Tout le plan Pro, plus\u00a0:',
      yearly: { price: '49 €', period: '/ an', sub: 'soit 4,08 € / mois', then: 'puis 49 € par an' },
      features: [
        'Alias illimités',
        '10 boîtes de réception',
        'Chiffrement PGP des e-mails transférés',
        "API et clés d’accès",
        'Signalement des expéditeurs inhabituels',
        'Réponse prioritaire au support',
        "Domaines personnalisés (jusqu’à 3) et catch-all",
        "Prix garanti tant que l’abonnement est actif",
      ],
      cta: 'Réserver mon pack',
      href: '/access?mode=new&plan=pack',
      highlight: true,
    },
  ],
  en: [
    {
      name: 'Pro',
      desc: 'Essential privacy for your daily emails.',
      lead: 'Included:',
      monthly: { price: '€4.50', period: '/ month', sub: 'Switch to yearly: €36 / year, save €18', then: 'then €4.50 per month' },
      yearly: { price: '€36', period: '/ year', sub: 'that is €3 / month, €18 less than monthly', then: 'then €36 per year' },
      features: [
        '100 active aliases (disabled aliases do not count)',
        '3 inboxes',
        'Reply from the alias, attachments included',
        'One-click blocking and switch-off from the email',
      ],
      cta: 'Try Pro',
      href: '/access?mode=new&plan=pro',
    },
    {
      name: 'Launch pack',
      desc: 'Limited to 100 copies.',
      lead: 'Everything in Pro, plus:',
      yearly: { price: '€49', period: '/ year', sub: 'that is €4.08 / month', then: 'then €49 per year' },
      features: [
        'Unlimited aliases',
        '10 inboxes',
        'PGP encryption of forwarded emails',
        'API and access keys',
        'Unusual sender flags',
        'Priority support replies',
        'Custom domains (up to 3) and catch-all',
        'Price locked while subscribed',
      ],
      cta: 'Reserve my pack',
      href: '/access?mode=new&plan=pack',
      highlight: true,
    },
  ],
}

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
    tax: 'Prix TTC. TVA non applicable, article 293\u00a0B du CGI.',
    more: 'Une autre question\u00a0? Écrivez-nous à',
    redirect: 'Redirection sécurisée vers Stripe…',
    subscribed: 'Vous avez déjà un abonnement. Changement d’offre, factures et résiliation se font depuis votre espace Stripe.',
    manage: 'Gérer mon abonnement',
    payFailed: 'Paiement indisponible pour le moment. Réessayez plus tard.',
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
    tax: 'All prices include taxes. VAT not applicable, article 293 B of the French Tax Code.',
    more: 'Another question? Write to us at',
    redirect: 'Secure redirect to Stripe…',
    subscribed: 'You already have a subscription. Plan changes, invoices and cancellation are handled in your Stripe space.',
    manage: 'Manage my subscription',
    payFailed: 'Payment is unavailable right now. Please try again later.',
    portalFailed: 'The payment space is unavailable right now.',
  },
}

const SAFETY: Record<'fr' | 'en', { label: string; items: { icon: typeof CalendarCheck; title: string; text: string }[] }> = {
  fr: {
    label: 'Vos garanties',
    items: [
      { icon: CalendarCheck, title: '0 € pendant 14 jours', text: 'Aucun débit avant la fin de l’essai.' },
      { icon: RotateCcw, title: 'Remboursé sans justification', text: 'Jusqu’à 14 jours après le premier paiement, sur simple e-mail.' },
      { icon: CircleX, title: 'Résiliable en ligne', text: 'En quelques clics depuis vos paramètres, sans appel ni formulaire.' },
      { icon: Lock, title: 'Paiement par Stripe', text: 'Veilix ne conserve ni votre carte ni votre e-mail de facturation.' },
    ],
  },
  en: {
    label: 'Your guarantees',
    items: [
      { icon: CalendarCheck, title: '€0 for 14 days', text: 'Nothing is charged before the trial ends.' },
      { icon: RotateCcw, title: 'Refunded, no questions asked', text: 'Up to 14 days after the first payment, by simple email.' },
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
  const [paying, setPaying] = useState<string | null>(null)
  usePageRestored(() => setPaying(null))
  const [payError, setPayError] = useState('')

  useEffect(() => {
    let active = true
    checkAuth()
      .then(signedIn => (signedIn ? billing.status() : null))
      .then(status => {
        if (!active || !status) return
        setCanPay(status.open)
        setSubscribed(['trialing', 'active', 'past_due'].includes(status.subscription_status ?? ''))
        setPaymentRequired(new URLSearchParams(window.location.search).get('paiement') === 'requis')
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  async function startCheckout(plan: BillingPlan, interval: BillingInterval) {
    setPaying(`${plan}-${interval}`)
    setPayError('')
    try {
      const { url } = await billing.checkout(plan, interval)
      goToPayment(url)
    } catch (error) {
      setPayError(error instanceof ApiError ? error.message : tx.payFailed)
      setPaying(null)
    }
  }
  const soldOut = pack !== null && pack.remaining <= 0


  async function openPortal() {
    setPaying('portal')
    setPayError('')
    try {
      const { url } = await billing.portal()
      goToPayment(url)
    } catch (error) {
      setPayError(error instanceof ApiError ? error.message : tx.portalFailed)
      setPaying(null)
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
                    ? "Votre clé est prête. Choisissez une offre et enregistrez votre moyen de paiement pour activer votre compte\u00a0: rien n’est prélevé avant la fin de la période gratuite."
                    : 'Your key is ready. Pick a plan and add your payment method to activate your account: nothing is charged before the free period ends.'}
                </Notice>
              )}
              {subscribed && (
                <Notice role="status" actions={<Button size="sm" action="external" loading={paying === 'portal'} pendingLabel={tx.redirect} onClick={openPortal}>{tx.manage}</Button>}>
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
                const payingThis = paying === `${planId}-${interval}`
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
                          <Button
                            variant={highlight ? 'primary' : 'secondary'}
                            size="lg"
                            block
                            action="pay"
                            loading={payingThis}
                            pendingLabel={tx.redirect}
                            disabled={paying !== null && !payingThis}
                            onClick={() => startCheckout(planId, interval)}
                          >
                            {plan.cta}
                          </Button>
                        ) : (
                          <ButtonLink href={href} variant={highlight ? 'primary' : 'secondary'} size="lg" block iconEnd={<ArrowRight />}>
                            {signupOpen ? plan.cta : t.waitlist.cta}
                          </ButtonLink>
                        )}
                        {!(isPack && soldOut) && (signupOpen || canPay
                          ? <p className="plan__reassure"><strong>{tx.today}</strong>, {cur.then}</p>
                          : <p className="plan__reassure">{tx.opening}</p>)}
                      </>)}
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
            <p className="pricing-tax">{tx.tax}</p>
          </Container>
        </section>

        <section className="pricing-section pricing-section--last">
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
      </main>
      <SiteFooter t={t} />
    </div>
  )
}
