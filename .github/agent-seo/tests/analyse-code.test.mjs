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
  if (!contenu.includes("'use client'") && !/(\/route\.ts|cgu\/page\.tsx|app\/sitemap\.ts|RelatedGuides\.tsx|\[slug\]\/page\.tsx)$/u.test(fichier)) {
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
  ['redirection par un appel facultatif', "import * as nav from 'next/navigation'\nexport default function Page() { nav.redirect?.('/ailleurs') }\n"],
  ['espace de noms de navigation sans appel', "import * as nav from 'next/navigation'\nexport const outils = nav\n"],
  ['routeur lu sur un module relais', "import * as relais from './relais'\nexport default function Page() { relais.useRouter?.() }\n"],
  ['module de navigation réexporté en entier', "export * from 'next/navigation'\n"],
  ['lien assemblé dans l’attribut', "import Link from 'next/link'\nconst a = 'https:/'\nconst b = 'exemple.invalid'\nexport default function Page() { return <Link href={`${a}/${b}`}>x</Link> }\n"],
  ['lien javascript échappé', "export default function Page() { return <a href='java&#115;cript:alert(1)'>x</a> }\n"],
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
  ['lien interne à une valeur', "export default function Page({ slug }: { slug: string }) { return <a href={`/blog/${slug}`}>x</a> }\n"],
  ['ancre à une valeur', "export default function Page({ id }: { id: string }) { return <a href={`#${id}`}>x</a> }\n"],
  ['clé et phrase à plusieurs valeurs', "export default function Page({ a, b }: { a: string; b: string }) { return <p key={`${a}${b}`} aria-label={`${a} (${b})`}>{`${a} : ${b}`}</p> }\n"],
  ['conversion en nombre et en date', "export const n = Number('3')\nexport const d = new Date(0).getFullYear()\n"],
]) {
  test(`écriture courante acceptée : ${nom}`, () => {
    assert.deepEqual(nouveauxConstats(null, source, PAGE, guard), [])
  })
}

const MORCEAUX = "const a = 'htt'\nconst b = 'ps:'\nconst c = '//'\nconst d = 'connexion-veilix.example'\n"
const avecLien = (expression, avant = '') => `import Link from 'next/link'\n${avant}export default function Page() { return <main><Link href={${expression}}>x</Link></main> }\n`

