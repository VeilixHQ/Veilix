import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const guard = JSON.parse(readFileSync(new URL('./guard.json', import.meta.url), 'utf8'))
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const errors = []

execFileSync('git', ['add', '--intent-to-add', '--all'])
const files = git('diff', '--no-renames', '--name-only', 'HEAD').split('\n').filter(Boolean)
if (files.length === 0) {
  console.log('AUCUN CHANGEMENT')
  process.exit(0)
}
if (files.length > guard.max_files) errors.push(`${files.length} fichiers modifiés (maximum ${guard.max_files})`)

const deniedNames = guard.denied_names.map(p => new RegExp(p, 'iu'))
const deniedNewNames = guard.denied_new_names.map(p => new RegExp(p, 'iu'))
const newFiles = new Set(git('diff', '--no-renames', '--name-only', '--diff-filter=A', 'HEAD').split('\n').filter(Boolean))
const segmentsOf = file => file.split('/')

for (const file of files) {
  if (guard.denied_paths.some(p => file.startsWith(p))) errors.push(`fichier interdit : ${file}`)
  else if (!guard.allowed_paths.some(p => file.startsWith(p))) errors.push(`fichier hors périmètre : ${file}`)
  else if (segmentsOf(file).some(segment => deniedNames.some(rule => rule.test(segment)))) errors.push(`type de fichier interdit : ${file}`)
  else if (newFiles.has(file) && deniedNewNames.some(rule => rule.test(segmentsOf(file).at(-1)))) errors.push(`création de fichier interdite : ${file}`)
}

let changed = 0
for (const line of git('diff', '--no-renames', '--numstat', 'HEAD').split('\n').filter(Boolean)) {
  const [added, removed] = line.split('\t')
  changed += (Number(added) || 0) + (Number(removed) || 0)
}
if (changed > guard.max_changed_lines) errors.push(`${changed} lignes modifiées (maximum ${guard.max_changed_lines})`)

const addedByFile = new Map()
let currentFile = null
for (const line of git('diff', '--no-renames', '--unified=0', 'HEAD').split('\n')) {
  if (line.startsWith('+++ ')) {
    currentFile = line.startsWith('+++ b/') ? line.slice(6) : null
    if (currentFile) addedByFile.set(currentFile, [])
  } else if (currentFile && line.startsWith('+')) {
    addedByFile.get(currentFile).push(line.slice(1))
  }
}
const added = [...addedByFile.values()].flat().join('\n')
const codeFiles = new RegExp(guard.code_files, 'iu')
for (const [file, lines] of addedByFile) {
  if (!codeFiles.test(file)) continue
  for (const rule of guard.forbidden_code) {
    if (lines.some(l => new RegExp(rule.pattern, 'u').test(l))) errors.push(`code interdit ajouté (${rule.id}) : ${file}`)
  }
}
for (const rule of guard.secrets) {
  if (new RegExp(rule.pattern, 'u').test(added)) errors.push(`secret probable ajouté (${rule.id}), contenu masqué`)
}
for (const rule of guard.forbidden) {
  const match = added.match(new RegExp(rule.pattern, 'iu'))
  if (match) errors.push(`affirmation interdite ajoutée (${rule.id}) : « ${match[0]} »`)
}
for (const pattern of guard.signatures) {
  const match = added.match(new RegExp(pattern, 'iu'))
  if (match) errors.push(`signature interdite ajoutée : « ${match[0]} »`)
}

console.log(`Fichiers modifiés : ${files.length}, lignes : ${changed}`)
files.forEach(f => console.log(`  ${f}`))
errors.forEach(e => console.log(`ERREUR ${e}`))
console.log(errors.length ? 'ÉCHEC DU CONTRÔLE DE PÉRIMÈTRE' : 'PÉRIMÈTRE CONFORME')
process.exit(errors.length ? 1 : 0)
