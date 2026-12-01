'use client'
import Link from 'next/link'
import { FadeInSection } from './Utils'
import { Translations } from '@/lib/translations'

export function PricingTeaser({ t }: { t: Translations }) {
  return (
    <section aria-labelledby="home-pricing" style={{ padding: '96px 24px', background: 'var(--c-060608)', borderTop: '1px solid rgba(var(--ink),0.06)' }}>
      <div style={{ maxWidth: 860, margin: '0 auto' }}>
        <FadeInSection>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--c-a78bfa)', textTransform: 'uppercase', letterSpacing: '1.2px', marginBottom: 12, textAlign: 'center' }}>{t.pricingKicker}</div>
          <h2 id="home-pricing" style={{ fontSize: 'clamp(24px, 3.2vw, 36px)', fontWeight: 800, letterSpacing: '-1.2px', marginBottom: 36, lineHeight: 1.15, textAlign: 'center' }}>{t.pricingTitle}</h2>
        </FadeInSection>
        <div className="grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {t.pricingPlans.map(plan => (
            <div key={plan.name} style={{ padding: 24, borderRadius: 14, border: '1px solid rgba(var(--ink),0.08)', background: 'var(--c-0d0d10)' }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--c-e2e8f0)', marginBottom: 10 }}>{plan.name}</div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-1px' }}>{plan.price}</span>
                <span style={{ fontSize: 13, color: 'var(--c-94a3b8)' }}>{plan.period}</span>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--c-64748b)', marginBottom: 14 }}>{plan.detail}</div>
              <div style={{ fontSize: 13.5, color: 'var(--c-cbd5e1)' }}>{plan.points}</div>
            </div>
          ))}
        </div>
        <p style={{ textAlign: 'center', marginTop: 24, fontSize: 13, color: 'var(--c-94a3b8)', lineHeight: 1.7 }}>
          {t.trialNote}
          <br />
          <Link href="/pricing" style={{ display: 'inline-block', marginTop: 10, fontSize: 14, fontWeight: 600, color: 'var(--c-a78bfa)' }}>{t.pricingLink}</Link>
        </p>
      </div>
    </section>
  )
}
