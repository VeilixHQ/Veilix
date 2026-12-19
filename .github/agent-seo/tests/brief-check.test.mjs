import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const briefCheck = join(dirname(fileURLToPath(import.meta.url)), '..', 'brief-check.mjs')

function verifier(contenu) {
  const dossier = mkdtempSync(join(tmpdir(), 'brief-'))
  try {
    const chemin = join(dossier, 'brief.json')
    writeFileSync(chemin, contenu)
    const resultat = spawnSync('node', [briefCheck, chemin], { encoding: 'utf8' })
    return { code: resultat.status, sortie: resultat.stdout + resultat.stderr }
  } finally {
    rmSync(dossier, { recursive: true, force: true })
  }
}

test('un brief JSON ordinaire est accepté', () => {
  const { code, sortie } = verifier(JSON.stringify({ mots_cles: ['alias email'], audit: { pages: 12 } }))
  assert.equal(code, 0, sortie)
})

for (const [nom, contenu] of [
  ['texte qui n’est pas du JSON', '<html>page d’erreur</html>'],
  ['tableau au lieu d’un objet', '[1, 2, 3]'],
  ['fichier trop gros', JSON.stringify({ texte: 'a'.repeat(1_100_000) })],
  ['chaîne trop longue', JSON.stringify({ texte: 'a'.repeat(30_000) })],
  ['imbrication trop profonde', `${'{"a":'.repeat(40)}1${'}'.repeat(40)}`],
]) {
  test(`un brief invalide (${nom}) est refusé`, () => {
    const { code, sortie } = verifier(contenu)
    assert.equal(code, 1, sortie)
    assert.match(sortie, /brief refusé/i)
  })
}
