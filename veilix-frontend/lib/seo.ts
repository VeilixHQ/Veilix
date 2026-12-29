import type { Lang } from '@/lib/translations'
import { counterpartRoute } from '@/lib/i18n-routes'
import { plainText } from '@/lib/markdown-text'

export const SITE_URL = 'https://veilix.fr'

type Faq = { q: string; a: string }

export const IN_LANGUAGE: Record<Lang, string> = { fr: 'fr-FR', en: 'en' }
export const OG_LOCALE: Record<Lang, string> = { fr: 'fr_FR', en: 'en_GB' }
const HOME: Record<Lang, string> = { fr: 'Accueil', en: 'Home' }

export function languageAlternates(path: string, alternate?: string | null): Record<string, string> | undefined {
  const fr = alternate ? (path.startsWith('/en/') ? alternate : path) : counterpartRoute(path, 'fr')
  const en = alternate ? (path.startsWith('/en/') ? path : alternate) : counterpartRoute(path, 'en')
  if (!fr || !en) return undefined
  return { 'fr-FR': fr, en, 'x-default': fr }
}

export function articleJsonLd({ path, title, description, published, modified, breadcrumb, parent, faq, lang = 'fr' }: { path: string; title: string; description: string; published: string; modified: string; breadcrumb: string; parent?: { name: string; path: string }; faq?: Faq[]; lang?: Lang }) {
  const url = `${SITE_URL}${path}`
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'Article',
      '@id': `${url}#article`,
      headline: title,
      description,
      inLanguage: IN_LANGUAGE[lang],
      datePublished: published,
      dateModified: modified,
      mainEntityOfPage: url,
      image: `${SITE_URL}/opengraph-image.png`,
      author: { '@id': `${SITE_URL}/#organization` },
      publisher: { '@id': `${SITE_URL}/#organization` },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: HOME[lang], item: lang === 'en' ? `${SITE_URL}/en` : SITE_URL },
        ...(parent ? [{ '@type': 'ListItem', position: 2, name: parent.name, item: `${SITE_URL}${parent.path}` }] : []),
        { '@type': 'ListItem', position: parent ? 3 : 2, name: breadcrumb, item: url },
      ],
    },
  ]
  if (faq?.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faq.map(item => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: plainText(item.a) } })),
    })
  }
  return { '@context': 'https://schema.org', '@graph': graph }
}

export function pageMetadata({ path, title, description, lang = 'fr', alternate }: { path: string; title: string; description: string; lang?: Lang; alternate?: string | null }) {
  const languages = languageAlternates(path, alternate)
  return {
    title: { absolute: title },
    description,
    alternates: languages ? { canonical: path, languages } : { canonical: path },
    openGraph: { title, description, url: path, siteName: 'Veilix', type: 'article' as const, locale: OG_LOCALE[lang], images: [{ url: '/opengraph-image.png', width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image' as const, title, description },
  }
}

const JSON_LD_UNSAFE: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
}

export function jsonLdHtml(data: unknown): string {
  return JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, character => JSON_LD_UNSAFE[character])
}
