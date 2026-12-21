'use client'
import type { PackAvailability } from '@/lib/api'
import { planDe, type OffreId } from '@/lib/offres'
import type { Lang } from '@/lib/translations'
import { APP } from '@/lib/translations-app'
import { formatMontant } from './format'
import { economieAnnuelle, libellePrix, type PrixOffres } from './montants'

type ChoixOffreProps = {
  offre: OffreId
  lang: Lang
  prix: PrixOffres
  places: PackAvailability | null
  onChange: (offre: OffreId) => void
}

type Option = { valeur: OffreId; nom: string; detail?: string; note?: string; desactivee?: boolean }

function Options({ nom, legende, options, valeur, onChange }: { nom: string; legende: string; options: Option[]; valeur: OffreId; onChange: (offre: OffreId) => void }) {
  return (
    <fieldset className="pay-choice">
      <legend className="pay-choice__legend">{legende}</legend>
      <div className="pay-choice__options">
        {options.map(option => (
          <label key={option.valeur} className="pay-option" data-checked={option.valeur === valeur || undefined} data-disabled={option.desactivee || undefined}>
            <input
              type="radio"
              name={nom}
              value={option.valeur}
              checked={option.valeur === valeur}
              disabled={option.desactivee}
              onChange={() => onChange(option.valeur)}
            />
            <span className="pay-option__text">
              <span className="pay-option__name">{option.nom}</span>
              {option.detail && <span className="pay-option__detail">{option.detail}</span>}
            </span>
            {option.note && <span className="pay-option__note">{option.note}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function ChoixOffre({ offre, lang, prix, places, onChange }: ChoixOffreProps) {
  const t = APP[lang].paiement
  const pro = offre === 'pack' ? 'pro-annuel' : offre
  const prixPro = prix[pro]
  const prixPack = prix.pack
  const economie = economieAnnuelle(prix)
  const epuise = places !== null && places.remaining <= 0 && offre !== 'pack'
  const offres: Option[] = [
    { valeur: pro, nom: planDe('pro-annuel', lang).name, detail: prixPro ? libellePrix(prixPro, lang) : undefined },
    {
      valeur: 'pack',
      nom: planDe('pack', lang).name,
      detail: prixPack ? libellePrix(prixPack, lang) : undefined,
      note: places ? t.seats(Math.max(places.remaining, 0), places.total) : undefined,
      desactivee: epuise,
    },
  ]
  const rythmes: Option[] = [
    { valeur: 'pro-mensuel', nom: t.monthly, detail: prix['pro-mensuel'] ? libellePrix(prix['pro-mensuel'], lang) : undefined },
    { valeur: 'pro-annuel', nom: t.yearly, detail: prix['pro-annuel'] ? libellePrix(prix['pro-annuel'], lang) : undefined, note: economie ? t.saving(formatMontant(economie.centimes, economie.devise, lang)) : undefined },
  ]
  return (
    <div className="pay-choices">
      <Options nom="offre" legende={t.offer} options={offres} valeur={offre === 'pack' ? 'pack' : pro} onChange={onChange} />
      {offre === 'pack' ? (
        <p className="pay-choice__only">{t.yearlyOnly}</p>
      ) : (
        <Options nom="rythme" legende={t.billing} options={rythmes} valeur={offre} onChange={onChange} />
      )}
    </div>
  )
}
