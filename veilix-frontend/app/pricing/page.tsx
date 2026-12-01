'use client'
import { useEffect, useState } from 'react'
import { ArrowRight, Check, Lock } from 'lucide-react'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Accordion, Button, ButtonLink, Container, Meter, Notice, Segmented, Tag } from '@/components/ui'
import '@/components/pricing/pricing.css'
import { T } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { ApiError, BillingInterval, BillingPlan, PackAvailability, billing, checkAuth, getPackAvailability } from '@/lib/api'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { FAQS } from '@/lib/pricing-faq'
import { useLang } from '@/hooks/useLang'

const PACK_REFRESH_MS = 60_000

type Price = { price: string; period: string; sub: string }

type PlanData = {
  name: string
  badge?: string
  desc?: string
  lead?: string
  monthly?: Price
  yearly: Price
  features: string[]
  cta: string
  href: string
  reassure: string
  highlight?: boolean
  planned?: string
}

const PLUS: Record<'fr' | 'en', PlanData> = {
  fr: {
    name: 'Plus',
    desc: 'Toutes les fonctions avancées, au prix public.',
    lead: 'Tout le plan Pro, plus :',
    yearly: { price: '99 €', period: '/ an', sub: 'soit 8,25 € / mois' },
    features: ['Alias illimités', '10 boîtes de réception', 'Chiffrement PGP des e-mails transférés', "API et clés d'accès", 'Signalement des expéditeurs inhabituels'],
    planned: "Prévu, inclus sans supplément : domaines personnalisés (jusqu'à 3) et catch-all.",
    cta: 'Essayer 14 jours',
    href: '/access?mode=new&plan=plus',
    reassure: "Période d'essai gratuite, annulable à tout moment",
    highlight: true,
  },
  en: {
    name: 'Plus',
    desc: 'Every advanced feature, at the public price.',
    lead: 'Everything in Pro, plus:',
    yearly: { price: '€99', period: '/ year', sub: 'that is €8.25 / month' },
    features: ['Unlimited aliases', '10 inboxes', 'PGP encryption of forwarded emails', 'API and access keys', 'Unusual sender flags'],
    planned: 'Planned, included at no extra cost: custom domains (up to 3) and catch-all.',
    cta: 'Try 14 days',
    href: '/access?mode=new&plan=plus',
    reassure: 'Free trial period, cancel anytime',
    highlight: true,
  },
}

