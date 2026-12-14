import { useCurrentFrame } from 'remotion'
import { Mail } from 'lucide-react'
import { EASE, mix, ramp, type Lang } from '../kit'
import { HERO_COPY, UNREAD_BASE } from './copy'

const CARD_H = 128
const GAP = 14
const VISIBLE = 3

export function NotificationStack({ lang, start, count, every = 7 }: { lang: Lang; start: number; count: number; every?: number }) {
  const frame = useCurrentFrame()
  const copy = HERO_COPY[lang]
  const items = Array.from({ length: count + VISIBLE }, (_, i) => start - VISIBLE + i).filter(i => i >= 0)
  const arrival = (i: number) => (i < start ? -100 : 2 + (i - start) * every)
  const arrived = items.filter(i => frame >= arrival(i))
  const latest = arrived.length ? arrived[arrived.length - 1] : start - 1
  const unread = UNREAD_BASE + 16 + latest + 1
  return (
    <div style={{ position: 'absolute', top: 44, right: 44, width: 620 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12, padding: '10px 20px', borderRadius: 999, background: 'var(--err)', color: '#fff', fontSize: 26, fontWeight: 600, fontVariantNumeric: 'tabular-nums', boxShadow: '0 10px 30px rgba(184, 35, 42, 0.35)' }}>
          <Mail size={26} strokeWidth={2.2} aria-hidden />
          {copy.inbox.unread(copy.number(unread))}
        </span>
      </div>
      <div style={{ position: 'relative', height: VISIBLE * (CARD_H + GAP) }}>
        {items.map(i => {
          const t = ramp(frame, arrival(i), 8, EASE)
          if (t <= 0 && i >= start) return null
          const newer = items.filter(j => j > i).reduce((sum, j) => sum + ramp(frame, arrival(j), 8, EASE), 0)
          const opacity = i < start ? Math.max(0, 1 - Math.max(0, newer - (VISIBLE - 1))) : Math.min(t * 1.4, 1) * Math.max(0, 1 - Math.max(0, newer - (VISIBLE - 1)))
          const mail = copy.spams[i % copy.spams.length]
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: CARD_H,
                translate: `0 ${mix(t, -40, 0) + newer * (CARD_H + GAP)}px`,
                scale: String(mix(t, 0.96, 1) - newer * 0.02),
                opacity,
                display: 'flex',
                alignItems: 'center',
                gap: 22,
                padding: '0 28px',
                borderRadius: 26,
                background: 'rgba(255, 255, 255, 0.94)',
                boxShadow: '0 18px 44px rgba(var(--ink-rgb), 0.28)',
              }}
            >
              <span style={{ width: 64, height: 64, borderRadius: 16, background: 'var(--veil-2)', display: 'grid', placeItems: 'center', color: 'var(--ink-2)', flexShrink: 0 }}>
                <Mail size={32} strokeWidth={2} aria-hidden />
              </span>
              <span style={{ display: 'grid', gap: 4, minWidth: 0 }}>
                <span style={{ display: 'flex', justifyContent: 'space-between', gap: 16, fontSize: 25, color: 'var(--ink-3)' }}>
                  <strong style={{ color: 'var(--ink)', fontWeight: 600 }}>{mail.from}</strong>
                  <span>{copy.inbox.now}</span>
                </span>
                <span style={{ fontSize: 28, color: 'var(--ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mail.subject}</span>
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
