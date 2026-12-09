import { AbsoluteFill, Freeze, Sequence, useCurrentFrame } from 'remotion'
import { FontGate, ramp, type Lang } from '../kit'
import { Footage } from './Footage'
import { Inbox } from './Inbox'
import { NotificationStack } from './NotificationStack'
import { UiScreen } from './UiScreen'
import { SignupForm } from './SignupForm'
import { Triptych } from './Triptych'
import { Final } from './Final'
import { CreateScreens, EVERYONE, ALIAS } from './Essai'
import { PERSONAL } from './copy'

const ANNOYED = [
  { id: '100325', from: 2 },
  { id: '39790', from: 0.2 },
  { id: '8744', from: 9 },
  { id: '4517', from: 8.2 },
]

const RELIEVED: { id: string; from: number; focus?: [number, number] }[] = [
  { id: '100065', from: 0.5 },
  { id: '41174', from: 0, focus: [50, 0] },
  { id: '100053', from: 6 },
]

function FadeOut({ at, frames, children }: { at: number; frames: number; children: React.ReactNode }) {
  const frame = useCurrentFrame()
  return <AbsoluteFill style={{ opacity: 1 - ramp(frame, at, frames) }}>{children}</AbsoluteFill>
}

function FadeIn({ at, frames, children }: { at: number; frames: number; children: React.ReactNode }) {
  const frame = useCurrentFrame()
  return <AbsoluteFill style={{ opacity: ramp(frame, at, frames) }}>{children}</AbsoluteFill>
}

function BlockedScreens({ lang }: { lang: Lang }) {
  const frame = useCurrentFrame()
  const state = frame < 30 ? 'bloques-12' : frame < 60 ? 'bloques-47' : 'bloques-112'
  return <UiScreen lang={lang} state={state} focus="blocked" from={0.15} to={1} frames={90} pulse={[0, 30, 60]} />
}

export function HeroFilm({ lang }: { lang: Lang }) {
  return (
    <FontGate>
      <AbsoluteFill className="vx" style={{ background: 'var(--ink)' }}>
        <Sequence durationInFrames={60}><Inbox lang={lang} phase="spam" /></Sequence>
        {ANNOYED.map((shot, i) => (
          <Sequence key={shot.id} from={60 + i * 18} durationInFrames={18}>
            <Footage id={shot.id} from={shot.from} />
            <NotificationStack lang={lang} start={i * 2} count={2} every={8} />
          </Sequence>
        ))}
        <Sequence from={132} durationInFrames={48}>
          <Footage id="25575" from={5.6} />
          <FadeOut at={30} frames={14}>
            <NotificationStack lang={lang} start={8} count={1} every={8} />
          </FadeOut>
        </Sequence>
        <Sequence from={180} durationInFrames={87}><CreateScreens lang={lang} /></Sequence>
        <Sequence from={267} durationInFrames={90}><SignupForm lang={lang} alias={ALIAS} personal={PERSONAL} /></Sequence>
        <Sequence from={357} durationInFrames={63}><Triptych people={EVERYONE} step={21} /></Sequence>
        <Sequence from={420} durationInFrames={90}><BlockedScreens lang={lang} /></Sequence>
        <Sequence from={510} durationInFrames={60}><Inbox lang={lang} phase="calme" /></Sequence>
        {RELIEVED.map((shot, i) => (
          <Sequence key={shot.id} from={570 + i * 30} durationInFrames={30}>
            <Footage id={shot.id} from={shot.from} focus={shot.focus} />
          </Sequence>
        ))}
        <Sequence from={660} durationInFrames={60}>
          <Final lang={lang} />
          <FadeIn at={45} frames={15}>
            <Freeze frame={0}><Inbox lang={lang} phase="spam" /></Freeze>
          </FadeIn>
        </Sequence>
      </AbsoluteFill>
    </FontGate>
  )
}
