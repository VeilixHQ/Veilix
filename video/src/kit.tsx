import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { AbsoluteFill, Easing, continueRender, delayRender, interpolate, random, useCurrentFrame, useVideoConfig } from 'remotion'
import { Check, Mail } from 'lucide-react'
import './theme.css'

export type Lang = 'fr' | 'en'

export const EASE = Easing.bezier(0.2, 0.8, 0.2, 1)
export const EASE_IN = Easing.bezier(0.4, 0, 1, 1)
export const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1)

export function ramp(frame: number, start: number, duration: number, easing = EASE) {
  return interpolate(frame, [start, start + duration], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing })
}

export function mix(t: number, a: number, b: number) {
  return a + (b - a) * t
}

export const STAGE_W = 936
export const STAGE_H_SQUARE = 712
export const STAGE_H_VERTICAL = 960

export function useStage() {
  const { height, width } = useVideoConfig()
  return { W: STAGE_W, H: height > width ? STAGE_H_VERTICAL : STAGE_H_SQUARE }
}

export function useClock() {
  const frame = useCurrentFrame()
  const { fps, width, height, durationInFrames } = useVideoConfig()
  return { frame, fps, width, height, durationInFrames, vertical: height > width }
}

const CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'

export function scramble(target: string, progress: number, seed: string, frame: number) {
  const settled = Math.floor(target.length * Math.min(Math.max(progress, 0), 1))
  let out = target.slice(0, settled)
  for (let i = settled; i < target.length; i++) {
    out += CHARS[Math.floor(random(`${seed}-${Math.floor(frame / 2)}-${i}`) * CHARS.length)]
  }
  return out
}

export function typed(text: string, progress: number) {
  return text.slice(0, Math.round(text.length * Math.min(Math.max(progress, 0), 1)))
}

export function FontGate({ children }: { children: ReactNode }) {
  const [handle] = useState(() => delayRender('Chargement des polices'))
  useEffect(() => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      continueRender(handle)
    }
    Promise.all([
      document.fonts.load('600 40px "Instrument Sans Variable"'),
      document.fonts.load('400 40px "Instrument Sans Variable"'),
      document.fonts.load('400 30px "IBM Plex Mono"'),
      document.fonts.load('500 30px "IBM Plex Mono"'),
    ]).then(() => document.fonts.ready).then(finish, finish)
  }, [handle])
  return <>{children}</>
}

export function LogoMark({ size = 40, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size * (75 / 84)} viewBox="8 12.5 84 75" aria-hidden>
      <g fill={color}>
        <polygon points="91.00,14.06 68.80,15.23 44.84,62.37 44.45,46.40 9.00,33.35 9.39,39.97 10.75,47.76 12.90,54.19 16.60,61.39 22.05,68.80 29.06,76.00 38.61,83.60 43.28,86.71 44.25,86.71 64.12,68.99" />
        <polygon points="44.84,42.70 44.64,20.88 39.58,13.09 23.80,14.45 16.40,16.40 9.00,19.71 9.19,30.81" />
      </g>
    </svg>
  )
}

export type Cue = { at: number; text: string }

function Captions({ cues }: { cues: Cue[] }) {
  const { frame, vertical } = useClock()
  let index = -1
  cues.forEach((cue, i) => { if (frame >= cue.at) index = i })
  if (index < 0) return null
  const cue = cues[index]
  const t = ramp(frame, cue.at, 14)
  return (
    <p
      style={{
        maxWidth: vertical ? 900 : 860,
        fontSize: vertical ? 64 : 54,
        lineHeight: 1.12,
        fontWeight: 600,
        letterSpacing: '-0.03em',
        color: 'var(--ink)',
        textWrap: 'balance',
        opacity: t,
        transform: `translateY(${mix(t, 18, 0)}px)`,
      }}
    >
      {cue.text}
    </p>
  )
}

