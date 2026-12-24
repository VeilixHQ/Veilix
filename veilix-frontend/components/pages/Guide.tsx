import { Fragment } from 'react'
import type { Metadata } from 'next'
import { ContentShell } from '@/components/content/ContentShell'
import { RelatedGuides } from '@/components/content/RelatedGuides'
import { PageCta } from '@/components/content/PageCta'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'
import { articleJsonLd, pageMetadata } from '@/lib/seo'
import type { Lang } from '@/lib/translations'

export type GuideFaq = { q: string; a: string }
export type GuideSection = { id: string; title: React.ReactNode; body: React.ReactNode }
export type GuideSource = { href: string; rel: string; label: React.ReactNode; by: string }

export type GuideContent = {
  path: string
  metaTitle: string
  title: string
  description: string
  published: string
  updated: string
  breadcrumb: string
  schemaBreadcrumb: string
  heading: React.ReactNode
  intro: React.ReactNode
  updatedLabel: string
  sections: GuideSection[]
  faqTitle: string
  faq: GuideFaq[]
  faqFollow?: React.ReactNode
  sourcesTitle?: string
  sources?: GuideSource[]
}

const TABLE_LABEL: Record<Lang, string> = { fr: 'Tableau\u00a0: ', en: 'Table: ' }

export function GuideTable({ lang, head, rows }: { lang: Lang; head: string[]; rows: string[][] }) {
  return (
    <TableScroll label={`${TABLE_LABEL[lang]}${head.join(', ')}`}>
      <table>
        <thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
      </table>
    </TableScroll>
  )
}

export function guideMetadata(content: GuideContent, lang: Lang): Metadata {
  return pageMetadata({ path: content.path, title: content.metaTitle, description: content.description, lang })
}

export function Guide({ content, lang, tool }: { content: GuideContent; lang: Lang; tool?: React.ReactNode }) {
  const c = content
  return (
    <ContentShell breadcrumb={c.breadcrumb} lang={lang}>
      <JsonLd data={articleJsonLd({ path: c.path, title: c.title, description: c.description, published: c.published, modified: c.updated, breadcrumb: c.schemaBreadcrumb, faq: c.faq, lang })} />

      <h1>{c.heading}</h1>
      {c.intro}
      <p className="updated">{c.updatedLabel}</p>

      {tool}

      {c.sections.map(section => (
        <Fragment key={section.id}>
          <h2 id={section.id}>{section.title}</h2>
          {section.body}
        </Fragment>
      ))}

      <PageCta path={c.path} lang={lang} />

      <h2 id="faq">{c.faqTitle}</h2>
      {c.faq.map(item => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}
      {c.faqFollow}

      {c.sources && (
        <>
          <h2 id="sources">{c.sourcesTitle}</h2>
          <ul>
            {c.sources.map(source => (
              <li key={source.href}><a href={source.href} rel={source.rel}>{source.label}</a>{` (${source.by})`}</li>
            ))}
          </ul>
        </>
      )}

      <RelatedGuides current={c.path} lang={lang} />
    </ContentShell>
  )
}
