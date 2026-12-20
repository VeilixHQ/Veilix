import { ContentShell } from '@/components/content/ContentShell'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'
import { contentJsonLd, updatedLabel } from '@/lib/content/i18n'
import { ROADMAP, ROADMAP_PATH, ROADMAP_UPDATED } from '@/lib/content/feuille-de-route'
import type { Lang } from '@/lib/translations'

function List({ items, label }: { items: string[][]; label: string }) {
  return (
    <TableScroll label={label}>
      <table>
        <tbody>{items.map(([name, desc]) => <tr key={name}><td className="roadmap-name"><strong>{name}</strong></td><td>{desc}</td></tr>)}</tbody>
      </table>
    </TableScroll>
  )
}

export function FeuilleDeRoute({ lang }: { lang: Lang }) {
  const c = ROADMAP[lang]
  return (
    <ContentShell breadcrumb={c.breadcrumb} lang={lang}>
      <JsonLd data={contentJsonLd(ROADMAP_PATH, lang, { title: c.articleTitle, description: c.meta.description, published: ROADMAP_UPDATED, modified: ROADMAP_UPDATED, breadcrumb: c.breadcrumb })} />

      <h1>{c.h1}</h1>
      <p className="lead">{c.lead}</p>
      <p className="updated">{updatedLabel(ROADMAP_UPDATED, lang)}</p>

      <h2 id="disponible">{c.available.title}</h2>
      <List items={c.available.items} label={c.available.label} />

      <h2 id="bientot">{c.next.title}</h2>
      <List items={c.next.items} label={c.next.label} />
      {c.next.note}

      <h2 id="principes">{c.principles.title}</h2>
      {c.principles.body}

      <h2 id="idees">{c.ideas.title}</h2>
      {c.ideas.body}
    </ContentShell>
  )
}
