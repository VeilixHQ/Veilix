import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const guard = JSON.parse(readFileSync(new URL('./guard.json', import.meta.url), 'utf8'))
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1' }
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.attributesFile=/dev/null']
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

for (const file of files) {
  if (guard.denied_paths.some(p => file.startsWith(p))) errors.push(`fichier interdit : ${file}`)
  else if (!guard.allowed_paths.some(p => file.startsWith(p))) errors.push(`fichier hors périmètre : ${file}`)
  else if (file.split('/').some(part => part.startsWith('.'))) errors.push(`fichier caché interdit : ${file}`)
  else if (guard.denied_names.some(pattern => new RegExp(pattern, 'u').test(file.split('/').pop()))) errors.push(`type de fichier interdit : ${file}`)
  else if (!guard.allowed_extensions.some(extension => file.toLowerCase().endsWith(extension))) errors.push(`extension interdite : ${file}`)
}

for (const line of git(...DIFF, '--raw', 'HEAD').split('\n').filter(Boolean)) {
  const [meta, file] = line.split('\t')
  const modes = meta.split(' ').slice(0, 2)
  if (modes.some(mode => mode.endsWith('120000') || mode.endsWith('160000'))) errors.push(`lien ou sous-module interdit : ${file}`)
}

let changed = 0
for (const line of git(...DIFF, '--numstat', 'HEAD').split('\n').filter(Boolean)) {
  const [added, removed] = line.split('\t')
  changed += (Number(added) || 0) + (Number(removed) || 0)
}
if (changed > guard.max_changed_lines) errors.push(`${changed} lignes modifiées (maximum ${guard.max_changed_lines})`)

const added = git(...DIFF, '--unified=0', 'HEAD').split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).join('\n')
for (const rule of guard.forbidden) {
  const match = added.match(new RegExp(rule.pattern, 'iu'))
  if (match) errors.push(`affirmation interdite ajoutée (${rule.id}) : « ${match[0]} »`)
}
for (const rule of guard.forbidden_code) {
  const match = added.match(new RegExp(rule.pattern, 'u'))
  if (match) errors.push(`code interdit ajouté (${rule.id}) : « ${match[0]} »`)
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
