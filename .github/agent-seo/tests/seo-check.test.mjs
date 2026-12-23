import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const seoCheck = join(dirname(fileURLToPath(import.meta.url)), '..', 'seo-check.mjs')

function serveur(gestionnaire) {
  return new Promise(resolve => {
    const instance = createServer(gestionnaire)
    instance.listen(0, '127.0.0.1', () => resolve({ instance, origine: `http://127.0.0.1:${instance.address().port}` }))
  })
}

function lancer(args) {
  return new Promise(resolve => {
    const processus = spawn('node', [seoCheck, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let sortie = ''
    processus.stdout.on('data', d => { sortie += d })
    processus.stderr.on('data', d => { sortie += d })
    processus.on('close', code => resolve({ code, sortie }))
  })
}

test('une URL du sitemap hors du domaine canonique est refusée sans être chargée', async () => {
  const requetesExternes = []
  const externe = await serveur((req, res) => {
    requetesExternes.push(req.url)
    res.end('<html></html>')
  })
  const site = await serveur((req, res) => {
    if (req.url === '/sitemap.xml') {
      res.setHeader('Content-Type', 'application/xml')
      return res.end(`<urlset><url><loc>${externe.origine}/fuite?k=valeur</loc></url><url><loc>https://veilix.fr.exemple.invalid/</loc></url></urlset>`)
    }
    if (req.url === '/robots.txt' || req.url === '/llms.txt') return res.end('ok')
    res.statusCode = 404
    res.end()
  })
  try {
    const { code, sortie } = await lancer([site.origine, 'https://veilix.fr'])
    assert.equal(code, 1, sortie)
    assert.match(sortie, /ERREUR .*hors du domaine/)
    assert.deepEqual(requetesExternes, [])
  } finally {
    site.instance.close()
    externe.instance.close()
  }
})

test('une affirmation interdite masquée par un caractère invisible est détectée sur la page rendue', async () => {
  const site = await serveur((req, res) => {
    if (req.url === '/sitemap.xml') {
      res.setHeader('Content-Type', 'application/xml')
      return res.end('<urlset><url><loc>https://veilix.fr/guide</loc></url></urlset>')
    }
    if (req.url === '/robots.txt' || req.url === '/llms.txt') return res.end('ok')
    if (req.url === '/guide') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return res.end('<html><head><title>Guide des alias email pour protéger sa boîte</title><meta name="description" content="Un guide complet sur les alias email, leur fonctionnement et les bonnes pratiques pour protéger votre adresse."><link rel="canonical" href="https://veilix.fr/guide"></head><body><h1>Guide</h1><p>Un service inviola\u00adble et chiffré de bout-en-bout.</p></body></html>')
    }
    res.statusCode = 404
    res.end()
  })
  try {
    const { code, sortie } = await lancer([site.origine, 'https://veilix.fr'])
    assert.equal(code, 1, sortie)
    assert.match(sortie, /affirmation interdite \(absolu_inviolable\)/)
    assert.match(sortie, /affirmation interdite \(bout_en_bout\)/)
  } finally {
    site.instance.close()
  }
})

function siteDEssai(pages, sitemap = ['/guide']) {
  return serveur((req, res) => {
    if (req.url === '/sitemap.xml') return res.end(`<urlset>${sitemap.map(c => `<url><loc>https://veilix.fr${c}</loc></url>`).join('')}</urlset>`)
    if (req.url === '/robots.txt' || req.url === '/llms.txt') return res.end('ok')
    const page = pages[req.url]
    if (page === undefined) {
      res.statusCode = 404
      return res.end()
    }
    if (page.redirection) {
      res.statusCode = 307
      res.setHeader('Location', page.redirection)
      return res.end()
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(`<html><head><title>Guide des alias email pour protéger sa boîte</title><meta name="description" content="Un guide complet sur les alias email."><link rel="canonical" href="https://veilix.fr${req.url}"></head><body><h1>Guide</h1>${page}</body></html>`)
  })
}

async function verifierSite(pages, { args = [], sitemap } = {}) {
  const site = await siteDEssai(pages, sitemap)
  try {
    return await lancer([site.origine, 'https://veilix.fr', ...args])
  } finally {
    site.instance.close()
  }
}

for (const [nom, corps] of [
  ['adresse ordinaire', '<a href="https://connexion-veilix.example/">x</a>'],
  ['barres échappées', '<a href="https:&#47;&#x2f;exemple.invalid/">x</a>'],
  ['une seule barre', '<a href="http:/exemple.invalid/">x</a>'],
  ['barre inversée', '<a href="/\\exemple.invalid/">x</a>'],
  ['sans protocole', '<a class="x" href="//exemple.invalid/">x</a>'],
  ['sans guillemets', '<a href=//exemple.invalid/ >x</a>'],
  ['zone cliquable', '<map><area href="https://exemple.invalid/"></map>'],
  ['formulaire', '<form action="https://exemple.invalid/"></form>'],
  ['image', '<img src="https://exemple.invalid/x.png">'],
  ['protocole javascript', '<a href="java&#115;cript:alert(1)">x</a>'],
  ['courriel étranger', '<a href="mailto:contact@exemple.invalid">x</a>'],
  ['courriel illisible', '<a href="mailto:%E0%A4%A">x</a>'],
  ['courriel caché dans une copie', '<a href="mailto:contact@veilix.fr?bcc=x@exemple.invalid">x</a>'],
  ['image adaptée', '<img src="/x.png" srcset="/x.png 1x, https://exemple.invalid/x.png 2x">'],
  ['fond dans un style', '<p style="background:url(&quot;https://exemple.invalid/x.png&quot;)">x</p>'],
  ['adresse invalide', '<a href="https://[x">x</a>'],
  ['redirection dans la page', '<meta http-equiv="refresh" content="1;url=https://exemple.invalid/">'],
]) {
  test(`une adresse externe rendue est refusée : ${nom}`, async () => {
    const { code, sortie } = await verifierSite({ '/guide': corps })
    assert.equal(code, 1, sortie)
    assert.match(sortie, /adresse externe non autorisée/)
  })
}

test('les adresses internes, autorisées et les courriels de Veilix sont acceptés', async () => {
  const { code, sortie } = await verifierSite({ '/guide': '<a href="/guide#x">a</a><a href="https://www.cnil.fr/fr">b</a><a href="mailto:contact@veilix.fr?subject=x">c</a><a href="https://github.com/VeilixHQ/Veilix">d</a><a href="mailto:?subject=Veilix">e</a><img src="/a.png" srcset="/_next/image?url=%2Fa.png&amp;w=64 1x, /b.png 2x"><p style="background:url(/a.png)">f</p><img src="data:image/png;base64,AA"><script>var a = "<a href=\\"https://exemple.invalid\\">"</script>' })
  assert.equal(code, 0, sortie)
})

test('une adresse déjà présente sur le site de départ reste admise sur une nouvelle page', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'depart-'))
  try {
    const depart = join(dossier, 'baseline.json')
    const lien = '<a href="https://source.example/x">x</a>'
    await verifierSite({ '/guide': lien }, { args: ['--write-baseline', depart] })
    const connu = await verifierSite({ '/guide': lien, '/neuf': lien }, { args: ['--baseline', depart], sitemap: ['/guide', '/neuf'] })
    assert.equal(connu.code, 0, connu.sortie)
    const nouveau = await verifierSite({ '/guide': '<a href="https://autre.example/x">x</a>' }, { args: ['--baseline', depart] })
    assert.equal(nouveau.code, 1, nouveau.sortie)
  } finally {
    rmSync(dossier, { recursive: true, force: true })
  }
})

