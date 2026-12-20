import Image from 'next/image'
import { ContentShell } from '@/components/content/ContentShell'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'
import { contentJsonLd, updatedLabel } from '@/lib/content/i18n'
import { KIT_MEDIA, KIT_PATH, KIT_UPDATED } from '@/lib/content/kit-media'
import type { Lang } from '@/lib/translations'

export function KitMedia({ lang }: { lang: Lang }) {
  const c = KIT_MEDIA[lang]
  return (
    <ContentShell breadcrumb={c.breadcrumb} lang={lang}>
      <JsonLd data={contentJsonLd(KIT_PATH, lang, { title: c.articleTitle, description: c.meta.description, published: KIT_UPDATED, modified: KIT_UPDATED, breadcrumb: c.breadcrumb })} />

      <h1>{c.h1}</h1>
      <p className="lead">{c.lead}</p>
      <p className="updated">{updatedLabel(KIT_UPDATED, lang)}</p>

      <h2 id="presentation">{c.overview.title}</h2>
      <div className="note">
        <p>{c.overview.text}</p>
      </div>

      <h2 id="faits">{c.facts.title}</h2>
      <TableScroll label={c.facts.label}>
        <table>
          <tbody>
            {c.facts.rows.map(([k, v]) => <tr key={k}><td className="kit-key"><strong>{k}</strong></td><td>{v}</td></tr>)}
          </tbody>
        </table>
      </TableScroll>

      <h2 id="logos">{c.logos.title}</h2>
      <div className="kit-grid">
        {c.logos.items.map(logo => (
          <div key={logo.file} className="kit-card">
            <div className="kit-card__stage" style={{ ['--kit-bg' as string]: logo.bg }}>
              <Image src={logo.file} alt={logo.name} width={84} height={84} className="kit-card__logo" />
            </div>
            <div className="kit-card__body">
              <div className="kit-card__name">{logo.name}</div>
              <div className="kit-card__meta">{logo.usage}, {logo.format}</div>
              <a href={logo.file} download className="kit-card__link">{c.logos.download}</a>
            </div>
          </div>
        ))}
      </div>
      {c.logos.rules}

      <h2 id="couleurs">{c.colors.title}</h2>
      <div className="kit-grid kit-grid--colors">
        {c.colors.items.map(color => (
          <div key={color.hex} className="kit-card">
            <div className="kit-card__swatch" style={{ ['--kit-bg' as string]: color.hex }} />
            <div className="kit-card__body kit-card__body--tight">
              <div className="kit-card__name">{color.name}</div>
              <code>{color.hex}</code>
            </div>
          </div>
        ))}
      </div>

      <h2 id="typographie">{c.typography.title}</h2>
      {c.typography.body}

      <h2 id="contact">{c.contact.title}</h2>
      {c.contact.body}
    </ContentShell>
  )
}
