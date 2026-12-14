import { AbsoluteFill, useCurrentFrame } from 'remotion'
import { EASE, LogoMark, mix, ramp, type Lang } from '../kit'
import { HERO_COPY } from './copy'

export function Final({ lang }: { lang: Lang }) {
  const frame = useCurrentFrame()
  const mark = ramp(frame, 0, 12, EASE)
  const line = ramp(frame, 6, 16, EASE)
  return (
    <AbsoluteFill className="vx" style={{ background: 'linear-gradient(165deg, #f7f9fe 0%, var(--veil-1) 32%, var(--veil-3) 72%, var(--veil-5) 100%)', alignItems: 'center', justifyContent: 'center', gap: 56 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 20, opacity: mark, translate: `0 ${mix(mark, 12, 0)}px` }}>
        <LogoMark size={64} color="var(--ink)" />
        <span style={{ fontSize: 52, fontWeight: 600, letterSpacing: '-0.03em', color: 'var(--ink)' }}>Veilix</span>
      </div>
      <p style={{ maxWidth: 1320, textAlign: 'center', fontSize: 88, lineHeight: 1.08, fontWeight: 600, letterSpacing: '-0.035em', color: 'var(--ink)', opacity: line, translate: `0 ${mix(line, 22, 0)}px` }}>
        {HERO_COPY[lang].final.split(/(?<=\.) /).map(part => <span key={part} style={{ display: 'block' }}>{part}</span>)}
      </p>
    </AbsoluteFill>
  )
}
