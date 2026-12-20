'use client'
import { ContentShell } from '@/components/content/ContentShell'
import { PT } from '@/lib/translations-pages'
import { useLang } from '@/hooks/useLang'

export default function Confidentialite() {
  const [lang, setLang] = useLang()
  const pt = PT[lang].confidentialite

  return (
    <ContentShell breadcrumb={pt.title} lang={lang} setLang={setLang} article={false}>
        <div className="doc-head">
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
      </ContentShell>
  )
}