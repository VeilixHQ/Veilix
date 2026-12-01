'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Button } from '@/components/Button'
import { T, Lang } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { ApiError, BillingInterval, BillingPlan, PackAvailability, billing, checkAuth, getPackAvailability } from '@/lib/api'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { FAQS } from '@/lib/pricing-faq'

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
        '100 alias actifs',
        `Réponse depuis l'alias`,
        'Pièces jointes',
        'Tags personnalisés',
        '3 boîtes de destination',
        `Blocage d'expéditeurs`,
        'Statistiques de spam bloqué',
      ],
      cta: 'Essayer 14 jours',
      href: '/access?plan=pro',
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
        `Domaines personnalisés (jusqu'à 3) : bientôt disponibles`,
        'Alerte de fuite en temps réel',
        `API et clés d'accès`,
        'Chiffrement PGP',
        '10 boîtes de destination',
        'Catch-all : bientôt disponible',
        'Support prioritaire sous 24 h',
        'Accès anticipé aux nouveautés',
        "Prix garanti tant que l'abonnement est actif",
      ],
      cta: 'Réserver mon pack dès maintenant',
      href: '/access?plan=pack',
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
        '100 active aliases',
        'Reply from the alias',
        'Attachments',
        'Custom tags',
        '3 destination mailboxes',
        'Sender blocking',
        'Blocked spam statistics',
      ],
      cta: 'Try 14 days',
      href: '/access?plan=pro',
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
        'Custom domains (up to 3): coming soon',
        'Real-time breach alerts',
        'API and access keys',
        'PGP encryption',
        '10 destination mailboxes',
        'Catch-all: coming soon',
        'Priority support within 24 h',
        'Early access to new features',
        'Price locked while subscribed',
      ],
      cta: 'Reserve my pack now',
      href: '/access?plan=pack',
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
    buyCredits: (amount: string, price: string) => `Acheter ${amount} pour ${price}`,
    creditsSoonTitle: (amount: string, price: string) => `${amount} pour ${price}`,
    creditsSoonText: "L'achat de crédits à l'unité n'est pas encore disponible : il ouvrira après le lancement, et nous l'annoncerons. En attendant, les offres Pro et Pack de lancement couvrent tous les usages, avec 14 jours d'essai gratuit.",
    close: 'Compris',
  },
  en: {
    left: (n: number, total: number) => `${n} of ${total} packs left`,
    full: 'Sold out',
    reserved: 'Launch packs already reserved',
    monthly: 'Monthly',
    yearlyLabel: 'Yearly',
    payment: 'VAT included • Payment method required',
    buyCredits: (amount: string, price: string) => `Buy ${amount} for ${price}`,
    creditsSoonTitle: (amount: string, price: string) => `${amount} for ${price}`,
    creditsSoonText: 'Buying single credits is not available yet: it will open after launch, and we will announce it. Until then, the Pro and Launch Pack plans cover every use, with a 14-day free trial.',
    close: 'Got it',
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
  const [lang, setLang] = useState<Lang>('fr')
  const [proYearly, setProYearly] = useState(true)
  const [creditPack, setCreditPack] = useState<{ amount: string; price: string } | null>(null)
  const t = T[lang]
  const pt = PT[lang].pricing
  const plans = (PLANS as Record<string, PlanData[]>)[lang] ?? PLANS.fr
  const tx = (TEXT as Record<string, typeof TEXT.fr>)[lang] ?? TEXT.fr
  const faqs = (FAQS as Record<string, { q: string; a: string }[]>)[lang] ?? FAQS.fr
  const why = (WHY as Record<string, typeof WHY.fr>)[lang] ?? WHY.fr
  const [pack, setPack] = useState<PackAvailability | null>(null)
  const [canPay, setCanPay] = useState(false)
  const [paymentRequired, setPaymentRequired] = useState(false)
  const [paying, setPaying] = useState<string | null>(null)
  const [payError, setPayError] = useState('')

  useEffect(() => {
    let active = true
    checkAuth()
      .then(signedIn => (signedIn ? billing.status() : null))
      .then(status => {
        if (!active || !status) return
        setCanPay(status.open)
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
    <div style={{ minHeight: '100vh', background: 'var(--c-060608)', color: 'var(--c-f1f5f9)', fontFamily: 'inherit' }}>
      <style>{`
        .plan-card{transition:transform .25s, border-color .2s}
        .plan-card:hover{transform:translateY(-4px)}
        @media(max-width:860px){ .plans-grid{grid-template-columns:1fr!important} .credits-row{flex-direction:column!important} }
        .credit-pack:hover, .credit-pack:focus-visible { border-color: rgba(var(--accent-rgb),0.45)!important; background: rgba(var(--accent-rgb),0.08)!important; outline: none }
      `}</style>

      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" />

      <section style={{ padding: '140px 24px 64px', textAlign: 'center', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: '-100px', left: '50%', transform: 'translateX(-50%)', width: 800, height: 500, background: 'radial-gradient(ellipse at 50% 0%, rgba(var(--accent-rgb),0.12) 0%, transparent 65%)', pointerEvents: 'none' }} />
        <div style={{ position: 'relative', zIndex: 1, animation: 'fadeUp 0.6s ease' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--c-a78bfa)', textTransform: 'uppercase', letterSpacing: '1.2px', marginBottom: 14 }}>{pt.kicker}</div>
          <h1 style={{ fontSize: 'clamp(28px, 4.5vw, 48px)', fontWeight: 900, letterSpacing: '-2px', lineHeight: 1.08, marginBottom: 16 }}>{pt.title}</h1>
          <p style={{ fontSize: 15, color: 'var(--c-64748b)', maxWidth: 420, margin: '0 auto', lineHeight: 1.7, whiteSpace: 'pre-line' }}>{pt.subtitle}</p>
          {paymentRequired && canPay && (
            <p role="status" style={{ maxWidth: 520, margin: '24px auto 0', padding: '12px 16px', borderRadius: 10, background: 'rgba(var(--accent-rgb),0.08)', border: '1px solid rgba(var(--accent-rgb),0.25)', fontSize: 13.5, color: 'var(--c-cbd5e1)', lineHeight: 1.6 }}>
              {lang === 'fr'
                ? "Votre clé est prête. Choisissez une offre et enregistrez votre moyen de paiement pour activer votre compte : rien n'est prélevé avant la fin de la période gratuite."
                : 'Your key is ready. Pick a plan and add your payment method to activate your account: nothing is charged before the free period ends.'}
            </p>
          )}
          {payError && <p role="alert" style={{ marginTop: 16, fontSize: 13, color: 'var(--c-f87171)' }}>{payError}</p>}
        </div>
      </section>

      <section style={{ padding: '0 24px 96px' }}>
        <div className="plans-grid" style={{ maxWidth: 760, margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 20 }}>
          {plans.map((plan, i) => {
            const highlight = !!plan.highlight
            const isPack = highlight
            const hasToggle = !!plan.monthly
            const cur = hasToggle && !proYearly ? plan.monthly! : plan.yearly
            const href = !signupOpen ? startHref(signupOpen) : hasToggle ? `${plan.href}&billing=${proYearly ? 'yearly' : 'monthly'}` : plan.href

            return (
              <div key={i} className="plan-card" style={{ position: 'relative', background: highlight ? 'linear-gradient(180deg, rgba(var(--accent-rgb),0.08), rgba(var(--accent-rgb),0.02))' : 'var(--c-0d0d10)', border: highlight ? '1px solid rgba(var(--accent-rgb),0.35)' : '1px solid rgba(var(--ink-rgb),0.07)', borderRadius: 16, padding: '32px 26px', display: 'flex', flexDirection: 'column' }}>

                {plan.badge && (
                  <div style={{ position: 'absolute', top: -14, left: 26, padding: '5px 14px', borderRadius: 100, fontSize: 12, fontWeight: 700, color: '#fff', background: 'var(--ink)', boxShadow: '0 4px 12px rgba(var(--accent-rgb),0.3)' }}>
                    {plan.badge}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, height: 32 }}>
                  <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.3px' }}>{plan.name}</div>
                    {hasToggle && (
                      <div role="group" aria-label="Facturation" style={{ display: 'flex', padding: 3, borderRadius: 100, background: 'rgba(var(--ink-rgb),0.05)', border: '1px solid rgba(var(--ink-rgb),0.08)' }}>
                        <button
                          type="button"
                          aria-pressed={!proYearly}
                          onClick={() => setProYearly(false)}
                          style={{ padding: '5px 11px', borderRadius: 100, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', color: !proYearly ? '#fff' : 'var(--c-64748b)', background: !proYearly ? 'rgba(var(--accent-rgb),0.35)' : 'transparent', transition: 'background .2s, color .2s' }}
                        >
                          {tx.monthly}
                        </button>
                        <button
                          type="button"
                          aria-pressed={proYearly}
                          onClick={() => setProYearly(true)}
                          style={{ padding: '5px 11px', borderRadius: 100, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', color: proYearly ? '#fff' : 'var(--c-64748b)', background: proYearly ? 'rgba(var(--accent-rgb),0.35)' : 'transparent', transition: 'background .2s, color .2s' }}
                        >
                          {tx.yearlyLabel}
                        </button>
                      </div>
                    )}
                </div>

                <div style={{ fontSize: 12.5, color: 'var(--c-64748b)', lineHeight: 1.5, minHeight: 38, marginTop: 6 }}>{plan.desc}</div>

                <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginTop: 16, height: 44 }}>
                  <span style={{ fontSize: 36, fontWeight: 900, letterSpacing: '-1.5px', fontVariantNumeric: 'tabular-nums' }}>{cur.price}</span>
                  <span style={{ fontSize: 13, color: 'var(--c-64748b)', fontWeight: 500 }}>{cur.period}</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--c-64748b)', minHeight: 18, marginTop: 4 }}>{cur.sub}</div>

                <div style={{ height: 44, marginTop: 18 }} aria-live="polite">
                  {isPack && (
                    <>
                      <div style={{ fontSize: 12, color: 'var(--c-94a3b8)', marginBottom: 6, minHeight: 18 }}>{pack ? (soldOut ? tx.full : tx.left(pack.remaining, pack.total)) : '\u00a0'}</div>
                      <div role="progressbar" aria-valuemin={0} aria-valuemax={pack?.total ?? 100} aria-valuenow={pack?.taken ?? 0} aria-label={tx.reserved} style={{ height: 5, borderRadius: 100, background: 'rgba(var(--ink-rgb),0.08)', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: pack ? `${(pack.taken / pack.total) * 100}%` : '0%', borderRadius: 100, background: 'var(--ink)', transition: 'width .8s ease' }} />
                      </div>
                    </>
                  )}
                </div>

                <div style={{ height: 1, background: 'rgba(var(--ink-rgb),0.06)', margin: '6px 0 20px' }} />

                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-e2e8f0)', minHeight: 20, marginBottom: 14 }}>{plan.lead}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 28, flex: 1 }}>
                  {plan.features.map((f, fi) => (
                    <div key={fi} style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: highlight ? 'var(--c-a78bfa)' : 'var(--c-4ade80)', flexShrink: 0, marginTop: 3 }}><polyline points="20 6 9 17 4 12" /></svg>
                      <span style={{ fontSize: 13, color: 'var(--c-94a3b8)', lineHeight: 1.5 }}>{f}</span>
                    </div>
                  ))}
                </div>

                <div style={{ marginTop: 'auto' }}>
                  {isPack && soldOut ? (
                    <Button variant="secondary" size="md" disabled style={{ width: '100%', cursor: 'not-allowed' }}>{tx.full}</Button>
                  ) : (
                    canPay ? (
                      <Button
                        variant={highlight ? 'primary' : 'secondary'}
                        size="md"
                        style={{ width: '100%' }}
                        loading={paying === `${isPack ? 'pack' : 'pro'}-${isPack || proYearly ? 'yearly' : 'monthly'}`}
                        disabled={paying !== null}
                        onClick={() => startCheckout(isPack ? 'pack' : 'pro', isPack || proYearly ? 'yearly' : 'monthly')}
                      >
                        {plan.cta}
                      </Button>
                    ) : (
                      <Link href={href} style={{ textDecoration: 'none' }}>
                        <Button variant={highlight ? 'primary' : 'secondary'} size="md" style={{ width: '100%' }}>{signupOpen ? plan.cta : t.waitlist.cta}</Button>
                      </Link>
                    )
                  )}

                  <div style={{ marginTop: 14, textAlign: 'center', fontSize: 12, lineHeight: 1.6, color: 'var(--c-64748b)' }}>
                    <div>{plan.reassure}</div>
                    <div style={{ fontSize: 11, opacity: 0.8 }}>{tx.payment}</div>
                  </div>
                </div>

              </div>
            )
          })}
        </div>
      </section>

      <section id="credits" style={{ padding: '0 24px 96px', scrollMarginTop: 96 }}>
        <div style={{ maxWidth: 1000, margin: '0 auto', background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink-rgb),0.06)', borderRadius: 16, padding: '36px 32px' }}>
          <div className="credits-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 32, flexWrap: 'wrap' }}>
            <div style={{ maxWidth: 380 }}>
              <h3 style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.4px', marginBottom: 8 }}>{pt.creditsTitle}</h3>
              <p style={{ fontSize: 13, color: 'var(--c-64748b)', lineHeight: 1.7 }}>{pt.creditsDesc}</p>
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {pt.creditsPacks.map((pack, i) => (
                <button
                  key={i}
                  type="button"
                  className="credit-pack"
                  onClick={() => setCreditPack(pack)}
                  aria-label={tx.buyCredits(pack.amount, pack.price)}
                  style={{ textAlign: 'center', padding: '14px 18px', borderRadius: 10, background: 'rgba(var(--ink-rgb),0.02)', border: '1px solid rgba(var(--ink-rgb),0.06)', minWidth: 100, cursor: 'pointer', color: 'inherit', fontFamily: 'inherit', transition: 'border-color .15s, background .15s' }}
                >
                  <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 2 }}>{pack.price}</div>
                  <div style={{ fontSize: 11, color: 'var(--c-475569)' }}>{pack.amount}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="pourquoi-payant" style={{ padding: '0 24px 96px' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto' }}>
          <h2 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.6px', marginBottom: 24, textAlign: 'center' }}>{why.title}</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            {why.points.map(point => (
              <div key={point.title} style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink-rgb),0.06)', borderRadius: 14, padding: '20px 22px' }}>
                <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>{point.title}</h3>
                <p style={{ fontSize: 13, color: 'var(--c-94a3b8)', lineHeight: 1.7 }}>{point.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section style={{ padding: '0 24px 96px' }}>
        <div style={{ maxWidth: 720, margin: '0 auto' }}>
          <h2 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.6px', marginBottom: 32, textAlign: 'center' }}>{pt.faqTitle}</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {faqs.map((faq, i) => <PricingFAQItem key={i} q={faq.q} a={faq.a} />)}
          </div>
        </div>
      </section>

      {creditPack && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="credits-soon-title"
          onClick={() => setCreditPack(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', zIndex: 250, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--accent-rgb),0.3)', borderRadius: 16, padding: 28, width: '100%', maxWidth: 420, textAlign: 'center' }}
          >
            <h3 id="credits-soon-title" style={{ fontSize: 18, fontWeight: 800, marginBottom: 10 }}>{tx.creditsSoonTitle(creditPack.amount, creditPack.price)}</h3>
            <p style={{ fontSize: 13, color: 'var(--c-94a3b8)', lineHeight: 1.7, marginBottom: 22 }}>{tx.creditsSoonText}</p>
            <Button variant="primary" size="md" onClick={() => setCreditPack(null)} style={{ width: '100%' }} autoFocus>{tx.close}</Button>
          </div>
        </div>
      )}

      <SiteFooter t={t} />
    </div>
  )
}

function PricingFAQItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div style={{ background: 'var(--c-0d0d10)', border: `1px solid ${open ? 'rgba(var(--accent-rgb),0.3)' : 'rgba(var(--ink-rgb),0.06)'}`, borderRadius: 12, overflow: 'hidden', transition: 'border-color 0.2s' }}>
      <button onClick={() => setOpen(o => !o)} style={{ width: '100%', padding: '16px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-e2e8f0)' }}>{q}</span>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0, marginLeft: 12, transition: 'transform 0.2s', transform: open ? 'rotate(45deg)' : 'rotate(0)' }}><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
      </button>
      <div hidden={!open} style={{ padding: '0 18px 16px', fontSize: 13, color: 'var(--c-64748b)', lineHeight: 1.7, whiteSpace: 'pre-line' }}>{a}</div>
    </div>
  )
}