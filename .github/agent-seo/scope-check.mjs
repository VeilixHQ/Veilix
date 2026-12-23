import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, lstatSync, readFileSync } from 'node:fs'
import { EXPLICATIONS, nouveauxConstats } from './analyse-code.mjs'
import { contientExtraitDuBrief, lienAutorise, liensDuTexte, normaliser } from './commun.mjs'

const guard = JSON.parse(readFileSync(new URL('./guard.json', import.meta.url), 'utf8'))
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1' }
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.attributesFile=/dev/null', '-c', 'diff.external=', '-c', 'core.quotePath=false']
const DIFF = ['diff', '--no-renames', '--no-ext-diff', '--no-textconv', '--text']
const git = (...args) => execFileSync('git', [...SAFE, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env })
const errors = []
const indiceDetail = process.argv.indexOf('--detail')
const detail = indiceDetail >= 0 ? process.argv[indiceDetail + 1] : null
const publier = (message, precision = message) => {
  console.log(message)
  if (detail) appendFileSync(detail, `${precision}\n`)
}
const refuser = (message, precision = message) => errors.push([message, precision])

git('add', '--intent-to-add', '--all')
const files = git(...DIFF, '--name-only', 'HEAD').split('\n').filter(Boolean)
if (files.length === 0) {
  console.log('AUCUN CHANGEMENT')
  process.exit(0)
}
const connus = new Set(git('ls-tree', '-r', '-z', '--name-only', 'HEAD').split('\0'))
const numero = file => files.indexOf(file) + 1
const designer = file => connus.has(file) ? file : `nouveau fichier n° ${numero(file)}`
const refuserFichier = (motif, file, precision = motif) => refuser(`${motif} : ${designer(file)}`, `${precision} : ${file}`)
if (files.length > guard.max_files) refuser(`${files.length} fichiers modifiés (maximum ${guard.max_files})`)

const deniedNames = guard.denied_names.map(p => new RegExp(p, 'iu'))
const deniedNewNames = guard.denied_new_names.map(p => new RegExp(p, 'iu'))
const newFiles = new Set(git(...DIFF, '--name-only', '--diff-filter=A', 'HEAD').split('\n').filter(Boolean))
const segmentsOf = file => file.split('/')
const hasExtension = (file, extensions) => extensions.some(extension => file.toLowerCase().endsWith(extension))
const hasBinaryContent = file => {
  try {
    return lstatSync(file).isFile() && readFileSync(file).includes(0)
  } catch {
    return false
  }
}

