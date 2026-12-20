import './faits-verifies.css'
import Link from 'next/link'
import { ContentShell } from '@/components/content/ContentShell'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'
import { FaqList } from '@/components/pages/FaqList'
import { contentJsonLd, updatedLabel } from '@/lib/content/i18n'
import { FAITS_PATH, FAITS_PUBLISHED, FAITS_UPDATED, FAITS_VERIFIES, type Source } from '@/lib/content/faits-verifies'
import type { Lang } from '@/lib/translations'

function SourceLink({ source, newTab }: { source: Source; newTab: string }) {
  if (source.href.startsWith('/')) return <Link href={source.href}>{source.label}</Link>
  return <a href={source.href} target="_blank" rel="noopener">{source.label}<span className="sr-only">{newTab}</span></a>
}

function Table({ label, head, rows, newTab }: { label: string; head: string[]; rows: [string, string, Source][]; newTab: string }) {
  return (
    <TableScroll label={`${label}${head.join(', ')}`}>
      <table className="facts-table">
        <thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map(([claim, fact, source]) => <tr key={claim}><th scope="row">{claim}</th><td>{fact}</td><td><SourceLink source={source} newTab={newTab} /></td></tr>)}</tbody>
      </table>
    </TableScroll>
  )
}

export function FaitsVerifies({ lang }: { lang: Lang }) {
  const c = FAITS_VERIFIES[lang]
  return (
    <ContentShell breadcrumb={c.breadcrumb} lang={lang}>
      <JsonLd data={contentJsonLd(FAITS_PATH, lang, { title: c.articleTitle, description: c.meta.description, published: FAITS_PUBLISHED, modified: FAITS_UPDATED, breadcrumb: c.breadcrumb, faq: c.faq })} />

      <h1>{c.h1}</h1>
      <p className="lead">{c.lead}</p>
      <p className="updated">{updatedLabel(FAITS_UPDATED, lang)}</p>

      <h2 id="idees-recues">{c.claims.title}</h2>
      <Table label={c.tableLabel} head={c.claims.head} rows={c.claims.rows} newTab={c.newTab} />

      <h2 id="identite">{c.identity.title}</h2>
      {c.identity.body}

      <h2 id="limites">{c.limits.title}</h2>
      {c.limits.body}

      <h2 id="homonymes">{c.namesakes.title}</h2>
      {c.namesakes.body}

      <h2 id="faq">{c.faqSection.title}</h2>
      <FaqList items={c.faq} />

      <h2 id="sources">{c.sources.title}</h2>
      {c.sources.body}
    </ContentShell>
  )
}
