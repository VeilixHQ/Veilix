import { ContentShell } from '@/components/content/ContentShell'
import { JsonLd } from '@/components/JsonLd'
import { FaqList } from '@/components/pages/FaqList'
import { contentJsonLd, updatedLabel } from '@/lib/content/i18n'
import { ABUSE_PATH, ABUSE_UPDATED, ANTI_ABUSE } from '@/lib/content/politique-anti-abus'
import type { Lang } from '@/lib/translations'

export function PolitiqueAntiAbus({ lang }: { lang: Lang }) {
  const c = ANTI_ABUSE[lang]
  return (
    <ContentShell breadcrumb={c.breadcrumb} lang={lang}>
      <JsonLd data={contentJsonLd(ABUSE_PATH, lang, { title: c.articleTitle, description: c.meta.description, published: ABUSE_UPDATED, modified: ABUSE_UPDATED, breadcrumb: c.breadcrumb, faq: c.faq })} />

      <h1>{c.h1}</h1>
      <p className="lead">{c.lead}</p>
      <p className="updated">{updatedLabel(ABUSE_UPDATED, lang)}</p>

      <h2 id="interdit">{c.prohibited.title}</h2>
      {c.prohibited.body}

      <h2 id="prevention">{c.prevention.title}</h2>
      <h3>{c.prevention.limitsTitle}</h3>
      <p>{c.prevention.limits}</p>
      <h3>{c.prevention.checksTitle}</h3>
      <p>{c.prevention.checks}</p>
      <h3>{c.prevention.bouncesTitle}</h3>
      <p>{c.prevention.bounces}</p>

      <h2 id="signaler">{c.report.title}</h2>
      {c.report.body}

      <h2 id="traitement">{c.handling.title}</h2>
      {c.handling.body}

      <h2 id="autorites">{c.authorities.title}</h2>
      {c.authorities.body}

      <h2 id="faq">{c.faqSection.title}</h2>
      <FaqList items={c.faq} />
    </ContentShell>
  )
}
