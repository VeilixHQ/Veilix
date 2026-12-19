export function normaliser(texte) {
  return texte
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[\p{Pd}\u2212]/gu, ' ')
    .replace(/\s+/gu, ' ')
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

export function liensDuTexte(texte) {
  return [...texte.matchAll(/(?:\bhttps?:)?\/\/[^\s'"`<>()[\]{}\\]+/giu)]
    .map(m => m[0])
    .filter(lien => /^https?:/iu.test(lien) || /^\/\/[\p{L}\p{N}-]+\.[\p{L}\p{N}.-]+/u.test(lien))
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
