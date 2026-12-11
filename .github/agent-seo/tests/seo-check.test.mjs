import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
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
