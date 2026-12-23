import { test, expect } from './fixtures'
import { readEditor } from '../lib/editor'

const COMPLET = {
  LEGAL_NAME: 'Camille EXEMPLE EI',
  LEGAL_ADDRESS: '1 rue de l’Exemple, 00000 Exempleville',
  LEGAL_PHONE: '01 23 45 67 89',
  LEGAL_SIRET: '12345678900012',
  LEGAL_RCS_CITY: 'Exempleville',
}

test('les informations de l’éditeur viennent du serveur', () => {
  expect(readEditor(COMPLET)).toEqual({
    name: 'Camille EXEMPLE EI',
    address: '1 rue de l’Exemple, 00000 Exempleville',
    phone: '01 23 45 67 89',
    phoneHref: 'tel:0123456789',
    siret: '123\u00a0456\u00a0789\u00a000012',
    rcs: 'Exempleville 123\u00a0456\u00a0789',
  })
})

test('une information manquante ou un SIRET invalide laisse le message d’attente', () => {
  expect(readEditor({})).toBeNull()
  for (const champ of Object.keys(COMPLET)) expect(readEditor({ ...COMPLET, [champ]: '  ' })).toBeNull()
  expect(readEditor({ ...COMPLET, LEGAL_SIRET: '1234' })).toBeNull()
})

test('sans informations sur le serveur, la page garde le message d’attente', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/mentions-legales')
  await expect(page.getByText('Les informations relatives à l’éditeur seront publiées au plus tard à l’ouverture du paiement en ligne.')).toHaveCount(2)
  await expect(page.locator('main')).not.toContainText('SIRET')
  expect(pageErrors).toEqual([])
})