for (const file of files) {
  const interdit = guard.denied_paths.find(p => file.startsWith(p))
  if (interdit) refuser(`fichier interdit : ${interdit}`, `fichier interdit : ${file}`)
  else if (!guard.allowed_paths.some(p => file.startsWith(p))) refuserFichier('fichier hors périmètre', file)
  else if (segmentsOf(file).some(segment => deniedNames.some(rule => rule.test(segment)))) refuserFichier('type de fichier interdit', file)
  else if (newFiles.has(file) && deniedNewNames.some(rule => rule.test(segmentsOf(file).at(-1)))) refuserFichier('création de fichier interdite', file)
  else if (newFiles.has(file) && segmentsOf(file).some(segment => /[[\]]|^@|^\(\./u.test(segment))) refuserFichier('dossier dynamique interdit', file, 'dossier dynamique interdit, crée une page par adresse')
  else if (segmentsOf(file).some(segment => segment.startsWith('.'))) refuserFichier('fichier caché interdit', file)
  else if (!hasExtension(file, guard.allowed_extensions)) refuserFichier('extension interdite', file)
}

for (const line of git(...DIFF, '--raw', 'HEAD').split('\n').filter(Boolean)) {
  const [meta, file] = line.split('\t')
  const modes = meta.replace(/^:/, '').split(' ').slice(0, 2)
  if (modes.some(mode => mode === '120000' || mode === '160000')) refuserFichier('lien ou sous-module interdit', file)
}

let changed = 0
const withAddedLines = []
for (const line of git(...DIFF, '--numstat', 'HEAD').split('\n').filter(Boolean)) {
  const [added, removed, ...name] = line.split('\t')
  const file = name.join('\t')
  if (Number(added) > 0) withAddedLines.push(file)
  if ((added === '-' || removed === '-' || hasBinaryContent(file)) && !hasExtension(file, guard.binary_extensions)) refuserFichier('contenu binaire interdit', file)
  changed += (Number(added) || 0) + (Number(removed) || 0)
}
if (changed > guard.max_changed_lines) refuser(`${changed} lignes modifiées (maximum ${guard.max_changed_lines})`)

const addedByFile = new Map()
let currentFile = null
let inHeader = false
for (const line of git(...DIFF, '--unified=0', 'HEAD').split('\n')) {
  if (line.startsWith('diff --git ')) {
    currentFile = null
    inHeader = true
  } else if (inHeader) {
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6).replace(/\t$/u, '')
      addedByFile.set(currentFile, [])
    }
    if (line.startsWith('+++ ') || line.startsWith('@@')) inHeader = false
  } else if (currentFile && line.startsWith('+')) {
    addedByFile.get(currentFile).push(line.slice(1))
  }
}
for (const file of withAddedLines) {
  if (!addedByFile.has(file)) refuserFichier('contenu ajouté non analysable', file)
}
const added = [...addedByFile.values()].flat().join('\n')
const addedText = normaliser(added)
const codeFiles = new RegExp(guard.code_files, 'iu')
const lire = chemin => {
  try {
    return lstatSync(chemin).isFile() ? readFileSync(chemin, 'utf8') : null
  } catch {
    return null
  }
}
const versionDeBase = chemin => {
  if (!connus.has(chemin)) return null
  try {
    return git('show', `HEAD:${chemin}`)
  } catch {
    return null
  }
}
for (const [file, lines] of addedByFile) {
  for (const rule of guard.forbidden_code) {
    if (!rule.all_files && !codeFiles.test(file)) continue
    if (lines.some(l => new RegExp(rule.pattern, rule.flags ?? 'u').test(l))) refuserFichier(`code interdit ajouté (${rule.id})`, file)
  }
  if (codeFiles.test(file)) {
    const contenu = lire(file)
    if (contenu === null) continue
    const lignes = new Map()
    for (const cle of nouveauxConstats(versionDeBase(file), contenu, file, guard, lignes)) {
      const [regle, ...suite] = cle.split(':')
      const motif = regle === 'lien' ? 'lien externe non autorisé' : regle
      const precision = [motif, suite.join(':').slice(0, 100)].filter(Boolean).join(' ')
      const explication = EXPLICATIONS[regle] ? ` : ${EXPLICATIONS[regle]}` : ''
      refuser(`code interdit ajouté (${motif}) : ${designer(file)}`, `code interdit ajouté (${precision}) : ${file}, ligne ${[...lignes.get(cle)].join(', ')}${explication}`)
    }
  } else {
    for (const lien of new Set(lines.flatMap(liensDuTexte))) {
      if (!lienAutorise(lien, guard.liens_autorises)) refuserFichier('lien externe non autorisé', file, `lien externe non autorisé : ${lien}`)
    }
  }
}
for (const rule of guard.secrets) {
  if (new RegExp(rule.pattern, 'u').test(added)) refuser(`secret probable ajouté (${rule.id}), contenu masqué`)
}
for (const rule of guard.forbidden) {
  const match = addedText.match(new RegExp(rule.pattern, 'iu'))
  if (match) refuser(`affirmation interdite ajoutée (${rule.id})`, `affirmation interdite ajoutée (${rule.id}) : « ${match[0]} »`)
}
for (const pattern of guard.signatures) {
  const match = addedText.match(new RegExp(pattern, 'iu'))
  if (match) refuser('signature interdite ajoutée', `signature interdite ajoutée : « ${match[0]} »`)
}
const briefBrut = existsSync('.agent-seo/brief.json') ? lire('.agent-seo/brief.json') : null
if (briefBrut !== null) {
  let brief = null
  try {
    brief = JSON.parse(briefBrut)
  } catch {
    brief = briefBrut
  }
  if (contientExtraitDuBrief(brief, [added])) refuser('extrait du brief recopié dans le site, contenu masqué')
}

publier(`Fichiers modifiés : ${files.length}, lignes : ${changed}`)
files.forEach(f => publier(`  ${designer(f)}`, `  ${f}`))
errors.forEach(([message, precision]) => publier(`ERREUR ${message}`, `ERREUR ${precision}`))
publier(errors.length ? 'ÉCHEC DU CONTRÔLE DE PÉRIMÈTRE' : 'PÉRIMÈTRE CONFORME')
process.exit(errors.length ? 1 : 0)
