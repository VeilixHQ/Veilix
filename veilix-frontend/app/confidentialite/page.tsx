'use client'
import { useState } from 'react'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { T, Lang } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'

export default function Confidentialite() {
  const [lang, setLang] = useState<Lang>('fr')
  const t = T[lang]
  const pt = PT[lang].confidentialite

  return (
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" hideNavLinks />

      <div id="contenu" className="page-wrap" style={{ maxWidth: 720 }}>
        <div style={{ marginBottom: 48 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink-2)', marginBottom: 12 }}>{pt.kicker}</div>
          <h1 className="ui-h1" style={{ marginBottom: 16 }}>{pt.title}</h1>
          <p style={{ fontSize: 13, color: 'var(--c-475569)' }}>{pt.updated}</p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>
          {pt.sections.map((section, i) => (
            <div key={i}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--c-e2e8f0)', marginBottom: 12, letterSpacing: '-0.2px' }}>{section.title}</h2>
              <p style={{ fontSize: 14, color: 'var(--c-64748b)', lineHeight: 1.8 }}>{section.content}</p>
            </div>
          ))}
        </div>
      </div>

      <SiteFooter t={t} />
    </div>
  )
}