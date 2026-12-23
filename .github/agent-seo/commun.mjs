export function normaliser(texte) {
  return texte
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[\p{Pd}\u2212]/gu, ' ')
    .replace(/\s+/gu, ' ')
}

const ENTITES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', sol: '/', bsol: '\\', colon: ':', period: '.', commat: '@',
  Tab: '\t', NewLine: '\n', num: '#', quest: '?', lpar: '(', rpar: ')', semi: ';', shy: '\u00ad',
}

export function decoderEntites(texte) {
  return texte.replace(/&(?:#x([\da-f]+);?|#(\d+);?|([a-z]+);)/giu, (tout, hexa, decimal, nom) => {
    if (nom) return ENTITES[nom] ?? tout
    const code = hexa ? parseInt(hexa, 16) : Number(decimal)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : tout
  })
}

export function lienAutorise(adresse, autorises) {
  let url
  try {
    url = new URL(adresse.startsWith('//') ? `https:${adresse}` : adresse)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
  if (url.username || url.password || url.port) return false
  const hote = url.hostname.toLowerCase()
  return autorises.some(entree => {
    const [domaine, ...reste] = entree.split('/')
    if (reste.length === 0) return hote === domaine || hote.endsWith(`.${domaine}`)
    const prefixe = `/${reste.join('/')}`
    return hote === domaine && (url.pathname === prefixe || url.pathname.startsWith(prefixe.endsWith('/') ? prefixe : `${prefixe}/`))
  })
}

export function courrielAutorise(adresse) {
  const [, destinataires, , suite = ''] = /^mailto:([^?]*)(\?(.*))?$/isu.exec(adresse) ?? []
  if (destinataires === undefined) return false
  try {
    return decodeURIComponent(destinataires).split(',').every(a => !a.trim() || /^[^@\s]+@veilix\.fr$/iu.test(a.trim()))
      && [...new URLSearchParams(suite).keys()].every(cle => !/^(?:to|cc|bcc)$/iu.test(cle))
  } catch {
    return false
  }
}

export function liensDuTexte(texte) {
  return [...decoderEntites(texte).replaceAll('\\', '/').matchAll(/(?:\bhttps?:\/*|\/\/)[^\s'"`<>()[\]{}/][^\s'"`<>()[\]{}]*/giu)]
    .map(m => m[0])
    .filter(lien => /^https?:\//iu.test(lien) || hoteAvecPoint(lien.replace(/^https?:/iu, '//')))
}

function hoteAvecPoint(lien) {
  try {
    return /[^.]\.[^.]/u.test(new URL(`https:${lien}`).hostname)
  } catch {
    return false
  }
}

const LONGUEUR_EXTRAIT = 40
const PAS_EXTRAIT = 20

function chaines(valeur, sortie) {
  if (typeof valeur === 'string') sortie.push(valeur)
  else if (Array.isArray(valeur)) valeur.forEach(v => chaines(v, sortie))
  else if (valeur && typeof valeur === 'object') Object.values(valeur).forEach(v => chaines(v, sortie))
  return sortie
}

const reduire = texte => normaliser(texte).toLowerCase().replace(/\s+/gu, ' ').trim()

export function contientExtraitDuBrief(brief, textes) {
  const fenetres = new Set()
  for (const texte of textes) {
    const t = reduire(texte)
    for (let i = 0; i + LONGUEUR_EXTRAIT <= t.length; i++) fenetres.add(t.slice(i, i + LONGUEUR_EXTRAIT))
  }
  if (fenetres.size === 0) return false
  for (const valeur of chaines(brief, [])) {
    const t = reduire(valeur)
    if (t.length < LONGUEUR_EXTRAIT) continue
    for (let i = 0; i + LONGUEUR_EXTRAIT <= t.length; i += PAS_EXTRAIT) {
      if (fenetres.has(t.slice(i, i + LONGUEUR_EXTRAIT))) return true
    }
    if (fenetres.has(t.slice(-LONGUEUR_EXTRAIT))) return true
  }
  return false
}
