'use client'
import { useEffect, useState } from 'react'
import { Pin, Puzzle, Settings } from 'lucide-react'
import { LogoMark, Notice } from '@/components/ui'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import { estEdge, lireNavigateur, suivreEpingle } from './navigateur'
import './extension.css'

type Etat = 'inconnu' | 'rangee' | 'epinglee' | 'deja'
type Marque = 'chrome' | 'edge' | 'firefox'

const GESTES = { chrome: Pin, edge: null, firefox: Settings }

function lireMarque(): Marque {
  if (lireNavigateur() === 'firefox') return 'firefox'
  return estEdge() ? 'edge' : 'chrome'
}

function BarreNavigateur({ marque }: { marque: Marque }) {
  const Geste = GESTES[marque]
  return (
    <div className="ext-bar" aria-hidden>
      <div className="ext-bar__top">
        <span className="ext-bar__address" />
        <span className="ext-bar__target"><Puzzle /><b>1</b></span>
      </div>
      <div className="ext-bar__menu">
        <LogoMark size={18} />
        <span>Veilix</span>
        <span className="ext-bar__target">{Geste && <Geste />}<b>2</b></span>
      </div>
    </div>
  )
}

export function EpinglerExtension({ lang }: { lang: Lang }) {
  const t = APP[lang].extension
  const [etat, setEtat] = useState<Etat>('inconnu')
  const finie = etat === 'epinglee' || etat === 'deja'

  useEffect(() => {
    if (finie) return
    return suivreEpingle(epinglee => setEtat(avant => epinglee ? avant === 'rangee' ? 'epinglee' : 'deja' : 'rangee'))
  }, [finie])

  if (etat === 'inconnu' || etat === 'deja') return null
  if (etat === 'epinglee') return <div className="ext-block"><Notice tone="ok" role="status" title={t.pinned}><p>{t.pinnedHelp}</p></Notice></div>
  const marque = lireMarque()
  return (
    <section className="ext-pin" aria-labelledby="extension-pin">
      <div className="ext-pin__text">
        <h2 id="extension-pin" className="ui-h3">{t.pinTitle}</h2>
        <p>{t.pinLead}</p>
        <ol className="ext-steps"><li>{t.pinOpen}</li><li>{t.pinStep[marque]}</li></ol>
      </div>
      <BarreNavigateur marque={marque} />
      <p className="ext-pin__note">{t.pinOptional}</p>
    </section>
  )
}
