import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { nouveauxConstats } from '../analyse-code.mjs'

const ici = dirname(fileURLToPath(import.meta.url))
const racine = join(ici, '..', '..', '..')
const guard = JSON.parse(readFileSync(join(ici, '..', 'guard.json'), 'utf8'))
const fichiers = execFileSync('git', ['ls-files', '-z', '--', ...guard.allowed_paths], { cwd: racine, encoding: 'utf8' })
  .split('\0')
  .filter(f => new RegExp(guard.code_files, 'iu').test(f) && !guard.denied_paths.some(p => f.startsWith(p)))

test('le dépôt contient des pages de contenu à analyser', () => {
  assert.ok(fichiers.length > 10)
})

for (const fichier of fichiers) {
  const contenu = readFileSync(join(racine, fichier), 'utf8')
  test(`un fichier inchangé ne produit aucun constat : ${fichier}`, () => {
    assert.deepEqual(nouveauxConstats(contenu, contenu, fichier, guard), [])
  })
  if (!contenu.includes("'use client'") && !/(\/route\.ts|cgu\/page\.tsx)$/u.test(fichier)) {
    test(`une page statique comme celles du site serait acceptée en création : ${fichier}`, () => {
      assert.deepEqual(nouveauxConstats(null, contenu, fichier, guard), [])
    })
  }
}
