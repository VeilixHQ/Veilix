import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion'
import { FontGate, ramp, type Lang } from '../kit'
import { UiScreen } from './UiScreen'
import { SignupForm } from './SignupForm'
import { Triptych, type Person } from './Triptych'
import { PERSONAL } from './copy'

export const ALIAS = 'x7k2m9pl4q@alias.veilix.fr'

function StateFade({ from, frames, children }: { from: number; frames: number; children: React.ReactNode }) {
  const frame = useCurrentFrame()
  return <AbsoluteFill style={{ opacity: ramp(frame, from, frames) }}>{children}</AbsoluteFill>
}

export function CreateScreens({ lang }: { lang: Lang }) {
  return (
    <AbsoluteFill>
      <Sequence durationInFrames={32}>
        <UiScreen lang={lang} state="libelle" focus="generate" cursor={{ to: 'generate', click: 26 }} from={0} to={0.35} frames={32} />
      </Sequence>
      <Sequence from={32} durationInFrames={55}>
        <UiScreen lang={lang} state="cree" focus="alias" from={0.2} to={1} frames={55} />
        <StateFade from={30} frames={6}>
          <UiScreen lang={lang} state="copie" focus="alias" from={0.2} to={1} frames={55} />
        </StateFade>
      </Sequence>
    </AbsoluteFill>
  )
}

export const EVERYONE: Person[] = [
  { id: '4956', from: 2.4, focus: [50, 62], alias: 'q4n7t1vd8s@alias.veilix.fr' },
  { id: '1787', from: 2.2, focus: [28, 50], alias: 'h9c3w6rj2e@alias.veilix.fr' },
  { id: '101541', from: 0.4, focus: [50, 30], alias: 'p2z8k5mf7u@alias.veilix.fr' },
]

export function Essai({ lang }: { lang: Lang }) {
  return (
    <FontGate>
      <AbsoluteFill className="vx" style={{ background: 'var(--ink)' }}>
        <Sequence durationInFrames={87}><CreateScreens lang={lang} /></Sequence>
        <Sequence from={87} durationInFrames={90}><SignupForm lang={lang} alias={ALIAS} personal={PERSONAL} /></Sequence>
        <Sequence from={177} durationInFrames={63}><Triptych people={EVERYONE} step={21} /></Sequence>
      </AbsoluteFill>
    </FontGate>
  )
}