for (const [nom, source] of [
  ['addition de quatre noms', avecLien('a + b + c + d', MORCEAUX)],
  ['addition selon la date', avecLien("new Date().getFullYear() > 2026 ? a + b + c + d : '/beta'", MORCEAUX)],
  ['addition derrière une valeur absente', avecLien("null ?? (a + b + c + d)", MORCEAUX)],
  ['addition rangée dans une constante', avecLien('u', `${MORCEAUX}const u = a + b + c + d\n`)],
  ['addition rangée dans une propriété', avecLien('T.accueil', `${MORCEAUX}const T = { accueil: a + b + c + d }\n`)],
  ['addition rangée dans href', avecLien('LIENS[0].href', `${MORCEAUX}const LIENS = [{ href: a + b + c + d }]\n`)],
  ['addition rangée dans une clé citée', avecLien('T.href', `${MORCEAUX}const T = { ['href']: a + b + c + d }\n`)],
  ['addition rangée dans une table', avecLien('T[0]', `${MORCEAUX}const T = [a + b + c + d]\n`)],
  ['addition sans barre', avecLien('a + b', "const a = '//'\nconst b = 'exemple.invalid'\n")],
  ['ajout sur une variable', "export default function Page() {\n  let href = 'htt'\n  const r = 'ps://exemple.invalid'\n  href += r\n  return <a href={href}>x</a>\n}\n"],
  ['objet d’adresse', avecLien("{ protocol: 'https', hostname: 'exemple.invalid' }")],
  ['objet d’adresse avec chemin', avecLien('{ pathname: a }', "const a = '//exemple'\n")],
  ['objet d’adresse dans une constante', avecLien('cible', "const cible = { protocol: 'https', hostname: 'exemple.invalid' }\n")],
  ['gabarit sans début sûr', avecLien('`${a}-site`', "const a = '//exemple'\n")],
  ['gabarit de deux valeurs', avecLien('`${a}${b}`', "const a = '//exemple'\nconst b = '.invalid'\n")],
  ['gabarit après une barre', avecLien('`/${a}`', "const a = '/exemple.invalid'\n")],
  ['gabarit après une barre inversée', avecLien('`/\\\\${a}`', "const a = 'exemple.invalid'\n")],
  ['gabarit après une base réduite à une barre', avecLien('`${T.baseHref}/${a}`', "const a = 'exemple.invalid'\nconst T = { baseHref: '/' }\n")],
  ['site prolongé par une valeur', avecLien('`${SITE_URL}${a}`', "import { SITE_URL } from '@/lib/seo'\nconst a = '.exemple.invalid'\n")],
  ['faux SITE_URL', avecLien('`${SITE_URL}/x`', "const SITE_URL = 'exemple'\n")],
  ['adresse d’un module modifiable', avecLien('depart', "import { depart } from '@/components/content/adresses'\n")],
  ['propriété d’un module modifiable', avecLien('T.depart', "import { T } from '@/components/content/adresses'\n")],
  ['nom d’adresse pris à une autre propriété', "export function Bloc({ x: href }: { x: string }) { return <a href={href}>x</a> }\n"],
  ['adresse exportée sous un autre nom', `${MORCEAUX}const u = a + b + c + d\nexport { u as href }\n`],
  ['valeur reçue en paramètre', "export function Bloc({ cible }: { cible: string }) { return <a href={cible}>x</a> }\n"],
  ['adresse d’image', "import Image from 'next/image'\nconst a = '//exemple'\nconst b = '.invalid/x.png'\nexport default function Page() { return <Image src={a + b} alt='' /> }\n"],
  ['adresse lue dans searchParams', "export default async function Page({ searchParams }: { searchParams: Promise<{ u: string }> }) {\n  const { u } = await searchParams\n  return <a href={u}>x</a>\n}\n"],
  ['href lu dans searchParams', "export default async function Page(p: { searchParams: Promise<{ href: string }> }) {\n  return <a href={(await p.searchParams).href}>x</a>\n}\n"],
  ['adresse lue dans les propriétés de la page', "export default async function Page(p: object) {\n  return <a href={(await Object.values(p)[1]).href}>x</a>\n}\n"],
  ['adresse lue avec use', "import { use } from 'react'\nexport default function Page(p: { q: Promise<{ href: string }> }) { return <a href={use(p.q).href}>x</a> }\n"],
  ['adresse lue avec useSearchParams', "import { useSearchParams } from 'next/navigation'\nexport default function Page() {\n  const u = useSearchParams().get('u')\n  return <a href={u ?? '/'}>x</a>\n}\n"],
  ['adresse lue dans params', "export default async function Page({ params }: { params: Promise<{ s: string }> }) {\n  const { s } = await params\n  return <a href={s}>x</a>\n}\n"],
  ['URL construite', avecLien('u.href', `${MORCEAUX}const u = new URL(a + b + c + d)\n`)],
  ['fond d’image assemblé', "const a = 'url(https:'\nconst b = '//exemple.invalid/x)'\nexport default function Page() { return <p style={{ backgroundImage: a + b }}>x</p> }\n"],
  ['fond d’image en gabarit', "const a = 'ht'\nexport default function Page() { return <p style={{ backgroundImage: `url(${a}tps://x)` }}>x</p> }\n"],
  ['variable de style assemblée', "const a = 'url(https:'\nconst b = '//exemple.invalid/x)'\nexport default function Page() { return <p style={{ '--fond': a + b }}>x</p> }\n"],
  ['href lu dans params', "export default function Page({ params }: { params: { href: string } }) { return <a href={params.href}>x</a> }\n"],
  ['liste importée étalée', "import { PLUS } from './donnees'\nconst LISTE = [...PLUS, { lien: '/pricing' }]\nexport default function Page() { return <main>{LISTE.map(l => <a key={l.lien} href={l.lien}>x</a>)}</main> }\n"],
  ['valeur importée imbriquée', avecLien('O.un[0].lien', "import { PLUS } from './donnees'\nconst O = { un: PLUS, lien: '/x' }\n")],
  ['objet importé étalé', avecLien('O.lien', "import { PLUS } from './donnees'\nconst O = { lien: '/x', ...PLUS[0] }\n")],
  ['table importée étalée lue par indice', avecLien('T[0]', "import { PLUS } from './donnees'\nconst T = [...PLUS]\n")],
  ['propriété mal nommée d’une constante du fichier', avecLien('T.guide', "const T = { guide: '/guide' }\n")],
  ['base écrite dans le fichier', avecLien('`${t.blogHref}/${d}`', "const d = 'x'\nconst t = { blogHref: '/blog' }\n")],
  ['base par constante', avecLien('`${t.baseHref}/${d}`', "const d = 'exemple.invalid'\nconst barre = '/'\nconst t = { baseHref: barre }\n")],
  ['base en raccourci', avecLien('`${t.baseHref}/${d}`', "const d = 'exemple.invalid'\nconst baseHref = '/'\nconst t = { baseHref }\n")],
  ['base conditionnelle', avecLien('`${t.baseHref}/${d}`', "const d = 'exemple.invalid'\nconst t = { baseHref: d ? '/' : '/y' }\n")],
  ['base reçue par un composant', "const d = 'exemple.invalid'\nfunction L(p: { baseHref: string }) { return <a href={`${p.baseHref}/${d}`}>x</a> }\nexport default function Page() { return <L baseHref='/' /> }\n"],
  ['base réduite à un caractère invisible', avecLien('`${t.baseHref}/${d}`', "const d = '/exemple.invalid'\nconst t = { baseHref: '\\u0001' }\n")],
  ['caractère invisible devant un hôte', avecLien("'\\u0001//exemple'")],
  ['adresse canonique assemblée', `${MORCEAUX}export const metadata = { alternates: { canonical: a + b + c + d } }\n`],
  ['chemin par accesseur', `${MORCEAUX}export const T = { get path() { return a + b + c + d } }\n`],
  ['chemin par attribut', `${MORCEAUX}import { localizedHref } from '@/lib/i18n-routes'\nfunction Ligne(guide: { path: string }) { return <p>{guide.path}</p> }\nexport default function Page() { return <Ligne path={a + b + c + d} /> }\n`],
  ['courriel par accesseur', `${MORCEAUX}export const T = { get email() { return a + b + c + d } }\n`],
  ['courriel par attribut', `${MORCEAUX}function Ligne(item: { email: string }) { return <p>{item.email}</p> }\nexport default function Page() { return <Ligne email={a + b + c + d} /> }\n`],
  ['courriel conditionnel étranger', "export const T = { email: new Date().getFullYear() > 2026 ? 'x@exemple.invalid' : 'contact@veilix.fr' }\n"],
  ['courriel avec copie étrangère', "export const T = { email: 'contact@veilix.fr?bcc=x%40exemple.invalid' }\n"],
  ['adresse canonique par accesseur', `${MORCEAUX}export const metadata = { alternates: { get canonical() { return a + b + c + d } } }\n`],
  ['courriel étranger', "export default function Page() { return <a href='mailto:contact@exemple.invalid'>x</a> }\n"],
]) {
  test(`adresse calculée refusée : ${nom}`, () => {
    assert.notDeepEqual(nouveauxConstats(null, source, PAGE, guard), [])
  })
}

