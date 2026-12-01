'use client'
import Link from 'next/link'
import { Translations } from '@/lib/translations'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'

export function FinalCTA({ t }: { t: Translations }) {
  const signupOpen = useSignupOpen()
  return (
    <section style={{ padding: '96px 24px', textAlign: 'center', position: 'relative', overflow: 'hidden', background: 'var(--c-060608)' }}>
      <div aria-hidden style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: 700, maxWidth: '100%', height: 400, background: 'radial-gradient(ellipse, rgba(124,58,237,0.09) 0%, transparent 70%)', pointerEvents: 'none' }} />
      <div style={{ maxWidth: 580, margin: '0 auto', position: 'relative' }}>
        <h2 style={{ fontSize: 'clamp(22px, 3.2vw, 40px)', fontWeight: 800, letterSpacing: '-1.5px', marginBottom: 16, lineHeight: 1.2 }}>{t.ctaTitle}</h2>
        <p style={{ fontSize: 15, color: 'var(--c-94a3b8)', marginBottom: 28, lineHeight: 1.7 }}>{signupOpen ? t.ctaSub : t.waitlist.sub}</p>
        <Link href={startHref(signupOpen)} style={{ padding: '13px 28px', borderRadius: 9, fontSize: 14, fontWeight: 600, color: '#fff', background: '#7c3aed', textDecoration: 'none', display: 'inline-block' }}>{signupOpen ? t.ctaBtn : t.waitlist.cta}</Link>
        {signupOpen && <p style={{ fontSize: 12.5, color: 'var(--c-94a3b8)', marginTop: 14 }}>{t.trialNote}</p>}
        <p style={{ fontSize: 13, color: 'var(--c-94a3b8)', marginTop: 36 }}>
          {t.storyLine}{' '}
          <Link href="/a-propos" style={{ color: 'var(--c-a78bfa)', fontWeight: 600 }}>{t.storyLink}</Link>
        </p>
      </div>
    </section>
  )
}