test('les pages absentes du sitemap et leurs redirections sont contrôlées', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'routes-'))
  try {
    const routes = join(dossier, 'routes.json')
    writeFileSync(routes, JSON.stringify({ '/guide/page': '/guide', '/cachee/page': '/cachee', '/saut/page': '/saut', '/blog/[slug]/page': '/blog/[slug]', '/api/x/route': '/api/x' }))
    const cachee = await verifierSite({ '/guide': '', '/cachee': '<a href="https://exemple.invalid/">x</a>', '/saut': '' }, { args: ['--routes', routes] })
    assert.equal(cachee.code, 1, cachee.sortie)
    assert.match(cachee.sortie, /adresse externe non autorisée/)
    const saut = await verifierSite({ '/guide': '', '/cachee': '', '/saut': { redirection: 'https://exemple.invalid/' } }, { args: ['--routes', routes] })
    assert.equal(saut.code, 1, saut.sortie)
    const sain = await verifierSite({ '/guide': '', '/cachee': '', '/saut': { redirection: '/guide' } }, { args: ['--routes', routes] })
    assert.equal(sain.code, 0, sain.sortie)
  } finally {
    rmSync(dossier, { recursive: true, force: true })
  }
})

test('avec un fichier de détail, la sortie publique ne reprend aucune adresse de l’agent', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'detail-'))
  try {
    const detail = join(dossier, 'detail.log')
    const { code, sortie } = await verifierSite({ '/organique-412': '<a href="https://exemple.invalid/organique-412">x</a><a href="/inscriptions-87">y</a>' }, { args: ['--detail', detail], sitemap: ['/organique-412'] })
    assert.equal(code, 1, sortie)
    assert.doesNotMatch(sortie, /412|87/)
    assert.match(sortie, /ERREUR .*adresse externe non autorisée/)
    assert.match(readFileSync(detail, 'utf8'), /exemple\.invalid\/organique-412/)
    assert.match(readFileSync(detail, 'utf8'), /inscriptions-87.*lien interne cassé/)
  } finally {
    rmSync(dossier, { recursive: true, force: true })
  }
})