for (const [nom, source] of [
  ['prix par mois', "export const prix = (n: number) => `${n}/mois`\n"],
  ['prix avec centimes', "export const prix = (n: number) => `${n}.00 €`\n"],
  ['nom suivi d’un détail', "export const titre = (nom: string) => `${nom}: détail`\n"],
  ['date', "export const date = (j: number, m: number) => `${j}/${m}`\n"],
  ['somme', "export const somme = (x: number, y: number) => x + y\n"],
  ['chemin complété', avecLien('`/blog/${slug}`', "const slug = 'x'\n")],
  ['ancre', avecLien('`#${id}`', "const id = 'x'\n")],
  ['adresse du site', avecLien('`${SITE_URL}/guide`', "import { SITE_URL } from '@/lib/seo'\n")],
  ['liste de liens', "import Link from 'next/link'\nconst LIENS = [{ href: '/pricing', label: 'Tarifs' }, { href: 'https://www.cnil.fr/fr', label: 'CNIL' }]\nexport default function Page() { return <ul>{LIENS.map(l => <li key={l.href}><Link href={l.href}>{l.label}</Link></li>)}</ul> }\n"],
  ['liste de liens décomposée', "const LIENS = [{ href: '/pricing', label: 'Tarifs' }]\nexport default function Page() { return <ul>{LIENS.map(({ href, label }) => <li key={href}><a href={href}>{label}</a></li>)}</ul> }\n"],
  ['table d’adresses par langue', "const T = { fr: '/guide', en: '/en/guide' }\nexport function Bloc({ lang }: { lang: 'fr' | 'en' }) { return <a href={T[lang]}>x</a> }\n"],
  ['choix entre deux adresses', "export function Bloc({ fr }: { fr: boolean }) { return <a href={fr ? '/guide' : '/en/guide'}>x</a> }\n"],
  ['adresse localisée', avecLien("localizedHref('/beta', 'fr')", "import { localizedHref } from '@/lib/i18n-routes'\n")],
  ['image importée', "import Image from 'next/image'\nimport visuel from './visuel.png'\nexport default function Page() { return <Image src={visuel} alt='' /> }\n"],
  ['adresse d’un composant qui reçoit href', "export function Bloc({ href }: { href: string }) { return <a href={href}>x</a> }\n"],
  ['texte qui cite le site', "export const captures = { url: 'veilix.fr : Mes alias' }\n"],
  ['liste d’adresses localisées', "import { localizedHref } from '@/lib/i18n-routes'\nconst GUIDES = [{ href: '/temp-mail' }]\nexport function Bloc() { return <ul>{GUIDES.map(guide => <li key={guide.href}><a href={localizedHref(guide.href, 'fr')}>x</a></li>)}</ul> }\n"],
  ['adresse canonique', "const path = '/guide'\nexport const metadata = { alternates: { canonical: path } }\n"],
  ['libellé de courriel', "export const T = { fr: { email: 'E-mail\\u00a0:' }, en: { email: 'E-mail :' } }\n"],
  ['courriel repris d’une propriété email', "const T = { fr: { email: 'contact@veilix.fr' }, en: { email: 'support@veilix.fr' } }\nexport const infos = (l: 'fr' | 'en') => ({ email: T[l].email })\n"],
  ['alias de démonstration', "export const T = { email: 'x7k2m9pl4q@alias.veilix.fr' }\n"],
  ['courriel de Veilix', "export default function Page() { return <a href='mailto:contact@veilix.fr'>x</a> }\n"],
  ['phrase sur le protocole', "export const texte = 'Vérifiez que l’adresse commence par https:// et non http: seul'\n"],
]) {
  test(`adresse sûre ou texte ordinaire accepté : ${nom}`, () => {
    assert.deepEqual(nouveauxConstats(null, source, PAGE, guard), [])
  })
}

