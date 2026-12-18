import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test, expect } from './fixtures'
import { jsonLdHtml } from '../lib/seo'
import { JsonLd } from '../components/JsonLd'
import { renderStatic } from './rendu'

const HOSTILE = {
  headline: 'Fuite X</script><meta http-equiv="refresh" content="0;url=https://exemple.invalid"><p id="pwn">x</p>',
  description: 'a & b > c <!-- d',
  faq: [{ q: 'ligne\u2028séparée', a: 'paragraphe\u2029séparé' }],
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap(name => {
    const path = join(directory, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

test('le JSON-LD échappe tout ce qui pourrait fermer la balise script', () => {
  const html = jsonLdHtml(HOSTILE)
  expect(html).not.toContain('<')
  expect(html).not.toContain('>')
  expect(html).not.toContain('&')
  expect(html).not.toMatch(/[\u2028\u2029]/)
  expect(JSON.parse(html)).toEqual(HOSTILE)
})

test('le composant JsonLd rend une seule balise script inerte', () => {
  const html = renderStatic(JsonLd, { data: HOSTILE })
  expect(html).not.toContain('</script><meta')
  expect(html.match(/<script\b/g)).toHaveLength(1)
  expect(html.match(/<\/script>/g)).toHaveLength(1)
  const body = html.replace(/^<script type="application\/ld\+json">/, '').replace(/<\/script>$/, '')
  expect(body).not.toMatch(/[<>&\u2028\u2029]/)
  expect(JSON.parse(body)).toEqual(HOSTILE)
})

test('tout le JSON-LD du site passe par le composant JsonLd', () => {
  const root = join(__dirname, '..')
  const offenders = ['app', 'components', 'lib']
    .flatMap(directory => sourceFiles(join(root, directory)))
    .filter(path => !path.endsWith(join('components', 'JsonLd.tsx')))
    .filter(path => readFileSync(path, 'utf8').includes('application/ld+json'))
    .map(path => relative(root, path))
  expect(offenders).toEqual([])
})

test('le JSON-LD de la page Transparence reste lisible', async ({ page, api }) => {
  void api
  await page.goto('/transparence')
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents()
  expect(blocks.length).toBeGreaterThan(0)
  const nodes = blocks.flatMap(block => JSON.parse(block)['@graph'] as { '@type': string; mainEntity?: unknown[] }[])
  const faq = nodes.find(node => node['@type'] === 'FAQPage')
  expect(faq?.mainEntity?.length).toBeGreaterThan(0)
})
