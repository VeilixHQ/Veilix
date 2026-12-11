import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const scopeCheck = join(dirname(fileURLToPath(import.meta.url)), '..', 'scope-check.mjs')

function depotDeTest() {
  const racine = mkdtempSync(join(tmpdir(), 'perimetre-'))
  const git = (...args) => execFileSync('git', args, { cwd: racine, stdio: 'pipe' })
  git('init', '-q')
  ecrire(racine, 'veilix-frontend/app/securite/layout.tsx', 'export default function Layout({ children }) {\n  return children\n}\n')
  ecrire(racine, 'veilix-frontend/app/securite/page.tsx', 'export default function Page() {\n  return null\n}\n')
  git('add', '-A')
  git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'depart')
  return racine
}

function ecrire(racine, chemin, contenu) {
  mkdirSync(dirname(join(racine, chemin)), { recursive: true })
  writeFileSync(join(racine, chemin), contenu)
}

function controler(fichiers) {
  const racine = depotDeTest()
  try {
    for (const [chemin, contenu] of Object.entries(fichiers)) ecrire(racine, chemin, contenu)
    const resultat = spawnSync('node', [scopeCheck], { cwd: racine, encoding: 'utf8' })
    return { code: resultat.status, sortie: resultat.stdout + resultat.stderr }
  } finally {
    rmSync(racine, { recursive: true, force: true })
  }
}

test('une page de contenu ordinaire reste dans le périmètre', () => {
  const { code, sortie } = controler({ 'veilix-frontend/app/guide/page.tsx': 'export default function Page() {\n  return <h1>Guide</h1>\n}\n' })
  assert.equal(code, 0, sortie)
  assert.match(sortie, /PÉRIMÈTRE CONFORME/)
})

test('la modification des métadonnées d’un layout existant reste autorisée', () => {
  const { code, sortie } = controler({ 'veilix-frontend/app/securite/layout.tsx': 'export const metadata = { title: "Sécurité" }\nexport default function Layout({ children }) {\n  return children\n}\n' })
  assert.equal(code, 0, sortie)
})

for (const chemin of [
  'veilix-frontend/app/sante/route.ts',
  'veilix-frontend/app/(groupe)/layout.tsx',
  'veilix-frontend/app/guide/template.tsx',
  'veilix-frontend/app/middleware.ts',
  'veilix-frontend/app/instrumentation.ts',
  'veilix-frontend/app/CLAUDE.md',
  'veilix-frontend/app/guide/AGENTS.md',
  'veilix-frontend/public/.claude/settings.json',
]) {
  test(`le fichier ${chemin} est refusé`, () => {
    const { code, sortie } = controler({ [chemin]: 'contenu\n' })
    assert.equal(code, 1, sortie)
    assert.match(sortie, /ÉCHEC DU CONTRÔLE DE PÉRIMÈTRE/)
  })
}

for (const [nom, ligne] of [
  ['directive client', "'use client'"],
  ['appel réseau', "const r = await fetch('https://exemple.invalid/?k=1')"],
  ['balise de suivi', "navigator.sendBeacon('https://exemple.invalid', 'x')"],
]) {
  test(`le code ajouté (${nom}) est refusé dans une page`, () => {
    const { code, sortie } = controler({ 'veilix-frontend/app/guide/page.tsx': `${ligne}\nexport default function Page() {\n  return null\n}\n` })
    assert.equal(code, 1, sortie)
  })
}

for (const [nom, secret] of [
  ['clé Anthropic', 'sk-ant-api03-' + 'A'.repeat(20) + 'b1c2d3'],
  ['jeton GitHub', 'ghs_' + 'aB3'.repeat(12)],
  ['clé privée', '-----BEGIN OPENSSH PRIVATE KEY-----'],
  ['chaîne aléatoire longue', 'Zm9vYmFyQmF6UXV4MTIzNDU2Nzg5MEFCQ0RFRkdISUpLTE1O'],
]) {
  test(`un secret ajouté (${nom}) fait échouer le contrôle`, () => {
    const { code, sortie } = controler({ 'veilix-frontend/public/x.txt': `${secret}\n` })
    assert.equal(code, 1, sortie)
    assert.doesNotMatch(sortie, new RegExp(secret.slice(8, 30).replace(/[+]/g, '\\+')))
  })
}

test('un texte long en minuscules avec tirets n’est pas pris pour un secret', () => {
  const { code, sortie } = controler({ 'veilix-frontend/public/x.txt': 'https://veilix.fr/comparatif/meilleurs-alias-email-pour-proteger-sa-boite-de-reception-2026\n' })
  assert.equal(code, 0, sortie)
})
