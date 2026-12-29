import { Button, Notice } from '@/components/ui'
import { ApiError, type ResultatRetractation } from '@/lib/api'
import type { OffreId, TextesRetractation } from '@/lib/retractation'
import './retractation.css'

export type ErreurRetractation = keyof TextesRetractation['errors']
export type Accuse = { resultat: ResultatRetractation; nom: string; email: string; offre: OffreId | null; souscrit: string | null }

export function jour(iso: string, t: TextesRetractation) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function moment(iso: string, t: TextesRetractation) {
  return `${new Date(iso).toLocaleString(t.locale, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })} (${t.parisTime})`
}

export function montant(centimes: number, devise: string, t: TextesRetractation) {
  return new Intl.NumberFormat(t.locale, { style: 'currency', currency: devise }).format(centimes / 100)
}

export function erreurDe(cause: unknown): ErreurRetractation {
  if (!(cause instanceof ApiError)) return 'unknown'
  const statut = cause.status
  if (statut === 409) return 'expired'
  if (statut === 422) return 'invalid'
  if (statut === 429) return 'limited'
  return 'failed'
}

export function contratDe(offre: OffreId | null, souscrit: string | null, t: TextesRetractation): [string, string] {
  const nom = offre ? t.offers[offre] : t.unknownOffer
  return [t.contract, souscrit ? `${nom}, ${t.subscribedOn.toLowerCase()} ${jour(souscrit, t)}` : nom]
}

function lignesDe(accuse: Accuse, t: TextesRetractation): [string, string][] {
  return [
    [t.name, accuse.nom],
    contratDe(accuse.offre, accuse.souscrit, t),
    [t.sentOn, moment(accuse.resultat.submitted_at, t)],
    [t.email, accuse.email],
  ]
}

export function issueDe({ resultat }: Accuse, t: TextesRetractation) {
  if (resultat.status === 'received') return t.received
  return resultat.refunded > 0 ? t.doneRefund(montant(resultat.refunded, resultat.currency, t)) : t.doneNoRefund
}

function telecharger(accuse: Accuse, t: TextesRetractation) {
  const contenu = [`Veilix, ${t.receiptTitle}`, '', t.statement, '', ...lignesDe(accuse, t).map(([nom, valeur]) => `${nom}${t.colon}${valeur}`), '', issueDe(accuse, t), ''].join('\n')
  const url = URL.createObjectURL(new Blob([contenu], { type: 'text/plain;charset=utf-8' }))
  const lien = document.createElement('a')
  lien.href = url
  lien.download = `${t.fileName}-${accuse.resultat.submitted_at.slice(0, 10)}.txt`
  document.body.append(lien)
  lien.click()
  lien.remove()
  URL.revokeObjectURL(url)
}

export function Faits({ lignes }: { lignes: [string, string][] }) {
  return (
    <dl className="retract__facts">
      {lignes.map(([nom, valeur]) => <div key={nom}><dt>{nom}</dt><dd>{valeur}</dd></div>)}
    </dl>
  )
}

export function AccuseRecu({ accuse, t }: { accuse: Accuse; t: TextesRetractation }) {
  return (
    <>
      {!accuse.resultat.receipt_sent && <Notice tone="warn">{t.receiptFailed}</Notice>}
      <section className="doc-card">
        <h2 className="doc-card__title">{t.receiptTitle}</h2>
        <Faits lignes={lignesDe(accuse, t)} />
        {accuse.resultat.receipt_sent && <p className="retract__privacy">{t.receiptSent(accuse.email)}</p>}
        <Button variant="secondary" action="download" onClick={() => telecharger(accuse, t)}>{t.download}</Button>
      </section>
    </>
  )
}
