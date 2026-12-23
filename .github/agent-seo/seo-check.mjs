import { readFileSync } from 'node:fs'
import { courrielAutorise, decoderEntites, lienAutorise, normaliser } from './commun.mjs'

import { appendFileSync, existsSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
const option = name => {
  const index = args.indexOf(name)
  return index >= 0 ? args.splice(index, 2)[1] : null
}
const baselinePath = option('--baseline')
const writeBaseline = option('--write-baseline')
const routesPath = option('--routes')
const detail = option('--detail')
const base = (args[0] || 'http://127.0.0.1:3000').replace(/\/$/, '')
const canonicalHost = args[1] || 'https://veilix.fr'
const guard = JSON.parse(readFileSync(new URL('./guard.json', import.meta.url), 'utf8'))
const errors = []
const warnings = []

const publics = new Map()
const fail = (url, message, precision = message) => {
  const erreur = `${url} : ${precision}`
  if (publics.has(erreur)) return
  publics.set(erreur, message)
  errors.push(erreur)
}
const warn = (url, message) => warnings.push(`${url} : ${message}`)

function attr(tag, name) {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'))
  return match ? (match[2] ?? match[3] ?? '') : ''
}

function decode(text) {
  return text.replace(/&amp;/g, '&').replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
}

function visibleText(html) {
  return decode(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ')
}

async function fetchText(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'VeilixSeoCheck/1.0' }, signal: AbortSignal.timeout(30000) })
      return { status: response.status, text: response.status === 200 ? await response.text() : '', location: response.headers.get('location') }
    } catch (error) {
      if (attempt === 3) return { status: 0, text: '', error: String(error.cause?.code || error.message) }
      await new Promise(resolve => setTimeout(resolve, attempt * 2000))
    }
  }
}

const canonicalOrigin = new URL(canonicalHost).origin

function isCanonical(url) {
  try {
    return new URL(url).origin === canonicalOrigin
  } catch {
    return false
  }
}

function toLocal(url) {
  const { pathname, search } = new URL(url)
  return `${base}${pathname}${search}`
}

const PROTOCOLES_LOCAUX = /^(tel:|data:image\/)/iu

function verifierAdresse(adresse, page) {
  const brute = decoderEntites(adresse).trim()
  if (!brute || brute.startsWith('#') || PROTOCOLES_LOCAUX.test(brute)) return null
  let absolue
  try {
    absolue = new URL(brute, page)
  } catch {
    fail(brute, 'adresse externe non autorisée')
    return null
  }
  if (absolue.origin === canonicalOrigin) return absolue.href.split('#')[0]
  const permise = absolue.protocol === 'mailto:'
    ? courrielAutorise(absolue.href)
    : lienAutorise(absolue.href, guard.liens_autorises)
  if (!permise) fail(absolue.href, 'adresse externe non autorisée')
  return null
}