test('remplacer une adresse calculée par une autre dans une page existante est refusé', () => {
  const page = expression => `const a = 'x'\nconst b = 'y'\nexport default function Page() { return <a href={${expression}}>x</a> }\n`
  assert.notDeepEqual(nouveauxConstats(page('a'), page('a + b'), PAGE, guard), [])
})

test('un chemin assemblé glissé dans la liste existante de RelatedGuides est refusé', () => {
  const fichier = 'veilix-frontend/components/content/RelatedGuides.tsx'
  const avant = readFileSync(join(racine, fichier), 'utf8')
  const apres = avant.replace("path: '/temp-mail'", "path: new Date().getFullYear() > 2026 ? a + b : '/temp-mail'").replace('const GUIDES', "const a = '//'\nconst b = 'exemple.invalid'\nconst GUIDES")
  assert.notEqual(avant, apres)
  assert.notDeepEqual(nouveauxConstats(avant, apres, fichier, guard), [])
})

for (const [nom, remplacante] of [
  ['constante', "const startHref = (..._: unknown[]) => a + b"],
  ['fonction', "function startHref(..._: unknown[]) { return a + b }"],
  ['module modifiable', "import { startHref } from './depart'"],
]) {
  test(`la fonction d’adresse existante de la page À propos ne peut pas être remplacée : ${nom}`, () => {
    const fichier = 'veilix-frontend/app/a-propos/page.tsx'
    const avant = readFileSync(join(racine, fichier), 'utf8')
    const apres = `${avant.replace(/^import \{ startHref \} from .*$/mu, remplacante)}\nconst a = '//'\nconst b = 'exemple.invalid'\n`
    assert.ok(apres.includes(remplacante))
    assert.notDeepEqual(nouveauxConstats(avant, apres, fichier, guard).filter(c => c.startsWith('adresse_calculee')), [])
  })
}

test('un courriel assemblé pour la page Contact est refusé', () => {
  const fichier = 'veilix-frontend/lib/translations-pages.ts'
  const avant = readFileSync(join(racine, fichier), 'utf8')
  const apres = avant.replace("email: 'contact@veilix.fr'", 'email: a + b')
  assert.notEqual(avant, apres)
  assert.notDeepEqual(nouveauxConstats(avant, apres, fichier, guard), [])
})
