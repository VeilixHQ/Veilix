import type { MetadataRoute } from 'next'
import { getAllPosts, getEnglishVersion, getFrenchOriginal } from '@/lib/blog'
import { counterpartRoute } from '@/lib/i18n-routes'
import { SITE_URL } from '@/lib/seo'

const ENGLISH_ADDED = '2026-12-20'

const PAGES: { path: string; lastModified: string; priority: number; changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'] }[] = [
  { path: '', lastModified: '2026-12-24', priority: 1, changeFrequency: 'weekly' },
  { path: '/pricing', lastModified: '2026-12-24', priority: 0.9, changeFrequency: 'monthly' },
  { path: '/alias-email-anonyme', lastModified: '2026-12-24', priority: 0.9, changeFrequency: 'monthly' },
  { path: '/transparence', lastModified: '2026-12-24', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/email-jetable', lastModified: '2026-12-23', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/temp-mail', lastModified: '2026-12-23', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/adresse-mail-piratee', lastModified: '2026-12-24', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/mot-de-passe-compromis', lastModified: '2026-12-22', priority: 0.7, changeFrequency: 'monthly' },
  { path: '/comparatif/meilleurs-alias-email', lastModified: '2026-12-24', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/comparatif/alternative-simplelogin', lastModified: '2026-12-24', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/securite', lastModified: '2026-12-24', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/faits-verifies', lastModified: '2026-12-23', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/blog', lastModified: '2026-12-24', priority: 0.8, changeFrequency: 'daily' },
  { path: '/faq', lastModified: '2026-12-24', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/beta', lastModified: '2026-12-23', priority: 0.7, changeFrequency: 'weekly' },
  { path: '/a-propos', lastModified: '2026-12-24', priority: 0.6, changeFrequency: 'monthly' },
  { path: '/feuille-de-route', lastModified: '2026-12-23', priority: 0.5, changeFrequency: 'monthly' },
  { path: '/kit-media', lastModified: '2026-12-24', priority: 0.4, changeFrequency: 'yearly' },
  { path: '/contact', lastModified: '2026-12-23', priority: 0.5, changeFrequency: 'yearly' },
  { path: '/confidentialite', lastModified: '2026-12-24', priority: 0.4, changeFrequency: 'yearly' },
  { path: '/conditions-utilisation', lastModified: '2026-12-24', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/politique-anti-abus', lastModified: '2026-12-24', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/moyens-de-paiement', lastModified: '2026-12-24', priority: 0.4, changeFrequency: 'yearly' },
  { path: '/mentions-legales', lastModified: '2026-12-23', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/retractation', lastModified: '2026-12-24', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/resiliation', lastModified: '2026-12-24', priority: 0.3, changeFrequency: 'yearly' },
]

function languages(fr: string, en: string) {
  return { languages: { 'fr-FR': `${SITE_URL}${fr}`, en: `${SITE_URL}${en}`, 'x-default': `${SITE_URL}${fr}` } }
}

function later(a: string, b: string) {
  return a > b ? a : b
}

export default function sitemap(): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = PAGES.flatMap(({ path, lastModified, priority, changeFrequency }) => {
    const english = path ? counterpartRoute(path, 'en') : '/en'
    if (!english) return [{ url: `${SITE_URL}${path}`, lastModified, changeFrequency, priority }]
    const alternates = languages(path, english)
    return [
      { url: `${SITE_URL}${path}`, lastModified, changeFrequency, priority, alternates },
      { url: `${SITE_URL}${english}`, lastModified: later(lastModified, ENGLISH_ADDED), changeFrequency, priority: Math.round((priority - 0.2) * 10) / 10, alternates },
    ]
  })
  const posts: MetadataRoute.Sitemap = getAllPosts().map(post => {
    const english = getEnglishVersion(post.slug)
    return {
      url: `${SITE_URL}/blog/${post.slug}`,
      lastModified: post.updated,
      changeFrequency: 'monthly',
      priority: 0.7,
      ...(english ? { alternates: languages(`/blog/${post.slug}`, `/en/blog/${english.slug}`) } : {}),
    }
  })
  const englishPosts: MetadataRoute.Sitemap = getAllPosts('en').map(post => {
    const original = getFrenchOriginal(post)
    return {
      url: `${SITE_URL}/en/blog/${post.slug}`,
      lastModified: post.updated,
      changeFrequency: 'monthly',
      priority: 0.6,
      ...(original ? { alternates: languages(`/blog/${original.slug}`, `/en/blog/${post.slug}`) } : {}),
    }
  })
  return [...pages, ...posts, ...englishPosts]
}
