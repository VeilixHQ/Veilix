import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BlogArticle } from '@/components/blog/BlogArticle'
import { getAllPosts, getFrenchOriginal, getPost } from '@/lib/blog'
import { articleJsonLd, pageMetadata } from '@/lib/seo'

export const dynamicParams = false

export function generateStaticParams() {
  return getAllPosts('en').map(post => ({ slug: post.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const post = getPost((await params).slug, 'en')
  if (!post) return {}
  const path = `/en/blog/${post.slug}`
  const original = getFrenchOriginal(post)
  const base = pageMetadata({ path, title: post.title, description: post.description })
  return {
    ...base,
    alternates: original ? { canonical: path, languages: { en: path, 'fr-FR': `/blog/${original.slug}`, 'x-default': `/blog/${original.slug}` } } : base.alternates,
    openGraph: { ...base.openGraph, locale: 'en_GB', publishedTime: post.published, modifiedTime: post.updated, tags: post.tags },
  }
}

export default async function EnglishBlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const post = getPost((await params).slug, 'en')
  if (!post) notFound()
  const related = getAllPosts('en').filter(p => p.slug !== post.slug).slice(0, 3)
  const jsonLd = articleJsonLd({ path: `/en/blog/${post.slug}`, title: post.title, description: post.description, published: post.published, modified: post.updated, breadcrumb: post.title, parent: { name: 'Blog', path: '/en/blog' }, faq: post.faq, lang: 'en' })
  const original = getFrenchOriginal(post)
  return <BlogArticle post={post} lang="en" related={related} alternateHref={original ? `/blog/${original.slug}` : undefined} jsonLd={jsonLd} />
}
