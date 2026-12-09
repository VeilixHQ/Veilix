'use client'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { T } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { useLang } from '@/hooks/useLang'

export default function Confidentialite() {
  const [lang, setLang] = useLang()
  const t = T[lang]
  const pt = PT[lang].confidentialite

  return (
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" hideNavLinks />

      <main id="contenu" className="page-wrap doc">
        <div className="doc-head">
          <div className="doc-eyebrow">{pt.kicker}</div>
          <h1 className="ui-h1">{pt.title}</h1>
          <p className="doc-meta">{pt.updated}</p>
        </div>
        <div className="doc-sections">
          {pt.sections.map((section, i) => (
            <div key={i}>
              <h2 className="doc-h2">{section.title}</h2>
              <p className="doc-body">{section.content}</p>
            </div>
          ))}
        </div>
      </main>

      <SiteFooter t={t} />
    </div>
  )
}