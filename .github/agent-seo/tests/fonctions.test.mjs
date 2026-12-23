import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

test('le titre et le corps de la demande ne reprennent jamais le résumé de l’agent', () => {
  const d = dossier()
  try {
    const git = (...args) => execFileSync('git', args, { cwd: d, stdio: 'pipe' })
    git('init', '-q')
    writeFileSync(join(d, '.gitignore'), '.agent-seo/\n')
    git('add', '-A')
    git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'depart')
    mkdirSync(join(d, '.agent-seo'))
    mkdirSync(join(d, 'veilix-frontend/app/guide'), { recursive: true })
    writeFileSync(join(d, '.agent-seo/summary.md'), 'SEO : organique 412\n- viser les comptes pros\n')
    writeFileSync(join(d, 'veilix-frontend/app/guide/page.tsx'), 'export const x = 1\n')
    writeFileSync(join(d, 'veilix-frontend/app/@quelquun `x`.txt'), 'x\n')
    git('add', '-A')
    const { code, erreurs } = bash('composer_demande .agent-seo', d)
    assert.equal(code, 0, erreurs)
    assert.equal(readFileSync(join(d, '.agent-seo/title'), 'utf8'), 'SEO : améliorations du référencement')
    assert.equal(readFileSync(join(d, '.agent-seo/body'), 'utf8'), 'Fichiers modifiés :\n- nom de fichier non affiché\n- `veilix-frontend/app/guide/page.tsx`\n')
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})

test('la sortie d’un outil ne va que dans le fichier de détail', () => {
  const d = dossier()
  try {
    const { code, sortie, erreurs } = bash('DETAIL="$1"; discret bash -c "echo organique-412; echo inscriptions-87 >&2; exit 3"', d, join(d, 'detail.log'))
    assert.equal(code, 1)
    assert.doesNotMatch(sortie + erreurs, /412|87/)
    assert.match(sortie, /détail non affiché/)
    assert.match(readFileSync(join(d, 'detail.log'), 'utf8'), /organique-412\ninscriptions-87/)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})

test('un contrôle qui s’arrête sans conclure est annoncé', () => {
  const d = dossier()
  try {
    const coupe = bash('conclure "^FINI" bash -c "echo debut; exit 7"', d)
    assert.equal(coupe.code, 7)
    assert.match(coupe.sortie, /debut\nContrôle interrompu, code 7/)
    const muet = bash('conclure "^FINI" bash -c "echo debut"', d)
    assert.equal(muet.code, 1)
    assert.match(muet.sortie, /Contrôle interrompu, code 0/)
    const complet = bash('conclure "^FINI" bash -c "echo FINI; exit 1"', d)
    assert.equal(complet.code, 1)
    assert.doesNotMatch(complet.sortie, /interrompu/)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})

test('un échec d’outil montre les codes et les lignes, jamais le texte du code', () => {
  const d = dossier()
  try {
    writeFileSync(join(d, 'sortie.txt'), [
      "app/organique-412/page.tsx(12,5): error TS2322: Type '\"viser-pros\"' is not assignable",
      '  14:7   error  organique 412 is assigned  @typescript-eslint/no-unused-vars',
      '  15:1   error  viser les pros  react/organique-412',
      "  16:1   error  Definition for rule 'react/viser-pros' not found  react/viser-pros",
      '  17:3   error  Parsing error: Unexpected token viser',
    ].join('\n'))
    const { code, sortie } = bash('DETAIL="$1"; discret bash -c "cat sortie.txt; exit 1"', d, join(d, 'detail.log'))
    assert.equal(code, 1)
    assert.match(sortie, /ligne 12, TS2322/)
    assert.match(sortie, /ligne 14, @typescript-eslint\/no-unused-vars/)
    assert.match(sortie, /ligne 17, erreur de syntaxe/)
    assert.doesNotMatch(sortie, /412|viser|organique/)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
