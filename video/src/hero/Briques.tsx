import { AbsoluteFill, Sequence } from 'remotion'
import { FontGate, type Lang } from '../kit'
import { Footage } from './Footage'
import { Inbox } from './Inbox'
import { NotificationStack } from './NotificationStack'
import { UiScreen } from './UiScreen'
import { SignupForm } from './SignupForm'
import { PERSONAL } from './copy'

export function Briques({ lang }: { lang: Lang }) {
  return (
    <FontGate>
      <AbsoluteFill className="vx" style={{ background: 'var(--ink)' }}>
        <Sequence durationInFrames={60}><Inbox lang={lang} phase="spam" /></Sequence>
        <Sequence from={60} durationInFrames={60}>
          <Footage id="100325" from={2} />
          <NotificationStack lang={lang} start={0} count={6} />
        </Sequence>
        <Sequence from={120} durationInFrames={60}>
          <UiScreen lang={lang} state="libelle" focus="label" cursor={{ to: 'generate', click: 40 }} frames={60} />
        </Sequence>
        <Sequence from={180} durationInFrames={75}><SignupForm lang={lang} alias="x7k2m9pl4q@alias.veilix.fr" personal={PERSONAL} /></Sequence>
        <Sequence from={255} durationInFrames={45}><Footage id="41174" from={1} focus={[50, 30]} /></Sequence>
      </AbsoluteFill>
    </FontGate>
  )
}
