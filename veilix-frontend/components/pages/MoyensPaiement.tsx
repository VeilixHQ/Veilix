import { ContentShell } from '@/components/content/ContentShell'
import { JsonLd } from '@/components/JsonLd'
import { FaqList } from '@/components/pages/FaqList'
import { PaymentBrandList } from '@/components/PaymentBrands'
import { contentJsonLd, updatedLabel } from '@/lib/content/i18n'
import { CARD_BRANDS, MOYENS_PAIEMENT, PAIEMENT_PATH, PAIEMENT_UPDATED, WALLETS } from '@/lib/content/moyens-paiement'
import type { Lang } from '@/lib/translations'

export function MoyensPaiement({ lang }: { lang: Lang }) {
  const c = MOYENS_PAIEMENT[lang]
  return (
    <ContentShell breadcrumb={c.breadcrumb} lang={lang}>
      <JsonLd data={contentJsonLd(PAIEMENT_PATH, lang, { title: c.articleTitle, description: c.meta.description, published: PAIEMENT_UPDATED, modified: PAIEMENT_UPDATED, breadcrumb: c.breadcrumb, faq: c.faq })} />

      <h1>{c.h1}</h1>
      <p className="lead">{c.lead}</p>
      <p className="updated">{updatedLabel(PAIEMENT_UPDATED, lang)}</p>

      <h2 id="cartes">{c.cards.title}</h2>
      <p>{c.cards.intro}</p>
      <PaymentBrandList brands={CARD_BRANDS} labelled />
      <p>{c.cards.note}</p>

      <h2 id="portefeuilles">{c.wallets.title}</h2>
      <p>{c.wallets.intro}</p>
      <PaymentBrandList brands={WALLETS} labelled />
      <ul>
        <li>{c.wallets.applepay}</li>
        <li>{c.wallets.googlepay}</li>
      </ul>
      <p>{c.wallets.note}</p>

      <h2 id="deroule">{c.how.title}</h2>
      {c.how.body}

      <h2 id="securite">{c.security.title}</h2>
      {c.security.body}

      <h2 id="gerer">{c.manage.title}</h2>
      {c.manage.body}

      <h2 id="non-acceptes">{c.notAccepted.title}</h2>
      {c.notAccepted.body}

      <h2 id="faq">{c.faqSection.title}</h2>
      <FaqList items={c.faq} />
    </ContentShell>
  )
}
