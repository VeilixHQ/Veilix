'use client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ArrowRight, CalendarCheck, Check, CircleX, Lock, RotateCcw } from 'lucide-react'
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

type Price = { price: string; period: string; sub: string; was?: string; wasLabel?: string }

type PlanData = {
  name: string
  badge?: string
  desc?: string
  lead?: string
  monthly?: Price
  yearly: Price
  charge: { monthly?: string; yearly: string }
  contrast?: string
  features: string[]
  cta: string
  href: string
  reassure: string
  highlight?: boolean
  planned?: string
}

const SCARCITY_MIN_TAKEN = 20
const TRIAL_DAYS = 14

const subscribeNever = () => () => {}

const trialEndLabel = (lang: string) => {
  const day = new Date()
  day.setHours(0, 0, 0, 0)
  day.setDate(day.getDate() + TRIAL_DAYS)
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(day)
}

const PLANS: Record<'fr' | 'en', PlanData[]> = {
  fr: [
    {
      name: 'Pro',
      desc: 'L’essentiel pour protéger votre boîte mail.',
      lead: 'Inclus :',
      monthly: { price: '4,50 €', period: '/ mois', sub: 'Passez à l’annuel : 36 € / an, 18 € économisés' },
      yearly: { price: '36 €', period: '/ an', sub: 'soit 3 € / mois, moins de 10 centimes par jour', was: '54 €', wasLabel: 'au lieu de 54 € en formule mensuelle' },
      charge: { monthly: '4,50 €', yearly: '36 €' },
      features: [
        '100 alias actifs (les alias désactivés ne comptent pas)',
        '3 boîtes de réception',
        "Réponse depuis l'alias, pièces jointes incluses",
        "Blocage et désactivation en un clic depuis l'e-mail",
      ],
      cta: 'Commencer mes 14 jours gratuits',
      href: '/access?mode=new&plan=pro',
      reassure: 'Résiliable à tout moment, en ligne',
    },
    {
      name: 'Pack de lancement',
      badge: 'Offre de lancement',
      desc: 'Offre limitée à 100 exemplaires.',
      lead: 'Tout le plan Pro, plus :',
      yearly: { price: '49 €', period: '/ an', sub: 'soit 4,08 € / mois, moins de 14 centimes par jour' },
      charge: { yearly: '49 €' },
      contrast: '13 € de plus par an que le Pro, soit 1,08 € par mois, pour tout ce qui suit.',
      features: [
        'Alias illimités',
        '10 boîtes de réception',
        'Chiffrement PGP des e-mails transférés',
        "API et clés d'accès",
        'Signalement des expéditeurs inhabituels',
        'Réponse prioritaire au support',
        "Domaines personnalisés (jusqu'à 3) et catch-all",
        "Prix garanti tant que l'abonnement est actif",
      ],
      cta: 'Réserver mon pack',
      href: '/access?mode=new&plan=pack',
      reassure: 'Prix bloqué à 49 € tant que l’abonnement est actif',
      highlight: true,
    },
  ],
  en: [
    {
      name: 'Pro',
      desc: 'Essential privacy for your daily emails.',
      lead: 'Included:',
      monthly: { price: '€4.50', period: '/ month', sub: 'Switch to yearly: €36 / year, save €18' },
      yearly: { price: '€36', period: '/ year', sub: 'that is €3 / month, under 10 cents a day', was: '€54', wasLabel: 'instead of €54 on monthly billing' },
      charge: { monthly: '€4.50', yearly: '€36' },
      features: [
        '100 active aliases (disabled aliases do not count)',
        '3 inboxes',
        'Reply from the alias, attachments included',
        'One-click blocking and switch-off from the email',
      ],
      cta: 'Start my 14 free days',
      href: '/access?mode=new&plan=pro',
      reassure: 'Cancel online at any time',
    },
    {
      name: 'Launch pack',
      badge: 'Launch offer',
      desc: 'Limited to 100 copies.',
      lead: 'Everything in Pro, plus:',
      yearly: { price: '€49', period: '/ year', sub: 'that is €4.08 / month, under 14 cents a day' },
      charge: { yearly: '€49' },
      contrast: '€13 more per year than Pro, that is €1.08 a month, for everything below.',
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
      reassure: 'Price locked at €49 while subscribed',
      highlight: true,
    },
  ],
}

