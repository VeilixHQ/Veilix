import { AbsoluteFill, staticFile, useVideoConfig } from 'remotion'
import { Video } from '@remotion/media'
import { colorCorrection } from '@remotion/effects/color-correction'
import { GRADE } from './grade'

export function Footage({ id, from, focus = [50, 50] }: { id: string; from: number; focus?: [number, number] }) {
  const { fps } = useVideoConfig()
  return (
    <AbsoluteFill style={{ background: 'var(--ink)', overflow: 'hidden' }}>
      <Video
        src={staticFile(`footage/${id}.mp4`)}
        muted
        trimBefore={Math.round(from * fps)}
        objectFit="cover"
        style={{ width: '100%', height: '100%', objectPosition: `${focus[0]}% ${focus[1]}%` }}
        effects={[colorCorrection(GRADE)]}
      />
    </AbsoluteFill>
  )
}
