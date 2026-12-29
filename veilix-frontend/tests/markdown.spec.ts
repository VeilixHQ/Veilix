import { test, expect } from '@playwright/test'
import { renderStatic } from './rendu'
import { markdownLink } from '../lib/links'
import { Markdown } from '../lib/markdown'
import { anchorId, plainText } from '../lib/markdown-text'

const SITE = 'https://veilix.fr'

function links(source: string) {
  const href = source.match(/\]\(([^)]*)\)/)?.[1] ?? ''
  const link = markdownLink(href)
  return link ? [link.href] : []
}

function render(source: string) {
  return renderStatic(Markdown, { source })
}

function hrefs(html: string) {
  return [...html.matchAll(/href="([^"]*)"/g)].map(match => match[1].replace(/&amp;/g, '&'))
}

function expectInert(html: string) {
  expect(html).not.toMatch(/<(script|img|iframe|object|embed|svg|style|meta|link)\b/i)
  for (const tag of html.match(/<[a-z][^>]*>/gi) ?? []) expect(tag).not.toMatch(/\son[a-z]+\s*=/i)
  for (const href of hrefs(html)) expect(href).toMatch(/^(\/(?![/\\])|https:\/\/)/)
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
      const link = markdownLink(href)
      if (link?.internal) expect(link.href).toMatch(/^\/(?![/\\])/)
      else if (link) expect(link.href.startsWith('https://')).toBe(true)
      else expect(link).toBeNull()
      const html = render(`Voir [ici](${href}) maintenant.`)
      expectInert(html)
      if (!link) expect(hrefs(html)).toEqual([])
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

  test('le rendu Markdown n’interprète jamais le HTML brut', () => {
    const source = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '**<svg onload=alert(1)>**',
      '- <iframe src="javascript:alert(1)"></iframe>',
      '> <a href="javascript:alert(1)">x</a>',
      '### <style>body{}</style>',
      '[clic](javascript:alert(1)) [data](data:text/html,x) [http](http://evil.example)',
    ].join('\n\n')
    const html = render(source)
    expectInert(html)
    expect(hrefs(html)).toEqual([])
    expect(html).toContain('&lt;script&gt;')
  })

  test('le rendu Markdown garde les liens légitimes', () => {
    const html = render('Voir [Sécurité](/securite) et [Source](https://github.com/VeilixHQ/Veilix).')
    expectInert(html)
    expect(hrefs(html)).toEqual(['/securite', 'https://github.com/VeilixHQ/Veilix'])
    expect(html).toContain('rel="noopener noreferrer"')
  })
})

test.describe('tableaux et textes simples', () => {
  test('un tableau Markdown devient un vrai tableau, avec ses liens', () => {
    const html = render('Avant\n\n| Outil | Usage |\n|---|---|\n| [Signal](https://signal.example) | **Signaler** |\n| 33700 | SMS |\n\nAprès')
    expect(html.match(/<table /g)).toHaveLength(1)
    expect(html.match(/<th scope="col"/g)).toHaveLength(2)
    expect(html.match(/<tr /g)).toHaveLength(3)
    expect(html).toContain('data-label="Usage"><strong>Signaler</strong></td>')
    expect(html).toContain('href="https://signal.example"')
    expect(html).not.toContain('---')
    expectInert(render('| a | b |\n|---|---|\n| <img src=x onerror=alert(1)> | [x](javascript:alert(1)) |'))
  })

  test('un lien placé dans du gras reste un lien', () => {
    const html = render('**[Signal Spam](https://signal.example)** sert à signaler, **[ici](javascript:alert(1))** non.')
    expect(html).toMatch(/<strong><a href="https:\/\/signal\.example"[^>]*>Signal Spam<\/a><\/strong>/)
    expect(hrefs(html)).toEqual(['https://signal.example'])
    expect(plainText('**[Signal Spam](https://signal.example)** sert')).toBe('Signal Spam sert')
  })

  test('le texte simple et les ancres ne gardent aucune trace de mise en forme', () => {
    expect(plainText('Un [alias](/alias-email-anonyme) **par** site, *vite*.')).toBe('Un alias par site, vite.')
    expect(anchorId('Étape 3\u00a0: bloquer un «\u00a0expéditeur\u00a0»\u00a0?')).toBe('etape-3-bloquer-un-expediteur')
  })
})
