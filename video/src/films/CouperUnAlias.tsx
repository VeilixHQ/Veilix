import { Cursor, Scene, enter, ramp, useClock, useStage, type Lang } from '../kit'
import { AliasCard, Lane, laneGeometry } from './lane'

const TEXT = {
  fr: {
    cues: ['Cet alias reçoit trop de messages ?', 'Coupez-le. Plus rien ne passe.', 'Vous le réactivez quand vous voulez.'],
    site: 'boutique.example',
    inbox: 'Votre boîte',
    note: 'Lettre d’information',
    stats: (f: number, b: number) => `${f} transférés, ${b} bloqués`,
    disabled: 'Désactivé',
  },
  en: {
    cues: ['Too many messages on this alias?', 'Turn it off. Nothing gets through.', 'Turn it back on whenever you want.'],
    site: 'shop.example',
    inbox: 'Your inbox',
    note: 'Newsletter',
    stats: (f: number, b: number) => `${f} forwarded, ${b} blocked`,
    disabled: 'Disabled',
  },
}

const ADDRESS = 'm6p1s4yz8b@alias.veilix.fr'
const PRESS = 84

export function CouperUnAlias({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  const { frame } = useClock()
  const { W, H } = useStage()
  const g = laneGeometry(W, H)
  const trips = [
    { start: 10, blocked: false },
    { start: 38, blocked: false },
    { start: 96, blocked: true, duration: 34 },
    { start: 124, blocked: true, duration: 34 },
  ]
  const forwarded = 38 + (frame >= 40 ? 1 : 0) + (frame >= 68 ? 1 : 0)
  const blocked = 112 + (frame >= 117 ? 1 : 0) + (frame >= 145 ? 1 : 0)
  const on = 1 - ramp(frame, PRESS, 8)
  return (
    <Scene lang={lang} cues={[{ at: 0, text: t.cues[0] }, { at: PRESS + 4, text: t.cues[1] }, { at: 150, text: t.cues[2] }]}>
      <div style={{ position: 'absolute', inset: 0, ...enter(frame, 0) }}>
        <Lane W={W} laneY={g.laneY} from={t.site} to={t.inbox} trips={trips} />
        <AliasCard W={W} top={g.cardTop} address={ADDRESS} note={t.note} stats={t.stats(forwarded, blocked)} on={on} disabledLabel={t.disabled} />
      </div>
      <Cursor path={[{ at: 46, x: W - 120, y: H - 20 }, { at: 78, x: g.toggleX + 8, y: g.toggleY + 4 }]} presses={[PRESS]} hideAfter={104} />
    </Scene>
  )
}
