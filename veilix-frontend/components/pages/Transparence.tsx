import { ContentShell } from '@/components/content/ContentShell'
import { PageCta } from '@/components/content/PageCta'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'
import { FaqList } from '@/components/pages/FaqList'
import { contentJsonLd, updatedLabel } from '@/lib/content/i18n'
import { TRANSPARENCE, TRANSPARENCE_PATH, TRANSPARENCE_UPDATED } from '@/lib/content/transparence'
import type { Lang } from '@/lib/translations'

function Table({ label, head, rows }: { label: string; head: string[]; rows: string[][] }) {
  return (
    <TableScroll label={`${label}${head.join(', ')}`}>
      <table>
        <thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
      </table>
    </TableScroll>
  )
}

export function Transparence({ lang }: { lang: Lang }) {
  const c = TRANSPARENCE[lang]
  return (
    <ContentShell breadcrumb={c.breadcrumb} lang={lang}>
      <JsonLd data={contentJsonLd(TRANSPARENCE_PATH, lang, { title: c.articleTitle, description: c.meta.description, published: TRANSPARENCE_UPDATED, modified: TRANSPARENCE_UPDATED, breadcrumb: c.breadcrumb, faq: c.faq })} />

      <h1>{c.h1}</h1>
      <p className="lead">{c.lead}</p>
      <p>{c.intro}</p>
      <p className="updated">{updatedLabel(TRANSPARENCE_UPDATED, lang)}</p>
      <p>{c.factsPointer}</p>

      <h2 id="engagements">{c.commitments.title}</h2>
      <h3>{c.noLogs.title}</h3>
      {c.noLogs.body}

      <h3>{c.noAccount.title}</h3>
      {c.noAccount.body}

      <h3 id="chiffrement">{c.encryption.title}</h3>
      {c.encryption.body}

      <h3>{c.anonymity.title}</h3>
      {c.anonymity.body}

      <h2 id="donnees">{c.data.title}</h2>
      <Table label={c.tableLabel} head={c.data.head} rows={c.data.rows} />

      <h2 id="jamais">{c.never.title}</h2>
      {c.never.body}

      <h2 id="parcours">{c.journey.title}</h2>
      {c.journey.body}

      <h2 id="prestataires">{c.providers.title}</h2>
      {c.providers.intro}
      <Table label={c.tableLabel} head={c.providers.head} rows={c.providers.rows} />

      <h2 id="souverainete">{c.sovereignty.title}</h2>
      {c.sovereignty.body}

      <h2 id="limites">{c.limits.title}</h2>
      {c.limits.body}

      <h2 id="controle">{c.control.title}</h2>
      {c.control.body}

      <h2 id="verifier">{c.verify.title}</h2>
      {c.verify.body}

      <h2 id="faq">{c.faqSection.title}</h2>
      <FaqList items={c.faq} />

      <PageCta path={TRANSPARENCE_PATH} lang={lang} />
    </ContentShell>
  )
}