const TEXT = {
  fr: {
    left: (n: number, total: number) => `${n} packs restants sur ${total}`,
    once: 'Après le 100e pack, l’offre ne sera plus proposée.',
    full: 'Complet',
    reserved: 'Packs de lancement déjà réservés',
    monthly: 'Mensuel',
    yearlyLabel: 'Annuel',
    saving: '−33 %',
    today: '0 € aujourd’hui.',
    firstCharge: (amount: string, date: string) => `Premier prélèvement de ${amount} le ${date}, sauf résiliation avant.`,
    noCharge: 'Rien n’est prélevé avant la fin de la période gratuite.',
    payment: 'Prix TTC, TVA non applicable (art. 293 B du CGI). Moyen de paiement requis',
    redirect: 'Redirection sécurisée vers Stripe…',
    subscribed: 'Vous avez déjà un abonnement. Changement d’offre, factures et résiliation se font depuis votre espace Stripe.',
    manage: 'Gérer mon abonnement',
  },
  en: {
    left: (n: number, total: number) => `${n} of ${total} packs left`,
    once: 'Once the 100th pack is gone, the offer will not come back.',
    full: 'Sold out',
    reserved: 'Launch packs already reserved',
    monthly: 'Monthly',
    yearlyLabel: 'Yearly',
    saving: '−33%',
    today: '€0 today.',
    firstCharge: (amount: string, date: string) => `First charge of ${amount} on ${date}, unless you cancel before.`,
    noCharge: 'Nothing is charged before the free period ends.',
    payment: 'Final prices, VAT not applicable (art. 293 B of the French Tax Code). Payment method required',
    redirect: 'Secure redirect to Stripe…',
    subscribed: 'You already have a subscription. Plan changes, invoices and cancellation are handled in your Stripe space.',
    manage: 'Manage my subscription',
  },
}

const SAFETY: Record<'fr' | 'en', { label: string; items: { icon: typeof CalendarCheck; title: string; text: string }[] }> = {
  fr: {
    label: 'Vos garanties',
    items: [
      { icon: CalendarCheck, title: '0 € pendant 14 jours', text: 'Aucun prélèvement avant la fin de l’essai.' },
      { icon: RotateCcw, title: 'Remboursé sans justification', text: 'Jusqu’à 14 jours après le premier paiement, sur simple e-mail.' },
      { icon: CircleX, title: 'Résiliable en ligne', text: 'En quelques clics depuis vos paramètres, sans appel ni formulaire.' },
      { icon: Lock, title: 'Paiement par Stripe', text: 'Veilix ne voit jamais votre carte ni votre e-mail de facturation.' },
    ],
  },
  en: {
    label: 'Your guarantees',
    items: [
      { icon: CalendarCheck, title: '€0 for 14 days', text: 'Nothing is charged before the trial ends.' },
      { icon: RotateCcw, title: 'Refunded, no questions asked', text: 'Up to 14 days after the first payment, by simple email.' },
      { icon: CircleX, title: 'Cancel online', text: 'A few clicks from your settings, no call, no form.' },
      { icon: Lock, title: 'Payment by Stripe', text: 'Veilix never sees your card or your billing email.' },
    ],
  },
}

