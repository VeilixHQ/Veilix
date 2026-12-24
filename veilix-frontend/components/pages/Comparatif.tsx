import { Fragment } from 'react'
import { ContentShell } from '@/components/content/ContentShell'
import { RelatedGuides } from '@/components/content/RelatedGuides'
import { PageCta } from '@/components/content/PageCta'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'
import { FaqList } from '@/components/pages/FaqList'
import { contentJsonLd, updatedLabel } from '@/lib/content/i18n'
import { COMPARATIF, COMPARATIF_PATH, COMPARATIF_PUBLISHED, COMPARATIF_UPDATED, type Cell } from '@/lib/content/comparatif'
import type { Lang } from '@/lib/translations'

function Table({ label, head, rows }: { label: string; head: string[]; rows: Cell[][] }) {
  return (
    <TableScroll label={`${label}${head.join(', ')}`}>
      <table className="compare-table compare-table--wide">
        <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={i === 1 ? 'compare-table__ours' : undefined}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={String(r[0])}>
              {r.map((c, i) => {
                const content = typeof c === 'string' ? c : <>{c.text}<span className="compare-table__plan">{c.plan}</span></>
                return i === 0
                  ? <th key={i} scope="row">{content}</th>
                  : <td key={i} className={i === 1 ? 'compare-table__ours' : undefined}>{content}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}

export function Comparatif({ lang }: { lang: Lang }) {
  const c = COMPARATIF[lang]
  return (
    <ContentShell breadcrumb={c.breadcrumb} lang={lang}>
      <JsonLd data={contentJsonLd(COMPARATIF_PATH, lang, { title: c.articleTitle, description: c.meta.description, published: COMPARATIF_PUBLISHED, modified: COMPARATIF_UPDATED, breadcrumb: c.ldBreadcrumb, faq: c.faq })} />

      <h1>{c.h1}</h1>
      <p className="lead">{c.lead}</p>
      <p>{c.intro}</p>
      <p className="updated">{updatedLabel(COMPARATIF_UPDATED, lang)}</p>
      <p>{c.factsPointer}</p>

      <h2 id="tableau">{c.table.title}</h2>
      <Table label={c.tableLabel} head={c.table.head} rows={c.table.rows} />
      <p className="content-small">{c.table.note}</p>

      {c.sections.map(section => (
        <Fragment key={section.id}>
          <h2 id={section.id}>{section.title}</h2>
          {section.body}
        </Fragment>
      ))}

      <h2 id="verdict">{c.verdict.title}</h2>
      {c.verdict.intro}
      <TableScroll label={c.verdict.label}>
        <table className="compare-table compare-table--narrow">
          <thead><tr>{c.verdict.head.map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {c.verdict.rows.map(([criterion, ours, others]) => <tr key={criterion}><td>{criterion}</td><td className="compare-table__yes">{ours}</td><td>{others}</td></tr>)}
          </tbody>
        </table>
      </TableScroll>
      {c.verdict.body}

      <PageCta path={COMPARATIF_PATH} lang={lang} />

      <h2 id="faq">{c.faqSection.title}</h2>
      <FaqList items={c.faq} />

      <h2 id="sources">{c.sources.title}</h2>
      {c.sources.body}

      <RelatedGuides current={COMPARATIF_PATH} lang={lang} />
    </ContentShell>
  )
}
