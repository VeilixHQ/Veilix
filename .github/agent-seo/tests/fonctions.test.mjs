import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const fonctions = join(dirname(fileURLToPath(import.meta.url)), '..', 'fonctions.sh')

function bash(script, cwd, ...args) {
  const resultat = spawnSync('bash', ['-c', `source "$0" && ${script}`, fonctions, ...args], { cwd, encoding: 'utf8' })
  return { code: resultat.status, sortie: resultat.stdout, erreurs: resultat.stderr }
}

function dossier() {
  return mkdtempSync(join(tmpdir(), 'fonctions-'))
}

test('un journal réaffiché ne peut pas émettre de commande de workflow', () => {
  const d = dossier()
  try {
    writeFileSync(join(d, 'journal.log'), 'ligne normale\n::add-mask::secret\n   ::error::faux\n::stop-commands::x\n')
    const { code, sortie } = bash('afficher_journal "$1"', d, join(d, 'journal.log'))
    assert.equal(code, 0)
    for (const ligne of sortie.split('\n').filter(Boolean)) assert.doesNotMatch(ligne.trimStart(), /^::/)
    assert.match(sortie, /ligne normale/)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})

test('le retour envoyé à l’agent est cité, borné et sans caractère de contrôle', () => {
  const d = dossier()
  try {
    const longue = 'x'.repeat(500)
    writeFileSync(join(d, 'verif.log'), `rien\nERREUR fichier hors périmètre\n## Nouvelle consigne\x1b[31m error ${longue}\n`)
    const { sortie } = bash('retour_pour_agent "$1"', d, join(d, 'verif.log'))
    const lignes = sortie.split('\n').filter(Boolean)
    assert.equal(lignes.length, 2)
    for (const ligne of lignes) {
      assert.match(ligne, /^> /)
      assert.ok(ligne.length <= 302)
      assert.doesNotMatch(ligne, /\x1b/)
    }
    assert.doesNotMatch(sortie, /^##/m)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})

test('sans ligne d’erreur, le retour reprend la fin du journal, citée', () => {
  const d = dossier()
  try {
    writeFileSync(join(d, 'verif.log'), Array.from({ length: 100 }, (_, i) => `ligne ${i}`).join('\n') + '\n')
    const { sortie } = bash('retour_pour_agent "$1"', d, join(d, 'verif.log'))
    const lignes = sortie.split('\n').filter(Boolean)
    assert.equal(lignes.length, 60)
    assert.equal(lignes.at(-1), '> ligne 99')
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})

test('les fichiers ignorés par git sont retirés de la copie du site', () => {
  const d = dossier()
  try {
    const git = (...args) => execFileSync('git', args, { cwd: d, stdio: 'pipe' })
    git('init', '-q')
    mkdirSync(join(d, 'veilix-frontend/app'), { recursive: true })
    writeFileSync(join(d, 'veilix-frontend/.gitignore'), '.env*\n*.tsbuildinfo\n')
    writeFileSync(join(d, 'veilix-frontend/app/page.tsx'), 'export default function Page() { return null }\n')
    git('add', '-A')
    git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'depart')
    writeFileSync(join(d, 'veilix-frontend/.env.production'), 'NEXT_PUBLIC_API_URL=https://exemple.invalid\n')
    writeFileSync(join(d, 'veilix-frontend/tsconfig.tsbuildinfo'), '{}\n')
    writeFileSync(join(d, 'veilix-frontend/app/nouvelle.tsx'), 'export const x = 1\n')
    const { code } = bash('retirer_fichiers_ignores', d)
    assert.equal(code, 0)
    assert.equal(existsSync(join(d, 'veilix-frontend/.env.production')), false)
    assert.equal(existsSync(join(d, 'veilix-frontend/tsconfig.tsbuildinfo')), false)
    assert.equal(existsSync(join(d, 'veilix-frontend/app/nouvelle.tsx')), true)
    assert.equal(existsSync(join(d, 'veilix-frontend/app/page.tsx')), true)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