function verifierAdresses(html, page) {
  const liens = new Set()
  const balises = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '<$1>').matchAll(/<([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)
  for (const [, nom, attributs] of balises) {
    const balise = nom.toLowerCase()
    if (balise === 'link') continue
    for (const [, cle, double, simple, nue] of attributs.matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      const valeur = double ?? simple ?? nue ?? ''
      const attribut = cle.toLowerCase()
      if (balise === 'meta') {
        const saut = attribut === 'content' && /http-equiv\s*=\s*["']?refresh/i.test(attributs) && decoderEntites(valeur).match(/url\s*=\s*['"]?([^'"]*)/i)
        if (saut) verifierAdresse(saut[1], page)
      } else if (['href', 'xlink:href', 'src', 'action', 'formaction', 'poster', 'data'].includes(attribut)) {
        const lien = verifierAdresse(valeur, page)
        if (lien && balise === 'a') liens.add(lien)
      } else if (attribut === 'srcset') {
        for (const [, source] of decoderEntites(valeur).matchAll(/(?:^|,)\s*([^\s,][^\s]*)/gu)) verifierAdresse(source, page)
      } else if (attribut === 'style') {
        for (const [, source] of decoderEntites(valeur).matchAll(/url\(\s*["']?([^"')]*)/giu)) verifierAdresse(source, page)
      }
    }
  }
  return liens
}

async function checkPage(url) {
  const { status, text: html } = await fetchText(toLocal(url))
  if (status !== 200) return fail(url, `statut HTTP ${status}`)
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim()
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(m => m[0])
  const meta = name => attr(metas.find(t => attr(t, 'name').toLowerCase() === name || attr(t, 'property').toLowerCase() === name) || '', 'content')
  const description = meta('description')
  const canonicalTag = [...html.matchAll(/<link\b[^>]*>/gi)].map(m => m[0]).find(t => attr(t, 'rel').toLowerCase() === 'canonical')
  const canonical = canonicalTag ? attr(canonicalTag, 'href') : ''
  const h1 = (html.match(/<h1\b/gi) || []).length
  const robots = meta('robots').toLowerCase()

  if (!title) fail(url, 'balise title absente')
  else if (title.length < 25 || title.length > 65) warn(url, `title de ${title.length} caractères`)
  if (!description) fail(url, 'meta description absente')
  else if (description.length < 70 || description.length > 165) warn(url, `description de ${description.length} caractères`)
  if (!canonical) fail(url, 'canonical absent')
  else if (new URL(canonical, canonicalHost).href.replace(/\/$/, '') !== url.replace(/\/$/, '')) fail(url, "canonical différent de l'URL", `canonical ${canonical} différent de l'URL`)
  if (h1 === 0) fail(url, 'aucun h1')
  if (h1 > 1) warn(url, `${h1} balises h1`)
  if (robots.includes('noindex')) fail(url, 'page du sitemap en noindex')
  if (!meta('og:title') || !meta('og:image')) warn(url, 'Open Graph incomplet')

  for (const block of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      JSON.parse(block[1])
    } catch {
      fail(url, 'JSON-LD invalide')
    }
  }

  const text = normaliser(visibleText(html))
  const words = (text.match(/[\p{L}\p{N}]+/gu) || []).length
  if (words < 300) warn(url, `contenu court (${words} mots)`)
  for (const rule of guard.forbidden) {
    if (new RegExp(rule.pattern, 'iu').test(text)) fail(url, `affirmation interdite (${rule.id}) : ${rule.reason}`)
  }
  for (const pattern of guard.signatures) {
    if (new RegExp(pattern, 'iu').test(text)) fail(url, `signature interdite (${pattern})`)
  }

  return verifierAdresses(html, url)
}

const sitemapResponse = await fetchText(`${base}/sitemap.xml`)
if (sitemapResponse.status !== 200) {
  console.error(`ERREUR sitemap.xml : statut ${sitemapResponse.status}`)
  process.exit(1)
}
const urls = [...sitemapResponse.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim())
if (urls.length === 0) fail('sitemap.xml', 'aucune URL')
for (const required of ['robots.txt', 'llms.txt']) {
  const { status } = await fetchText(`${base}/${required}`)
  if (status !== 200) fail(required, `statut HTTP ${status}`)
}

const internal = new Set()
for (const url of urls) {
  if (!isCanonical(url)) {
    fail(url, `URL hors du domaine ${canonicalOrigin}, non chargée`)
    continue
  }
  const links = await checkPage(url)
  if (links) links.forEach(l => internal.add(l))
}
const known = new Set(urls.map(u => u.replace(/\/$/, '')))
for (const link of internal) {
  if (known.has(link.replace(/\/$/, ''))) continue
  const path = new URL(link).pathname
  if (/^\/(dashboard|settings|admin|access|confirm|api)/.test(path) || /\.(png|jpg|svg|txt|xml|pdf)$/.test(path)) continue
  const { status } = await fetchText(toLocal(link))
  if (status >= 400) fail(link, `lien interne cassé (${status})`)
}

if (routesPath) {
  for (const [cle, chemin] of Object.entries(JSON.parse(readFileSync(routesPath, 'utf8')))) {
    const url = `${canonicalOrigin}${chemin}`
    if (!cle.endsWith('/page') || chemin.includes('[') || known.has(url.replace(/\/$/, ''))) continue
    const { status, text, location } = await fetchText(toLocal(url))
    if (location) verifierAdresse(location.startsWith(`${base}/`) ? location.slice(base.length) : location, url)
    if (status === 200) verifierAdresses(text, url)
    else if (status === 0) fail(url, 'page injoignable')
  }
}

if (writeBaseline) writeFileSync(writeBaseline, JSON.stringify(errors, null, 2))
const known_errors = baselinePath && existsSync(baselinePath) ? new Set(JSON.parse(readFileSync(baselinePath, 'utf8'))) : new Set()
const blocking = errors.filter(e => !known_errors.has(e))
const inherited = errors.filter(e => known_errors.has(e))
const publier = (texte, precision = texte) => {
  console.log(detail ? texte : precision)
  if (detail) appendFileSync(detail, `${precision}\n`)
}
publier(`Pages vérifiées : ${urls.length}`)
if (detail) console.log(`Avertissements : ${warnings.length}, erreurs déjà présentes : ${inherited.length}`)
const reserver = ligne => detail ? appendFileSync(detail, `${ligne}\n`) : console.log(ligne)
for (const w of warnings) reserver(`AVERTISSEMENT ${w}`)
for (const e of inherited) reserver(`EXISTANT ${e}`)
for (const e of blocking) publier(`ERREUR ${publics.get(e)}`, `ERREUR ${e}`)
publier(blocking.length ? `ÉCHEC : ${blocking.length} erreur(s) bloquante(s) introduite(s)` : 'SUCCÈS : aucune nouvelle erreur bloquante')
process.exit(blocking.length ? 1 : 0)
