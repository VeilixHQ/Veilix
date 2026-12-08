import { Easing, useCurrentFrame } from 'remotion'
import { mix, ramp } from '../kit'

const WIPE_EASE = Easing.bezier(0.45, 0, 0.3, 1)

export function wipeEdge(frame: number, durationInFrames: number) {
  return mix(ramp(frame, 0, durationInFrames, WIPE_EASE), -0.32, 1.32)
}

export function VeilWipe({ durationInFrames }: { durationInFrames: number }) {
  const frame = useCurrentFrame()
  const edge = wipeEdge(frame, durationInFrames)
  if (frame < 0 || frame > durationInFrames) return null
  return (
    <div
      style={{
        position: 'absolute',
        top: -14,
        bottom: -14,
        left: `${(edge - 0.3) * 100}%`,
        width: '60%',
        background: 'linear-gradient(90deg, rgba(193, 211, 254, 0) 0%, rgba(215, 227, 252, 0.85) 22%, rgba(171, 196, 255, 0.95) 50%, rgba(226, 234, 252, 0.85) 78%, rgba(193, 211, 254, 0) 100%)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        maskImage: 'linear-gradient(90deg, transparent 0%, #000 25%, #000 75%, transparent 100%)',
        WebkitMaskImage: 'linear-gradient(90deg, transparent 0%, #000 25%, #000 75%, transparent 100%)',
        pointerEvents: 'none',
      }}
    />
  )
}
