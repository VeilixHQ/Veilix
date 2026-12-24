import type { Metadata } from 'next'
import Link from 'next/link'
import { StartLink } from '@/components/content/PageCta'
import { ContentShell } from '@/components/content/ContentShell'
import { CATEGORY_LABELS, formatDate, getAllPosts } from '@/lib/blog'
import { SITE_URL, pageMetadata } from '@/lib/seo'
import { JsonLd } from '@/components/JsonLd'

const TITLE = 'Blog Veilix\u00a0: fuites de données, piratages et protection e-mail'
const DESCRIPTION = "Les fuites de données et piratages qui exposent vos e-mails, expliqués avec leurs sources officielles, et les bons réflexes pour protéger votre adresse personnelle."

export const metadata: Metadata = {
  ...pageMetadata({ path: '/blog', title: TITLE, description: DESCRIPTION }),
  alternates: { canonical: '/blog', languages: { 'fr-FR': '/blog', en: '/en/blog', 'x-default': '/blog' }, types: { 'application/rss+xml': '/blog/rss.xml' } },
}

export default function BlogIndex() {
  const posts = getAllPosts()
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    '@id': `${SITE_URL}/blog#blog`,
    name: 'Blog Veilix',
    description: DESCRIPTION,
    url: `${SITE_URL}/blog`,
    inLanguage: 'fr-FR',
    publisher: { '@id': `${SITE_URL}/#organization` },
    blogPost: posts.slice(0, 20).map(p => ({ '@type': 'BlogPosting', headline: p.title, url: `${SITE_URL}/blog/${p.slug}`, datePublished: p.published, dateModified: p.updated })),
  }

  return (
    <ContentShell breadcrumb="Blog">
      <JsonLd data={jsonLd} />
      <h1>Fuites de données, piratages et protection de vos e-mails</h1>
      <p className="lead">Chaque article décrypte une fuite ou une attaque réelle à partir de ses sources officielles, explique ce qui a été exposé et donne les gestes concrets pour protéger votre adresse e-mail personnelle.</p>
      <p>Nous ne publions que lorsqu’une actualité le justifie&nbsp;: pas d’article de remplissage. Suivez le <a href="/blog/rss.xml">flux RSS</a> pour être prévenu. <Link href="/en/blog" hrefLang="en" lang="en">English edition</Link>.</p>
      <p>Nos guides pratiques&nbsp;: <Link href="/adresse-mail-piratee">savoir si votre adresse mail a été piratée</Link>, <Link href="/mot-de-passe-compromis">vérifier si un mot de passe est compromis</Link>, <Link href="/email-jetable">choisir entre email jetable et alias</Link> et <Link href="/temp-mail">comparer les services de temp mail</Link>. Pour écrire sans révéler votre adresse, lisez notre guide pour <Link href="/blog/envoyer-un-mail-anonyme">envoyer un mail anonyme</Link>, et pour vérifier nos engagements la page <Link href="/faits-verifies">faits vérifiés</Link>.</p>

      {posts.length === 0 ? (
        <p>Les premiers articles arrivent dès la prochaine actualité importante. En attendant, découvrez <Link href="/alias-email-anonyme">comment fonctionne un alias email anonyme</Link>.</p>
      ) : (
        <div className="blog-list">
          {posts.map(post => (
            <article key={post.slug} className="blog-card">
              <p className="blog-card__meta">
                <span>{CATEGORY_LABELS[post.category]}</span>
                <time dateTime={post.published}>{formatDate(post.published)}</time>
              </p>
              <h2 className="blog-card__title"><Link href={`/blog/${post.slug}`}>{post.title}</Link></h2>
              <p className="blog-card__summary">{post.summary}</p>
            </article>
          ))}
        </div>
      )}

      <h2 id="essayer">Protéger votre adresse dès maintenant</h2>
      <p>Avec un alias différent pour chaque site, une fuite n’expose que l’alias concerné&nbsp;: vous le coupez, et votre adresse personnelle reste privée.</p>
      <StartLink lang="fr" />
    </ContentShell>
  )
}
