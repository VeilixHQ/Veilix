import { test, expect } from '@playwright/test'
import { markdownLink } from '../lib/links'

const SITE = 'https://veilix.fr'

function links(source: string) {
  const href = source.match(/\]\(([^)]*)\)/)?.[1] ?? ''
  const link = markdownLink(href)
  return link ? [link.href] : []
}

const HOSTILE = [
  '/\\evil.example',
  '/\\\\evil.example',
  '//evil.example',
  '///evil.example',
  '/\t/evil.example',
  '/\n/evil.example',
  '/\r/evil.example',
  '/./\\evil.example',
  '/.//evil.example',
  '/a/..//evil.example',
  '\u0001//evil.example',
  '/\u000b/evil.example',
  '/\u0000/evil.example',
  '\\/evil.example',
  '\\\\evil.example',
  'javascript:alert(1)',
  'JaVaScRiPt:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:msgbox(1)',
  'http://evil.example',
  'evil.example',
  ' /\\evil.example',
]

test.describe('liens Markdown', () => {
  for (const href of HOSTILE) {
    test(`le lien ${JSON.stringify(href)} ne mène jamais vers un autre hôte en se faisant passer pour interne`, () => {
      for (const rendered of links(`Voir [ici](${href}) maintenant.`)) {
        const target = new URL(rendered, SITE)
        if (target.origin === SITE) {
          expect(rendered).toMatch(/^\/(?![/\\])/)
          expect(rendered).not.toMatch(/[\\\u0000-\u001f]/)
          expect(target.pathname).not.toMatch(/^\/\//)
        } else {
          expect(markdownLink(href)?.internal).toBe(false)
          expect(rendered.startsWith('https://')).toBe(true)
        }
      }
    })
  }

  test('les chemins encodés restent des chemins du site', () => {
    for (const href of ['/%2F/evil.example', '/%5Cevil.example', '/%2f%2fevil.example', '/blog/%E2%9C%93']) {
      const rendered = links(`[x](${href})`)
      for (const value of rendered) expect(new URL(value, SITE).origin).toBe(SITE)
    }
  })

  test('les liens internes et https légitimes sont conservés', () => {
    expect(links('[Sécurité](/securite)')).toEqual(['/securite'])
    expect(links('[Article](/blog/arreter-le-spam?source=blog#etapes)')).toEqual(['/blog/arreter-le-spam?source=blog#etapes'])
    expect(links('[Accueil](/)')).toEqual(['/'])
    expect(links('[Source](https://github.com/VeilixHQ/Veilix)')).toEqual(['https://github.com/VeilixHQ/Veilix'])
  })

  test('seuls les chemins du site sont des liens internes', () => {
    expect(markdownLink('/securite')).toEqual({ href: '/securite', internal: true })
    expect(markdownLink('https://github.com/VeilixHQ/Veilix')).toEqual({ href: 'https://github.com/VeilixHQ/Veilix', internal: false })
    expect(markdownLink('/\\evil.example')).toBeNull()
    expect(markdownLink('https:/\\evil.example')).toBeNull()
  })
})
