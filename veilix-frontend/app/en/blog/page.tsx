import type { Metadata } from 'next'
import Link from 'next/link'
import { ContentShell } from '@/components/content/ContentShell'
import { CATEGORY_LABELS_EN, formatDate, getAllPosts, getEnglishVersion } from '@/lib/blog'
import { localizedHref } from '@/lib/i18n-routes'
import { SITE_URL, pageMetadata } from '@/lib/seo'
import { JsonLd } from '@/components/JsonLd'

const TITLE = 'Veilix Blog: data breaches, hacks and email protection'
const DESCRIPTION = 'Data breaches and cyberattacks that expose your email address, explained from their official sources, with the right moves to keep your personal address private.'

const base = pageMetadata({ path: '/en/blog', title: TITLE, description: DESCRIPTION })

export const metadata: Metadata = {
  ...base,
  openGraph: { ...base.openGraph, locale: 'en_GB' },
  alternates: { canonical: '/en/blog', languages: { en: '/en/blog', 'fr-FR': '/blog', 'x-default': '/blog' } },
}

export default function EnglishBlogIndex() {
  const posts = getAllPosts('en')
  const anonymous = getEnglishVersion('envoyer-un-mail-anonyme')
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    '@id': `${SITE_URL}/en/blog#blog`,
    name: 'Veilix Blog',
    description: DESCRIPTION,
    url: `${SITE_URL}/en/blog`,
    inLanguage: 'en',
    publisher: { '@id': `${SITE_URL}/#organization` },
    blogPost: posts.slice(0, 20).map(p => ({ '@type': 'BlogPosting', headline: p.title, url: `${SITE_URL}/en/blog/${p.slug}`, datePublished: p.published, dateModified: p.updated })),
  }

  return (
    <ContentShell breadcrumb="Blog" lang="en">
      <JsonLd data={jsonLd} />
      <h1>Data breaches, hacks and email protection</h1>
      <p className="lead">Each article breaks down a real breach or attack from its official sources, explains what was exposed and gives concrete steps to protect your personal email address.</p>
      <p>We only publish when real news calls for it, never filler. Prefer French? Read the <Link href="/blog" hrefLang="fr">French edition</Link>.</p>
      <p>Our practical guides: <Link href={localizedHref('/adresse-mail-piratee', 'en')}>find out if your email address has been hacked</Link>, <Link href={localizedHref('/mot-de-passe-compromis', 'en')}>check whether a password is compromised</Link>, <Link href={localizedHref('/email-jetable', 'en')}>choose between a disposable email and an alias</Link> and <Link href={localizedHref('/temp-mail', 'en')}>compare temp mail services</Link>.{anonymous && <> To write without revealing your address, read our guide to <Link href={`/en/blog/${anonymous.slug}`}>sending an anonymous email</Link>.</>} To check our commitments, see the <Link href={localizedHref('/faits-verifies', 'en')}>verified facts</Link> page.</p>

      {posts.length === 0 ? (
        <p>The first English articles are on their way. In the meantime, learn <Link href={localizedHref('/alias-email-anonyme', 'en')}>how an anonymous email alias works</Link>.</p>
      ) : (
        <div className="blog-list">
          {posts.map(post => (
            <article key={post.slug} className="blog-card">
              <p className="blog-card__meta">
                <span>{CATEGORY_LABELS_EN[post.category]}</span>
                <time dateTime={post.published}>{formatDate(post.published, 'en')}</time>
              </p>
              <h2 className="blog-card__title"><Link href={`/en/blog/${post.slug}`}>{post.title}</Link></h2>
              <p className="blog-card__summary">{post.summary}</p>
            </article>
          ))}
        </div>
      )}

      <h2 id="try">Protect your address now</h2>
      <p>With a different alias for every site, a breach only exposes that alias: you switch it off and your personal address stays private.</p>
      <Link href={localizedHref('/beta', 'en')} className="cta">Get notified at launch</Link>
    </ContentShell>
  )
}
