import { lstatSync, readFileSync } from 'node:fs'

const TAILLE_MAX = 1_000_000
const CHAINE_MAX = 20_000
const PROFONDEUR_MAX = 20

function refuser(raison) {
  console.log(`Brief refusé : ${raison}`)
  process.exit(1)
}

function parcourir(valeur, profondeur) {
  if (profondeur > PROFONDEUR_MAX) refuser('imbrication trop profonde')
  if (typeof valeur === 'string' && valeur.length > CHAINE_MAX) refuser('texte trop long')
  if (Array.isArray(valeur)) valeur.forEach(v => parcourir(v, profondeur + 1))
  else if (valeur && typeof valeur === 'object') Object.entries(valeur).forEach(([cle, v]) => {
    if (cle.length > 200) refuser('clé trop longue')
    parcourir(v, profondeur + 1)
  })
}

const chemin = process.argv[2]
if (!chemin) refuser('aucun fichier indiqué')
let infos
try {
  infos = lstatSync(chemin)
} catch {
  refuser('fichier absent')
}
if (!infos.isFile()) refuser("ce n'est pas un fichier ordinaire")
if (infos.size > TAILLE_MAX) refuser(`taille ${infos.size} octets supérieure à ${TAILLE_MAX}`)
let brief
try {
  brief = JSON.parse(readFileSync(chemin, 'utf8'))
} catch {
  refuser('JSON invalide')
}
if (!brief || typeof brief !== 'object' || Array.isArray(brief)) refuser('un objet JSON est attendu')
parcourir(brief, 0)
console.log('Brief conforme')