export function Scene({ children, cues, lang, tag }: { children: ReactNode; cues: Cue[]; lang: Lang; tag?: string }) {
  const { frame, durationInFrames, vertical } = useClock()
  const fadeIn = ramp(frame, 0, 10)
  const fadeOut = 1 - ramp(frame, durationInFrames - 12, 12, EASE_IN)
  const example = lang === 'fr' ? 'Exemple' : 'Example'
  return (
    <FontGate>
      <AbsoluteFill
        className="vx"
        style={{
          background: 'linear-gradient(165deg, #f7f9fe 0%, var(--veil-1) 32%, var(--veil-3) 72%, var(--veil-5) 100%)',
          padding: vertical ? '96px 72px 88px' : '64px 72px 60px',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 34, fontWeight: 600, letterSpacing: '-0.02em' }}>
            <LogoMark size={40} />
            Veilix
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            {tag && <Pill>{tag}</Pill>}
            <Pill>{example}</Pill>
          </div>
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: vertical ? 'center' : 'flex-start' }}>
          <div style={{ marginTop: vertical ? 0 : 44, minHeight: vertical ? 170 : 130, opacity: fadeIn * fadeOut }}>
            <Captions cues={cues} />
          </div>
          <div style={{ position: 'relative', width: STAGE_W, height: vertical ? STAGE_H_VERTICAL : STAGE_H_SQUARE, opacity: fadeIn * fadeOut }}>{children}</div>
        </div>
      </AbsoluteFill>
    </FontGate>
  )
}

export function Pill({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'ok' | 'warn' | 'err' }) {
  const tones = {
    plain: { background: 'rgba(255,255,255,0.72)', color: 'var(--ink-2)', border: '1px solid var(--line-strong)' },
    ok: { background: 'var(--ok-bg)', color: 'var(--ok)', border: '1px solid var(--ok-line)' },
    warn: { background: 'var(--warn-bg)', color: 'var(--warn)', border: '1px solid var(--warn-line)' },
    err: { background: 'var(--err-bg)', color: 'var(--err)', border: '1px solid var(--err-line)' },
  }
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', height: 44, padding: '0 18px', borderRadius: 999, fontSize: 22, fontWeight: 500, whiteSpace: 'nowrap', ...tones[tone] }}>
      {children}
    </span>
  )
}

export function Card({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        background: 'var(--surface)',
        borderRadius: 32,
        border: '1px solid rgba(255,255,255,0.9)',
        boxShadow: '0 1px 0 rgba(255,255,255,0.9) inset, 0 30px 70px rgba(11, 22, 48, 0.13), 0 4px 14px rgba(11, 22, 48, 0.06)',
        padding: 40,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

export function Bar({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 22, marginBottom: 26, borderBottom: '1px solid var(--line)', fontSize: 22, color: 'var(--ink-3)' }}>
      {children}
    </div>
  )
}

export function Toggle({ on, scale = 1 }: { on: number; scale?: number }) {
  const w = 92 * scale
  const h = 54 * scale
  const k = mix(on, 28 * scale, h - 12 * scale)
  const x = mix(on, h / 2 - k / 2, w - h / 2 - k / 2)
  return (
    <span
      style={{
        position: 'relative',
        display: 'block',
        flex: 'none',
        width: w,
        height: h,
        borderRadius: 999,
        background: on > 0.5 ? 'var(--ink)' : 'var(--surface)',
        boxShadow: `inset 0 0 0 ${3 * scale}px ${on > 0.5 ? 'var(--ink)' : 'var(--line-input)'}`,
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: '50%',
          left: 0,
          width: k,
          height: k,
          borderRadius: '50%',
          background: on > 0.5 ? 'var(--surface)' : 'var(--ink-3)',
          transform: `translate(${x}px, -50%)`,
        }}
      />
    </span>
  )
}

export function Button({ children, icon, pressed = 0, variant = 'primary', style }: { children: ReactNode; icon?: ReactNode; pressed?: number; variant?: 'primary' | 'secondary'; style?: CSSProperties }) {
  const primary = variant === 'primary'
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        height: 84,
        padding: '0 36px',
        borderRadius: 999,
        fontSize: 30,
        fontWeight: 500,
        whiteSpace: 'nowrap',
        background: primary ? 'var(--ink)' : 'var(--surface)',
        color: primary ? 'var(--ink-inverse)' : 'var(--ink)',
        border: primary ? 'none' : '1.5px solid var(--line-strong)',
        transform: `scale(${1 - 0.05 * pressed})`,
        ...style,
      }}
    >
      {icon}
      {children}
    </span>
  )
}

