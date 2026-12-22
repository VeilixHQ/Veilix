import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { nouveauxConstats } from './analyse-code.mjs'
import { contientExtraitDuBrief, lienAutorise, liensDuTexte, normaliser } from './commun.mjs'

const guard = JSON.parse(readFileSync(new URL('./guard.json', import.meta.url), 'utf8'))
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1' }
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.attributesFile=/dev/null', '-c', 'diff.external=', '-c', 'core.quotePath=false']
const DIFF = ['diff', '--no-renames', '--no-ext-diff', '--no-textconv', '--text']
const git = (...args) => execFileSync('git', [...SAFE, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env })
const errors = []

git('add', '--intent-to-add', '--all')
const files = git(...DIFF, '--name-only', 'HEAD').split('\n').filter(Boolean)
if (files.length === 0) {
  console.log('AUCUN CHANGEMENT')
  process.exit(0)
}
if (files.length > guard.max_files) errors.push(`${files.length} fichiers modifiés (maximum ${guard.max_files})`)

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
  if (guard.denied_paths.some(p => file.startsWith(p))) errors.push(`fichier interdit : ${file}`)
  else if (!guard.allowed_paths.some(p => file.startsWith(p))) errors.push(`fichier hors périmètre : ${file}`)
  else if (segmentsOf(file).some(segment => deniedNames.some(rule => rule.test(segment)))) errors.push(`type de fichier interdit : ${file}`)
  else if (newFiles.has(file) && deniedNewNames.some(rule => rule.test(segmentsOf(file).at(-1)))) errors.push(`création de fichier interdite : ${file}`)
  else if (segmentsOf(file).some(segment => segment.startsWith('.'))) errors.push(`fichier caché interdit : ${file}`)
  else if (!hasExtension(file, guard.allowed_extensions)) errors.push(`extension interdite : ${file}`)
}

for (const line of git(...DIFF, '--raw', 'HEAD').split('\n').filter(Boolean)) {
  const [meta, file] = line.split('\t')
  const modes = meta.replace(/^:/, '').split(' ').slice(0, 2)
  if (modes.some(mode => mode === '120000' || mode === '160000')) errors.push(`lien ou sous-module interdit : ${file}`)
}

let changed = 0
const withAddedLines = []
for (const line of git(...DIFF, '--numstat', 'HEAD').split('\n').filter(Boolean)) {
  const [added, removed, ...name] = line.split('\t')
  const file = name.join('\t')
  if (Number(added) > 0) withAddedLines.push(file)
  if ((added === '-' || removed === '-' || hasBinaryContent(file)) && !hasExtension(file, guard.binary_extensions)) errors.push(`contenu binaire interdit : ${file}`)
  changed += (Number(added) || 0) + (Number(removed) || 0)
}
if (changed > guard.max_changed_lines) errors.push(`${changed} lignes modifiées (maximum ${guard.max_changed_lines})`)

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
  if (!addedByFile.has(file)) errors.push(`contenu ajouté non analysable : ${file}`)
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
  try {
    return git('show', `HEAD:${chemin}`)
  } catch {
    return null
  }
}
for (const [file, lines] of addedByFile) {
  for (const rule of guard.forbidden_code) {
    if (!rule.all_files && !codeFiles.test(file)) continue
    if (lines.some(l => new RegExp(rule.pattern, rule.flags ?? 'u').test(l))) errors.push(`code interdit ajouté (${rule.id}) : ${file}`)
  }
  if (codeFiles.test(file)) {
    const contenu = lire(file)
    if (contenu === null) continue
    for (const cle of nouveauxConstats(versionDeBase(file), contenu, file, guard)) {
      const [regle, ...detail] = cle.split(':')
      const precision = regle === 'lien' ? `lien externe non autorisé ${detail.join(':')}` : [regle, ...detail].join(' ')
      errors.push(`code interdit ajouté (${precision}) : ${file}`)
    }
  } else {
    for (const lien of new Set(lines.flatMap(liensDuTexte))) {
      if (!lienAutorise(lien, guard.liens_autorises)) errors.push(`lien externe non autorisé : ${lien} (${file})`)
    }
  }
}
const summary = lire('.agent-seo/summary.md') ?? ''
for (const rule of guard.secrets) {
  if (new RegExp(rule.pattern, 'u').test(`${added}\n${summary}`)) errors.push(`secret probable ajouté (${rule.id}), contenu masqué`)
}
for (const rule of guard.forbidden) {
  const match = addedText.match(new RegExp(rule.pattern, 'iu'))
  if (match) errors.push(`affirmation interdite ajoutée (${rule.id}) : « ${match[0]} »`)
}
for (const pattern of guard.signatures) {
  const match = addedText.match(new RegExp(pattern, 'iu'))
  if (match) errors.push(`signature interdite ajoutée : « ${match[0]} »`)
}
const resume = normaliser(summary)
for (const lien of new Set(liensDuTexte(summary))) {
  if (!lienAutorise(lien, guard.liens_autorises)) errors.push(`lien externe non autorisé dans le résumé : ${lien}`)
}
for (const regle of [...guard.forbidden, ...guard.resume_interdit]) {
  if (new RegExp(regle.pattern, 'iu').test(resume)) errors.push(`résumé refusé (${regle.id})`)
}
for (const pattern of guard.signatures) {
  if (new RegExp(pattern, 'iu').test(resume)) errors.push('signature interdite dans le résumé')
}
const briefBrut = existsSync('.agent-seo/brief.json') ? lire('.agent-seo/brief.json') : null
if (briefBrut !== null) {
  let brief = null
  try {
    brief = JSON.parse(briefBrut)
  } catch {
    brief = briefBrut
  }
  if (contientExtraitDuBrief(brief, [added, summary])) errors.push('extrait du brief recopié dans le site ou dans le résumé, contenu masqué')
}

console.log(`Fichiers modifiés : ${files.length}, lignes : ${changed}`)
files.forEach(f => console.log(`  ${f}`))
errors.forEach(e => console.log(`ERREUR ${e}`))
console.log(errors.length ? 'ÉCHEC DU CONTRÔLE DE PÉRIMÈTRE' : 'PÉRIMÈTRE CONFORME')
process.exit(errors.length ? 1 : 0)
