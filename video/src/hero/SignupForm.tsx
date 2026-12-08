import { AbsoluteFill, Easing, Sequence, useCurrentFrame } from 'remotion'
import { Check } from 'lucide-react'
import { EASE, LogoMark, mix, ramp, typed, type Lang } from '../kit'
import { HERO_COPY } from './copy'
import { VeilWipe, wipeEdge } from './VeilWipe'

const TYPE_END = 22
const WIPE_AT = 26
const WIPE_FRAMES = 34
const PUSH = Easing.bezier(0.33, 0, 0.2, 1)

function Field({ label, children, focused }: { label: string; children: React.ReactNode; focused?: boolean }) {
  return (
    <label style={{ display: 'grid', gap: 12 }}>
      <span style={{ fontSize: 26, fontWeight: 500, color: 'var(--ink-2)' }}>{label}</span>
      <span style={{ position: 'relative', display: 'flex', alignItems: 'center', height: 84, padding: '0 28px', borderRadius: 14, border: `2px solid ${focused ? 'var(--ink)' : 'var(--line-strong)'}`, boxShadow: focused ? '0 0 0 6px var(--veil-3)' : 'none', fontSize: 32, overflow: 'hidden', background: '#fff' }}>
        {children}
      </span>
    </label>
  )
}

export function SignupForm({ lang, alias, personal }: { lang: Lang; alias: string; personal: string }) {
  const frame = useCurrentFrame()
  const site = HERO_COPY[lang].site
  const edge = frame < WIPE_AT ? -1 : wipeEdge(frame - WIPE_AT, WIPE_FRAMES)
  const reveal = Math.min(Math.max(edge, 0), 1) * 100
  const caret = frame <= TYPE_END || Math.floor((frame - TYPE_END) / 16) % 2 === 0
  const tag = ramp(frame, 56, 10, EASE)
  const push = 1 + 0.28 * ramp(frame, 0, 56, PUSH)
  return (
    <AbsoluteFill className="vx" style={{ background: '#f4f5f7', scale: String(push), transformOrigin: '960px 638px' }}>
      <header style={{ height: 120, display: 'flex', alignItems: 'center', padding: '0 96px', background: '#fff', borderBottom: '2px solid #e6e8ec' }}>
        <span style={{ fontSize: 38, fontWeight: 700, letterSpacing: '-0.04em', color: '#1d2024' }}>{site.name}</span>
      </header>
      <AbsoluteFill style={{ top: 120, alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: 920, padding: '60px 72px', borderRadius: 28, background: '#fff', boxShadow: '0 24px 60px rgba(29, 32, 36, 0.10)', display: 'grid', gap: 30 }}>
          <h2 style={{ fontSize: 54, fontWeight: 600, letterSpacing: '-0.03em', color: '#1d2024' }}>{site.title}</h2>
          <Field label={site.firstName}><span>Camille</span></Field>
          <Field label={site.email} focused>
            <span style={{ position: 'absolute', left: 28, right: 28, clipPath: `inset(0 0 0 ${reveal}%)`, whiteSpace: 'nowrap' }}>
              {typed(personal, frame / TYPE_END)}
              {caret && edge < 0 ? <span style={{ display: 'inline-block', width: 3, height: 38, marginLeft: 2, verticalAlign: 'middle', background: 'var(--ink)' }} /> : null}
            </span>
            <span className="vx-mono" style={{ position: 'absolute', left: 28, right: 28, clipPath: `inset(0 ${100 - reveal}% 0 0)`, whiteSpace: 'nowrap', fontSize: 31, color: 'var(--ink)' }}>
              {alias}
            </span>
            <span style={{ position: 'absolute', right: 20, display: 'inline-flex', alignItems: 'center', gap: 10, padding: '8px 16px', borderRadius: 999, background: 'var(--veil-2)', color: 'var(--ink)', fontSize: 26, fontWeight: 600, opacity: tag, scale: String(mix(tag, 0.9, 1)) }}>
              <LogoMark size={26} color="var(--ink)" />
              {site.aliasTag}
            </span>
            <Sequence from={WIPE_AT} durationInFrames={WIPE_FRAMES + 1} layout="none">
              <VeilWipe durationInFrames={WIPE_FRAMES} />
            </Sequence>
          </Field>
          <Field label={site.password}><span style={{ letterSpacing: '0.2em' }}>••••••••••</span></Field>
          <span style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 26, color: 'var(--ink-2)' }}>
            <span style={{ width: 36, height: 36, borderRadius: 8, background: '#1d2024', display: 'grid', placeItems: 'center', color: '#fff' }}><Check size={24} strokeWidth={3} aria-hidden /></span>
            {site.offers}
          </span>
          <span style={{ height: 88, borderRadius: 14, background: '#1d2024', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 30, fontWeight: 600 }}>{site.submit}</span>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  )
}
