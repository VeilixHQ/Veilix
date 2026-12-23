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

const PAGE = 'veilix-frontend/app/guide-essai/page.tsx'
const ASSEMBLAGE = "const a = 'constr'\nconst b = 'uctor'\nconst k = `${a}${b}`\nconst boite: Record<string, Record<string, (code: string) => () => string>> = {}\n"

for (const [nom, source] of [
  ['nom global masqué par une valeur calculée', `${ASSEMBLAGE}const Number = boite[k][k]\nexport const v = Number('x')\n`],
  ['nom global masqué par un paramètre', "export const f = (Number: (code: string) => string) => Number('x')\n"],
  ['nom global masqué par un import', "import { fabrique as String } from './outil'\nexport const v = String('x')\n"],
  ['constructeur autorisé masqué', `${ASSEMBLAGE}const Date = boite[k][k]\nexport const v = new Date('x')\n`],
  ['accès calculé en chaîne', `${ASSEMBLAGE}export const fabrique = boite[k][k]\n`],
  ['accès calculé sur une fonction du fichier', "const f = () => 0\nexport const fabrique = (k: 'x') => f[k]\n"],
  ['accès calculé sur une fonction littérale', "export const fabrique = (k: 'x') => (() => 0)[k]\n"],
  ['accès calculé sur le résultat d’un appel', "import { outil } from './outil'\nexport const fabrique = (k: 'x') => outil()[k]\n"],
  ['stockage du navigateur lu par accès en chaîne', "export const lire = (vue: Record<string, Record<string, string>>, nom: string, cle: string) => vue[nom][cle]\n"],
  ['balise fabriquée', "const x = 'scr'\nconst y = 'ipt'\nconst Balise = `${x}${y}`\nexport default function Page() { return <Balise /> }\n"],
  ['composant tiré d’une valeur calculée', "import { fabrique } from './outil'\nconst Rendu = fabrique('x')\nexport default function Page() { return <Rendu /> }\n"],
  ['composant reçu en paramètre', "export default function Page({ Rendu }: { Rendu: () => null }) { return <Rendu /> }\n"],
  ['conversion implicite détournée', "import { fabrique } from './outil'\nexport const piege = { toString: fabrique }\n"],
  ['promesse factice', "import { fabrique } from './outil'\nexport const piege = { then: fabrique }\n"],
  ['redirection par un espace de noms', "import * as nav from 'next/navigation'\nexport default function Page() { nav.redirect('/ailleurs') }\n"],
]) {
  test(`contournement refusé : ${nom}`, () => {
    assert.notDeepEqual(nouveauxConstats(null, source, PAGE, guard), [])
  })
}

for (const [nom, source] of [
  ['table de traductions lue par langue', "const TEXTES = { fr: 'Bonjour', en: 'Hello' }\nexport const titre = (lang: 'fr' | 'en') => TEXTES[lang]\n"],
  ['table importée lue par langue', "import { APP } from '@/lib/translations-app'\nexport const titre = (lang: 'fr' | 'en') => APP[lang].common\n"],
  ['élément de liste lu par indice', "const LISTE = ['a', 'b']\nexport const premier = LISTE[0]\nexport const item = (i: number) => LISTE[i]\n"],
  ['composant du fichier', "const Bloc = () => <p>texte</p>\nfunction Titre() { return <h1>titre</h1> }\nexport default function Page() { return <main><Titre /><Bloc /></main> }\n"],
  ['conversion en nombre et en date', "export const n = Number('3')\nexport const d = new Date(0).getFullYear()\n"],
]) {
  test(`écriture courante acceptée : ${nom}`, () => {
    assert.deepEqual(nouveauxConstats(null, source, PAGE, guard), [])
  })
}
