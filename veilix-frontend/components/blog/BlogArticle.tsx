import Link from 'next/link'
import { StartLink } from '@/components/content/PageCta'
import { ContentShell } from '@/components/content/ContentShell'
import { CATEGORY_LABELS, CATEGORY_LABELS_EN, formatDate, type BlogLang, type BlogPost } from '@/lib/blog'
import { InlineMarkdown, Markdown } from '@/lib/markdown'
import { anchorId } from '@/lib/markdown-text'
import { JsonLd } from '@/components/JsonLd'
import { localizedHref } from '@/lib/i18n-routes'

const TEXT = {
  fr: {
    blog: 'Blog', blogHref: '/blog', published: 'Publié le', updated: 'mis à jour le', by: "par l’équipe Veilix", essential: 'L’essentiel',
    todo: 'Que faire maintenant\u00a0?', aliasTitle: "Limiter l’impact de la prochaine fuite",
    alias: "Une adresse e-mail utilisée partout est exposée à chaque fuite d’un site où elle a servi. Avec un alias différent pour chaque site, une fuite n’expose que l’alias concerné\u00a0: vous le désactivez, et votre adresse personnelle reste privée. C’est exactement ce que fait",
    faq: 'Questions fréquentes', sources: 'Sources', related: 'À lire aussi', other: 'Read in English', contents: 'Sommaire',
  },
  en: {
    blog: 'Blog', blogHref: '/en/blog', published: 'Published on', updated: 'updated', by: 'by the Veilix team', essential: 'Key points',
    todo: 'What to do now', aliasTitle: 'Limit the damage of the next breach',
    alias: 'An email address used everywhere is exposed every time a site where it was used gets breached. With a different alias for each site, a breach only exposes that alias: you switch it off and your personal address stays private. That is exactly what',
    faq: 'Frequently asked questions', sources: 'Sources', related: 'Read next', other: 'Lire en français', contents: 'Contents',
  },
} as const

export function BlogArticle({ post, lang, related, alternateHref, jsonLd }: { post: BlogPost; lang: BlogLang; related: BlogPost[]; alternateHref?: string; jsonLd: object }) {
  const t = TEXT[lang]
  const labels = lang === 'en' ? CATEGORY_LABELS_EN : CATEGORY_LABELS
  return (
    <ContentShell breadcrumb={t.blog} breadcrumbHref={t.blogHref} lang={lang} alternateHref={alternateHref}>
      <JsonLd data={jsonLd} />
      <h1>{post.title}</h1>
      <p className="updated">
        <Link href={t.blogHref}>{labels[post.category]}</Link> · {t.published} <time dateTime={post.published}>{formatDate(post.published, lang)}</time>
        {post.updated !== post.published && <> · {t.updated} <time dateTime={post.updated}>{formatDate(post.updated, lang)}</time></>}
        {' '}{t.by}
        {alternateHref && <> · <Link href={alternateHref} hrefLang={lang === 'fr' ? 'en' : 'fr'} lang={lang === 'fr' ? 'en' : 'fr'}>{t.other}</Link></>}
      </p>

      <div className="essential">
        <p>{t.essential}</p>
        <p className="lead">{post.summary}</p>
      </div>

      <details className="article-toc">
        <summary>{t.contents}</summary>
        <ul>
          {post.sections.map(section => <li key={section.heading}><a href={`#${anchorId(section.heading)}`}>{section.heading}</a></li>)}
          {post.faq.length > 0 && <li><a href="#faq">{t.faq}</a></li>}
        </ul>
      </details>

      {post.sections.map((section, i) => (
        <section key={i}>
          <h2 id={anchorId(section.heading)}>{section.heading}</h2>
          <Markdown source={section.body} />
        </section>
      ))}

      {post.checklist.length > 0 && (
        <>
          <h2 id="que-faire">{t.todo}</h2>
          <ol>{post.checklist.map((item, i) => <li key={i}>{item}</li>)}</ol>
        </>
      )}

      <h2 id="alias">{t.aliasTitle}</h2>
      <p>{t.alias} <Link href={localizedHref('/alias-email-anonyme', lang)}>Veilix</Link>.</p>
      {lang === 'fr' ? (
        <p>Pour savoir si vous êtes concerné&nbsp;: notre guide <Link href="/adresse-mail-piratee">adresse mail piratée</Link> liste les vérifications à faire, et le <Link href="/mot-de-passe-compromis">vérificateur de mot de passe compromis</Link> teste un mot de passe sans jamais l’envoyer.</p>
      ) : (
        <p>To find out whether you are affected: our <Link href={localizedHref('/adresse-mail-piratee', 'en')}>hacked email address</Link> guide lists the checks to run, and the <Link href={localizedHref('/mot-de-passe-compromis', 'en')}>compromised password checker</Link> tests a password without ever sending it.</p>
      )}
      <StartLink lang={lang} />

      {post.faq.length > 0 && (
        <>
          <h2 id="faq">{t.faq}</h2>
          {post.faq.map(item => (
            <details key={item.q}>
              <summary>{item.q}</summary>
              <p><InlineMarkdown source={item.a} /></p>
            </details>
          ))}
        </>
      )}

      <h2 id="sources">{t.sources}</h2>
      <ul>
        {post.sources.map(source => (
          <li key={source.url}>
            <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>{source.publisher ? ` (${source.publisher})` : ''}
          </li>
        ))}
      </ul>

      {related.length > 0 && (
        <>
          <h2 id="a-lire">{t.related}</h2>
          <ul>{related.map(p => <li key={p.slug}><Link href={`${t.blogHref}/${p.slug}`}>{p.title}</Link></li>)}</ul>
        </>
      )}
    </ContentShell>
  )
}