const PLANS: Record<'fr' | 'en', PlanData[]> = {
  fr: [
    {
      name: 'Pro',
      desc: 'L’essentiel pour protéger votre boîte mail.',
      lead: 'Inclus :',
      monthly: { price: '5,99 €', period: '/ mois', sub: 'ou 53,88 € / an, dont 3 mois offerts' },
      yearly: { price: '53,88 €', period: '/ an', sub: 'soit 4,49 € / mois, dont 3 mois offerts' },
      features: [
        '100 alias actifs (les alias désactivés ne comptent pas)',
        '3 boîtes de réception',
        "Réponse depuis l'alias, pièces jointes incluses",
        "Blocage et désactivation en un clic depuis l'e-mail",
      ],
      cta: 'Essayer 14 jours',
      href: '/access?mode=new&plan=pro',
      reassure: `Période d'essai gratuite, annulable à tout moment`,
    },
    {
      name: 'Pack de lancement',
      badge: 'Offre de lancement',
      desc: 'Offre limitée à 100 exemplaires.',
      lead: 'Tout le plan Pro, plus :',
      yearly: { price: '82,80 €', period: '/ an', sub: 'soit 6,90 € / mois' },
      features: [
        'Alias illimités',
        '10 boîtes de réception',
        'Chiffrement PGP des e-mails transférés',
        "API et clés d'accès",
        'Signalement des expéditeurs inhabituels',
        'Réponse prioritaire au support',
        "Prix garanti tant que l'abonnement est actif",
      ],
      planned: "Prévu, inclus sans supplément : domaines personnalisés (jusqu'à 3) et catch-all.",
      cta: 'Réserver mon pack',
      href: '/access?mode=new&plan=pack',
      reassure: `14 jours offerts • Prix garanti`,
      highlight: true,
    },
  ],
  en: [
    {
      name: 'Pro',
      desc: 'Essential privacy for your daily emails.',
      lead: 'Included:',
      monthly: { price: '€5.99', period: '/ month', sub: 'or €53.88 / year, 3 months free' },
      yearly: { price: '€53.88', period: '/ year', sub: 'that is €4.49 / month, 3 months free' },
      features: [
        '100 active aliases (disabled aliases do not count)',
        '3 inboxes',
        'Reply from the alias, attachments included',
        'One-click blocking and switch-off from the email',
      ],
      cta: 'Try 14 days',
      href: '/access?mode=new&plan=pro',
      reassure: `Free trial period, cancel anytime`,
    },
    {
      name: 'Launch pack',
      badge: 'Launch offer',
      desc: 'Limited to 100 copies.',
      lead: 'Everything in Pro, plus:',
      yearly: { price: '€82.80', period: '/ year', sub: 'that is €6.90 / month' },
      features: [
        'Unlimited aliases',
        '10 inboxes',
        'PGP encryption of forwarded emails',
        'API and access keys',
        'Unusual sender flags',
        'Priority support replies',
        'Price locked while subscribed',
      ],
      planned: 'Planned, included at no extra cost: custom domains (up to 3) and catch-all.',
      cta: 'Reserve my pack',
      href: '/access?mode=new&plan=pack',
      reassure: `14 days free • Price locked`,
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
    payment: 'Prix TTC • Moyen de paiement requis',
    redirect: 'Redirection sécurisée vers Stripe…',
    subscribed: 'Vous avez déjà un abonnement. Changement d’offre, factures et résiliation se font depuis votre espace Stripe.',
    manage: 'Gérer mon abonnement',
  },
  en: {
    left: (n: number, total: number) => `${n} of ${total} packs left`,
    full: 'Sold out',
    reserved: 'Launch packs already reserved',
    monthly: 'Monthly',
    yearlyLabel: 'Yearly',
    payment: 'VAT included • Payment method required',
    redirect: 'Secure redirect to Stripe…',
    subscribed: 'You already have a subscription. Plan changes, invoices and cancellation are handled in your Stripe space.',
    manage: 'Manage my subscription',
  },
}


const WHY: Record<'fr' | 'en', { title: string; points: { title: string; text: string }[] }> = {
  fr: {
    title: 'Pourquoi Veilix est payant',
    points: [
      { title: 'Ni publicité ni revente', text: 'Les abonnements sont notre seule source de revenus. Vos alias et vos adresses ne sont pas un produit.' },
      { title: 'Un code que vous pouvez vérifier', text: 'Le code de Veilix est public, sous licence AGPL-3.0 : chacun peut contrôler ce que fait le service.' },
      { title: 'Serveurs en Europe, sans journal', text: "Aucun journal d'activité, et vos adresses de destination sont chiffrées en base avec une clé propre à votre compte." },
    ],
  },
  en: {
    title: 'Why Veilix is paid',
    points: [
      { title: 'No ads, no data resale', text: 'Subscriptions are our only source of revenue. Your aliases and addresses are not the product.' },
      { title: 'Code you can verify', text: 'Veilix source code is public under the AGPL-3.0 licence: anyone can check what the service does.' },
      { title: 'Servers in Europe, no logs', text: 'No activity logs, and your destination addresses are encrypted at rest with a key unique to your account.' },
    ],
  },
}

export default function Pricing() {
  const signupOpen = useSignupOpen()
  const [lang, setLang] = useLang()
  const [proYearly, setProYearly] = useState(true)
  const t = T[lang]
  const pt = PT[lang].pricing
  const basePlans = (PLANS as Record<string, PlanData[]>)[lang] ?? PLANS.fr
  const tx = (TEXT as Record<string, typeof TEXT.fr>)[lang] ?? TEXT.fr
  const faqs = (FAQS as Record<string, { q: string; a: string }[]>)[lang] ?? FAQS.fr
  const why = (WHY as Record<string, typeof WHY.fr>)[lang] ?? WHY.fr
  const [pack, setPack] = useState<PackAvailability | null>(null)
  const [canPay, setCanPay] = useState(false)
  const [paymentRequired, setPaymentRequired] = useState(false)
  const [subscribed, setSubscribed] = useState(false)
  const [paying, setPaying] = useState<string | null>(null)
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
      window.location.assign(url)
    } catch (error) {
      setPayError(error instanceof ApiError ? error.message : 'Paiement indisponible pour le moment. Réessayez plus tard.')
      setPaying(null)
    }
  }
  const soldOut = pack !== null && pack.remaining <= 0
  const showPlus = soldOut && !!pack?.plus_available
  const plans = showPlus ? [basePlans[0], PLUS[lang]] : basePlans

  async function openPortal() {
    setPaying('portal')
    setPayError('')
    try {
      const { url } = await billing.portal()
      window.location.assign(url)
    } catch (error) {
      setPayError(error instanceof ApiError ? error.message : 'Espace de paiement indisponible pour le moment.')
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
                    ? "Votre clé est prête. Choisissez une offre et enregistrez votre moyen de paiement pour activer votre compte : rien n'est prélevé avant la fin de la période gratuite."
                    : 'Your key is ready. Pick a plan and add your payment method to activate your account: nothing is charged before the free period ends.'}
                </Notice>
              )}
              {subscribed && (
                <Notice role="status" actions={<Button size="sm" iconEnd={<ArrowRight />} loading={paying === 'portal'} pendingLabel={tx.redirect} onClick={openPortal}>{tx.manage}</Button>}>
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
                const isPack = highlight && !showPlus
                const planId = showPlus && highlight ? 'plus' : isPack ? 'pack' : 'pro'
                const hasToggle = !!plan.monthly
                const cur = hasToggle && !proYearly ? plan.monthly! : plan.yearly
                const href = !signupOpen ? startHref(signupOpen) : hasToggle ? `${plan.href}&billing=${proYearly ? 'yearly' : 'monthly'}` : plan.href
                const interval = planId !== 'pro' || proYearly ? 'yearly' : 'monthly'
                const payingThis = paying === `${planId}-${interval}`
                return (
                  <article key={plan.name} className="plan" data-highlight={highlight || undefined}>
                    <div className="plan__head">
                      <div>
                        <h2 className="ui-h2">{plan.name}</h2>
                        <p className="ui-muted">{plan.desc}</p>
                      </div>
                      {plan.badge && <Tag>{plan.badge}</Tag>}
                    </div>
                    {hasToggle && (
                      <Segmented
                        label={lang === 'fr' ? 'Facturation' : 'Billing'}
                        value={proYearly ? 'yearly' : 'monthly'}
                        onChange={v => setProYearly(v === 'yearly')}
                        options={[{ value: 'monthly', label: tx.monthly }, { value: 'yearly', label: tx.yearlyLabel }]}
                      />
                    )}
                    <div className="plan__price">
                      <span className="plan__amount">{cur.price}</span>
                      <span className="ui-muted">{cur.period}</span>
                    </div>
                    <p className="plan__sub ui-muted">{cur.sub}</p>
                    {isPack && (
                      <div className="plan__stock" aria-live="polite">
                        <span>{pack ? (soldOut ? tx.full : tx.left(pack.remaining, pack.total)) : '\u00a0'}</span>
                        <Meter value={pack?.taken ?? 0} max={pack?.total ?? 100} label={tx.reserved} />
                      </div>
                    )}
                    {!subscribed && (
                      <div className="plan__cta">
                        {isPack && soldOut ? (
                          <Button variant="secondary" size="lg" block disabled>{tx.full}</Button>
                        ) : canPay ? (
                          <Button
                            variant={highlight ? 'primary' : 'secondary'}
                            size="lg"
                            block
                            icon={<Lock />}
                            progress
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
                        <p className="plan__reassure">{plan.reassure}<br />{tx.payment}</p>
                      </div>
                    )}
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

        <section id="pourquoi-payant" className="pricing-section">
          <Container>
            <h2 className="ui-h2" style={{ marginBottom: 24 }}>{why.title}</h2>
            <div className="why">
              {why.points.map(point => (
                <div key={point.title}>
                  <h3 className="ui-h3">{point.title}</h3>
                  <p className="ui-muted">{point.text}</p>
                </div>
              ))}
            </div>
          </Container>
        </section>

        <section className="pricing-section" style={{ paddingBottom: 'clamp(72px, 10vw, 120px)' }}>
          <Container>
            <div className="pricing-faq">
              <h2 className="ui-h2">{pt.faqTitle}</h2>
              <Accordion items={faqs} />
            </div>
          </Container>
        </section>
      </main>
      <SiteFooter t={t} />
    </div>
  )
}
