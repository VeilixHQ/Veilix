import { Cursor, Scene, enter, ramp, useClock, useStage, type Lang } from '../kit'
import { AliasCard, Lane, laneGeometry } from './lane'

const TEXT = {
  fr: {
    cues: ['Un alias ne sert qu’à un seul site.', 'Si un autre expéditeur l’utilise…', '…Veilix vous prévient.', 'Vous coupez l’alias. Votre adresse reste intacte.'],
    site: 'boutique.example',
    stranger: 'promo-deals.example',
    inbox: 'Votre boîte',
    note: 'Boutique déco',
    stats: (f: number, b: number) => `${f} transférés, ${b} bloqués`,
    disabled: 'Désactivé',
    leakTitle: 'Expéditeur inhabituel',
    sep: ' : ',
    leakText: 'un nouvel expéditeur écrit à cet alias, votre adresse a peut-être été partagée ou a fuité.',
    tag: 'Pack de lancement',
  },
  en: {
    cues: ['One alias serves one site.', 'If another sender starts using it…', '…Veilix warns you.', 'You turn the alias off. Your address stays safe.'],
    site: 'shop.example',
    stranger: 'promo-deals.example',
    inbox: 'Your inbox',
    note: 'Home decor shop',
    stats: (f: number, b: number) => `${f} forwarded, ${b} blocked`,
    disabled: 'Disabled',
    leakTitle: 'Unusual sender',
    sep: ': ',
    leakText: 'a new sender is writing to this alias, your address may have been shared or leaked.',
    tag: 'Launch Pack',
  },
}

const ADDRESS = 'k3v9q2mz7d@alias.veilix.fr'
const SWITCH = 56
const WARN = 92
const PRESS = 152

export function AlerteDeFuite({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  const { frame } = useClock()
  const { W, H } = useStage()
  const g = laneGeometry(W, H)
  const stranger = frame >= SWITCH
  const trips = [
    { start: 12, blocked: false },
    { start: 62, blocked: false },
    { start: 172, blocked: true, duration: 34 },
  ]
  const forwarded = 37 + (frame >= 42 ? 1 : 0) + (frame >= 92 ? 1 : 0)
  const blocked = 112 + (frame >= 193 ? 1 : 0)
  const on = 1 - ramp(frame, PRESS, 8)
  const fromSwap = ramp(frame, SWITCH - 6, 10)
  return (
    <Scene lang={lang} tag={t.tag} cues={[{ at: 0, text: t.cues[0] }, { at: SWITCH, text: t.cues[1] }, { at: WARN + 4, text: t.cues[2] }, { at: PRESS + 2, text: t.cues[3] }]}>
      <div style={{ position: 'absolute', inset: 0, ...enter(frame, 0) }}>
        <Lane
          W={W}
          laneY={g.laneY}
          from={<span style={{ opacity: stranger ? fromSwap : 1 - fromSwap }}>{stranger ? t.stranger : t.site}</span>}
          fromTone={stranger ? 'warn' : 'plain'}
          to={t.inbox}
          trips={trips}
        />
        <AliasCard
          W={W}
          top={g.cardTop}
          address={ADDRESS}
          note={t.note}
          stats={t.stats(forwarded, blocked)}
          on={on}
          disabledLabel={t.disabled}
          warning={{ t: ramp(frame, WARN, 16), title: t.leakTitle, sep: t.sep, text: t.leakText }}
        />
      </div>
      <Cursor path={[{ at: 118, x: W - 120, y: H - 20 }, { at: 146, x: g.toggleX + 8, y: g.toggleY + 4 }]} presses={[PRESS]} hideAfter={172} />
    </Scene>
  )
}
