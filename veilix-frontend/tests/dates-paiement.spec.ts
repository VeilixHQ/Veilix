import { expect, test } from '@playwright/test'
import { dateApres, type Periode } from '../components/paiement/format'

const CAS: [Periode, [number, number, number], [number, number, number]][] = [
  ['month', [2027, 1, 5], [2027, 2, 5]],
  ['month', [2027, 1, 31], [2027, 2, 28]],
  ['month', [2028, 1, 31], [2028, 2, 29]],
  ['month', [2027, 5, 31], [2027, 6, 30]],
  ['month', [2027, 12, 31], [2028, 1, 31]],
  ['year', [2027, 2, 1], [2028, 2, 1]],
  ['year', [2028, 2, 29], [2029, 2, 28]],
]

for (const [periode, [annee, mois, jour], attendu] of CAS) {
  test(`un abonnement ${periode === 'month' ? 'mensuel' : 'annuel'} pris le ${jour}/${mois}/${annee} se renouvelle au bon jour`, () => {
    const date = new Date(dateApres(periode, new Date(annee, mois - 1, jour, 15, 30).getTime()) * 1000)
    expect([date.getFullYear(), date.getMonth() + 1, date.getDate()]).toEqual(attendu)
    expect([date.getHours(), date.getMinutes()]).toEqual([15, 30])
  })
}
