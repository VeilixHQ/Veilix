import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect } from './fixtures'
import { PLANS } from '../lib/offres'

const ROOT = join(__dirname, '..', '..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8').replace(/[\u00a0\u202f]/g, ' ')

const ANCIENS_TARIFS = /(?<![\d.,])(?:(?:4[.,]99|5[.,]99|7[.,]75|44[.,]90?|53[.,]88|82[.,]80?|69|93)(?:[.,]00)? ?(?:€|EUR|euros?)|€ ?(?:4\.99|5\.99|7\.75|44\.90?|53\.88|82\.80?|69|93)(?!\d|[.,]\d))|price: '(?:4\.99|5\.99|44\.90|53\.88|69\.00|82\.80)'/
const TARIF_DEMENTI = /(?:6|six) (?:à|to|ou|or) \$?7 ?\$?|\$6 (?:to|or) \$7|6 \$ ou 7 \$/i

type Offre = {
  '@type': string
  name: string
  price: string
  priceCurrency: string
  url: string
  priceSpecification: { '@type': string; price: string; priceCurrency: string; billingDuration: string; unitCode: string }
}

const PUBLICS = ['README.md', 'README.en.md', 'veilix-extension', 'veilix-frontend/app', 'veilix-frontend/components', 'veilix-frontend/content', 'veilix-frontend/lib', 'veilix-frontend/public', 'Backend/app']

function fichiers(path: string): string[] {
  if (!statSync(join(ROOT, path)).isDirectory()) return [path]
  return readdirSync(join(ROOT, path))
    .filter(name => !name.startsWith('.') && name !== 'node_modules')
    .flatMap(name => fichiers(`${path}/${name}`))
}

function sourcesPubliques(): string[] {
  return PUBLICS.flatMap(fichiers).filter(path => /\.(tsx?|jsx?|mjs|json|md|txt|py|html)$/.test(path))
}

async function offres(html: string): Promise<Offre[]> {
  const nodes = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(match => JSON.parse(match[1])['@graph'] ?? []) as { '@type': string; offers?: Offre[] }[]
  return nodes.filter(node => node['@type'] === 'WebApplication').flatMap(node => node.offers ?? [])
}

test('aucun ancien tarif ne reste dans les textes publics', () => {
  const paths = sourcesPubliques()
  expect(paths.length).toBeGreaterThan(100)
  expect(paths.filter(path => ANCIENS_TARIFS.test(read(path)))).toEqual([])
  expect(paths.filter(path => TARIF_DEMENTI.test(read(path)))).toEqual([])
})

test('la recherche des anciens tarifs reconnaît les écritures déjà publiées', () => {
  for (const text of ['4,99 € par mois', '44,90 €/an', '69 € par an', '€69 per year', '5,99 €', '€53.88 / year', '82,80 €', '€93', "price: '53.88'"]) expect(text).toMatch(ANCIENS_TARIFS)
  for (const text of ['4,50 € par mois', '36 € par an', '49 € par an', '€4.50', '€36', '€49', '3 € par mois', '169 €', '€690']) expect(text).not.toMatch(ANCIENS_TARIFS)
})

test('les données structurées donnent le prix, la devise et la durée de chaque offre', async ({ request }) => {
  const [pro, pack] = PLANS.fr
  const montant = (price: string | undefined) => (price ?? '').replace(/[^\d,]/g, '').replace(',', '.')
  const attendus = [
    [Number(montant(pro.monthly?.price)).toFixed(2), 'P1M', 'MON'],
    [Number(montant(pro.yearly.price)).toFixed(2), 'P1Y', 'ANN'],
    [Number(montant(pack.yearly.price)).toFixed(2), 'P1Y', 'ANN'],
  ]
  expect(attendus.map(([prix]) => prix)).toEqual(['4.50', '36.00', '49.00'])
  for (const path of ['/', '/en', '/pricing', '/en/pricing']) {
    const liste = await offres(await (await request.get(path)).text())
    expect(liste.map(offre => [offre.price, offre.priceSpecification.billingDuration, offre.priceSpecification.unitCode]), path).toEqual(attendus)
    for (const offre of liste) {
      expect(offre.priceCurrency, path).toBe('EUR')
      expect(offre.priceSpecification, path).toMatchObject({ '@type': 'UnitPriceSpecification', price: offre.price, priceCurrency: 'EUR' })
      expect(offre.url, path).toBe(`https://veilix.fr${path.startsWith('/en') ? '/en' : ''}/pricing`)
    }
  }
})

test('les textes lus par les moteurs et les IA donnent les mêmes tarifs', () => {
  const llms = read('veilix-frontend/public/llms.txt')
  expect(llms).toContain('Pro 36 € par an, soit 3 € par mois, ou 4,50 € par mois sans engagement annuel')
  expect(llms).toContain('Pro is €36 per year, which is €3 per month, or €4.50 when billed monthly')
  expect(llms).toContain('essai gratuit de 14 jours')
  expect(llms).toContain('14-day free trial')
  expect(read('README.md')).toContain('4,50 € par mois ou 36 € par an (soit 3 € par mois)')
  expect(read('README.en.md')).toContain('€4.50 per month or €36 per year (€3 per month)')
  const faits = read('veilix-frontend/lib/content/faits-verifies.tsx')
  expect(faits).toContain('le plan Pro coûte 36 € par an, soit 3 € par mois, ou 4,50 € par mois sans engagement annuel')
  expect(faits).toContain('the Pro plan costs €36 per year, which is €3 per month, or €4.50 per month without a yearly commitment')
})