const COMPARE: Record<'fr' | 'en', { title: string; lead: string; caption: string; cols: [string, string, string]; rows: [string, string, string][] }> = {
  fr: {
    title: 'Ce que coûte une adresse donnée partout',
    lead: 'Une adresse gratuite ne coûte rien le jour où vous la donnez. Le prix arrive plus tard, et une adresse divulguée ne se reprend pas. Un alias, si.',
    caption: 'Comparaison entre une adresse personnelle donnée partout et un alias Veilix par site',
    cols: ['Situation', 'Votre adresse personnelle', 'Un alias Veilix par site'],
    rows: [
      ['Un site que vous utilisez est piraté', 'Votre adresse circule pour de bon : spam et hameçonnage ciblés pendant des années.', 'Vous désactivez l’alias. Votre vraie adresse n’a jamais été exposée.'],
      ['Votre adresse est revendue', 'Impossible de savoir qui l’a laissée partir.', 'L’alias qui reçoit le spam vous dit quel site l’a cédé.'],
      ['Une newsletter ne vous lâche plus', 'Désinscriptions et filtres, un expéditeur à la fois.', 'Un clic depuis l’e-mail coupe l’expéditeur.'],
      ['Les sites recoupent leurs fichiers', 'Une même adresse relie tous vos comptes à un seul profil.', 'Une adresse différente par site, rien à recouper.'],
      ['Vous voulez changer d’adresse', 'Il faut prévenir tous vos contacts et tous vos comptes.', 'Votre boîte de réception change, vos alias restent.'],
    ],
  },
  en: {
    title: 'What an address given everywhere really costs',
    lead: 'A free address costs nothing the day you give it out. The bill comes later, and a leaked address cannot be taken back. An alias can.',
    caption: 'Comparison between a personal address given everywhere and one Veilix alias per site',
    cols: ['Situation', 'Your personal address', 'One Veilix alias per site'],
    rows: [
      ['A site you use gets breached', 'Your address is out for good: targeted spam and phishing for years.', 'You switch the alias off. Your real address was never exposed.'],
      ['Your address gets sold', 'No way to know who let it go.', 'The alias receiving spam tells you which site gave it away.'],
      ['A newsletter will not let go', 'Unsubscribe links and filters, one sender at a time.', 'One click from the email cuts the sender off.'],
      ['Sites cross-match their lists', 'One address ties all your accounts to a single profile.', 'A different address per site, nothing to match.'],
      ['You want to change address', 'You must notify every contact and every account.', 'Your inbox changes, your aliases stay.'],
    ],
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
  const plans = (PLANS as Record<string, PlanData[]>)[lang] ?? PLANS.fr
  const tx = (TEXT as Record<string, typeof TEXT.fr>)[lang] ?? TEXT.fr
  const faqs = (FAQS as Record<string, { q: string; a: string }[]>)[lang] ?? FAQS.fr
  const why = (WHY as Record<string, typeof WHY.fr>)[lang] ?? WHY.fr
  const safety = (SAFETY as Record<string, typeof SAFETY.fr>)[lang] ?? SAFETY.fr
  const compare = (COMPARE as Record<string, typeof COMPARE.fr>)[lang] ?? COMPARE.fr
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
  const showStock = pack !== null && (soldOut || pack.taken >= SCARCITY_MIN_TAKEN)

  const chargeDate = useSyncExternalStore(subscribeNever, () => trialEndLabel(lang), () => '')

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
                        options={[{ value: 'monthly', label: tx.monthly }, { value: 'yearly', label: <>{tx.yearlyLabel}<span className="plan__saving">{tx.saving}</span></> }]}
                      />
                    )}
                    <div className="plan__price">
                      {cur.was && <s className="plan__was" aria-label={cur.wasLabel}>{cur.was}</s>}
                      <span className="plan__amount">{cur.price}</span>
                      <span className="ui-muted">{cur.period}</span>
                    </div>
                    <p className="plan__sub ui-muted">{cur.sub}</p>
                    {plan.contrast && <p className="plan__contrast">{plan.contrast}</p>}
                    {isPack && (
                      <div className="plan__stock" aria-live="polite">
                        {showStock && pack ? (
                          <>
                            <span>{soldOut ? tx.full : tx.left(pack.remaining, pack.total)}</span>
                            <Meter value={pack.taken} max={pack.total} label={tx.reserved} />
                          </>
                        ) : (
                          <span>{tx.once}</span>
                        )}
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
                        <p className="plan__reassure">
                          <strong>{tx.today}</strong> {!canPay && chargeDate ? tx.firstCharge(hasToggle && !proYearly ? plan.charge.monthly ?? plan.charge.yearly : plan.charge.yearly, chargeDate) : tx.noCharge}
                          <br />{plan.reassure}
                          <br />{tx.payment}
                        </p>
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
          </Container>
        </section>

        <section id="valeur" className="pricing-section">
          <Container>
            <div className="compare-head">
              <h2 className="ui-h2">{compare.title}</h2>
              <p className="ui-lead">{compare.lead}</p>
            </div>
            <table className="compare">
              <caption className="sr-only">{compare.caption}</caption>
              <thead>
                <tr>
                  {compare.cols.map(col => <th key={col} scope="col">{col}</th>)}
                </tr>
              </thead>
              <tbody>
                {compare.rows.map(([situation, without, withAlias]) => (
                  <tr key={situation}>
                    <th scope="row">{situation}</th>
                    <td data-label={compare.cols[1]}>{without}</td>
                    <td data-label={compare.cols[2]} className="compare__good"><span className="compare__cell"><Check aria-hidden />{withAlias}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Container>
        </section>

        <section id="pourquoi-payant" className="pricing-section">
          <Container>
            <h2 className="ui-h2 pricing-why__title">{why.title}</h2>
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

        <section className="pricing-section pricing-section--last">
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