export function pressCurve(frame: number, at: number) {
  return ramp(frame, at, 4) * (1 - ramp(frame, at + 5, 7))
}

export type Point = { at: number; x: number; y: number }

export function Cursor({ path, presses = [], hideAfter }: { path: Point[]; presses?: number[]; hideAfter?: number }) {
  const { frame } = useClock()
  if (frame < path[0].at) return null
  let x = path[0].x
  let y = path[0].y
  for (let i = 1; i < path.length; i++) {
    const t = ramp(frame, path[i - 1].at, path[i].at - path[i - 1].at, EASE_IN_OUT)
    if (frame >= path[i - 1].at) {
      x = mix(t, path[i - 1].x, path[i].x)
      y = mix(t, path[i - 1].y, path[i].y)
    }
  }
  const press = Math.max(0, ...presses.map(p => pressCurve(frame, p)))
  const enter = ramp(frame, path[0].at, 8)
  const leave = hideAfter === undefined ? 1 : 1 - ramp(frame, hideAfter, 8)
  return (
    <div style={{ position: 'absolute', left: x, top: y, zIndex: 10, opacity: enter * leave, transform: `scale(${1 - 0.14 * press})`, transformOrigin: '6px 4px', pointerEvents: 'none' }}>
      <span style={{ position: 'absolute', left: -26, top: -26, width: 64, height: 64, borderRadius: '50%', background: 'rgba(35, 72, 201, 0.18)', transform: `scale(${press})` }} />
      <svg width="46" height="54" viewBox="0 0 23 27" style={{ position: 'relative', filter: 'drop-shadow(0 4px 8px rgba(11,22,48,0.25))' }}>
        <path d="M1.5 1.5 L1.5 21.5 L6.6 16.8 L10.2 25 L14 23.4 L10.5 15.4 L17.5 15.4 Z" fill="#0b1630" stroke="#ffffff" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </div>
  )
}

export function Envelope({ x, y, opacity = 1, scale = 1, tone = 'ink' }: { x: number; y: number; opacity?: number; scale?: number; tone?: 'ink' | 'err' }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: x - 36,
        top: y - 36,
        width: 72,
        height: 72,
        borderRadius: '50%',
        display: 'grid',
        placeContent: 'center',
        background: 'var(--surface)',
        color: tone === 'err' ? 'var(--err)' : 'var(--ink)',
        boxShadow: '0 12px 28px rgba(11,22,48,0.18)',
        border: tone === 'err' ? '2px solid var(--err-line)' : '1px solid var(--line)',
        opacity,
        transform: `scale(${scale})`,
        zIndex: 5,
      }}
    >
      <Mail size={32} strokeWidth={2} />
    </div>
  )
}

export function Done({ children, t }: { children: ReactNode; t: number }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        height: 84,
        borderRadius: 999,
        background: 'var(--ok-bg)',
        color: 'var(--ok)',
        fontSize: 28,
        fontWeight: 600,
        opacity: t,
        transform: `scale(${mix(t, 0.94, 1)})`,
      }}
    >
      <Check size={32} strokeWidth={2.6} />
      {children}
    </div>
  )
}

export function Closing({ start, title, sub }: { start: number; title: string; sub: string }) {
  const { frame, vertical } = useClock()
  const t = ramp(frame, start, 18)
  if (frame < start) return null
  return (
    <AbsoluteFill style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 28, opacity: t, transform: `translateY(${mix(t, 24, 0)}px)` }}>
      <p style={{ fontSize: vertical ? 92 : 78, lineHeight: 1.02, fontWeight: 600, letterSpacing: '-0.045em', textWrap: 'balance' }}>{title}</p>
      <p style={{ fontSize: vertical ? 38 : 34, color: 'var(--ink-2)' }}>{sub}</p>
    </AbsoluteFill>
  )
}

export function out(frame: number, start: number, duration = 12) {
  const t = ramp(frame, start, duration, EASE_IN)
  return { opacity: 1 - t, transform: `translateY(${mix(t, 0, -24)}px) scale(${mix(t, 1, 0.98)})` }
}

export function enter(frame: number, start: number, duration = 18) {
  const t = ramp(frame, start, duration)
  return { opacity: t, transform: `translateY(${mix(t, 40, 0)}px) scale(${mix(t, 0.97, 1)})` }
}
