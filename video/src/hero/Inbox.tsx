import { AbsoluteFill, useCurrentFrame } from 'remotion'
import { Archive, Inbox as InboxIcon, Send, Trash2 } from 'lucide-react'
import { EASE, mix, ramp, type Lang } from '../kit'
import { HERO_COPY, PERSONAL, UNREAD_BASE } from './copy'

const ROW_H = 112
const ARRIVALS = 16
const FOLDER_ICONS = [InboxIcon, Send, Archive, Trash2]

function arrivalFrame(i: number) {
  return Math.round(4 + 50 * Math.pow(i / ARRIVALS, 0.62))
}

type Row = { key: string; from: string; subject: string; time: string; unread: boolean; at: number }

export function Inbox({ lang, phase }: { lang: Lang; phase: 'spam' | 'calme' }) {
  const frame = useCurrentFrame()
  const copy = HERO_COPY[lang]
  const rows: Row[] = phase === 'spam'
    ? [
        ...copy.spams.slice(0, ARRIVALS).map((m, i) => ({ key: `s${i}`, ...m, time: copy.inbox.now, unread: true, at: arrivalFrame(i) })),
        ...copy.legit.map((m, i) => ({ key: `l${i}`, ...m, time: copy.inbox.times[i], unread: false, at: -100 })),
      ].sort((a, b) => b.at - a.at)
    : copy.legit.map((m, i) => ({ key: `l${i}`, ...m, time: copy.inbox.times[i], unread: i === 0, at: -100 }))
  const arrived = phase === 'spam' ? rows.filter(r => r.at >= 0 && frame >= r.at).length : 0
  const unread = phase === 'spam' ? UNREAD_BASE + arrived : 1
  return (
    <AbsoluteFill className="vx" style={{ background: 'var(--surface-sunken)', flexDirection: 'row' }}>
      <aside style={{ width: 420, padding: '64px 40px', display: 'grid', alignContent: 'start', gap: 10, borderRight: '2px solid var(--line)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginBottom: 44 }}>
          <span style={{ width: 60, height: 60, borderRadius: 999, background: 'var(--veil-5)', display: 'grid', placeItems: 'center', fontSize: 28, fontWeight: 600 }}>C</span>
          <span style={{ fontSize: 24, color: 'var(--ink-2)' }}>{PERSONAL}</span>
        </div>
        {copy.inbox.folders.map((folder, i) => {
          const Icon = FOLDER_ICONS[i]
          return (
            <div key={folder} style={{ display: 'flex', alignItems: 'center', gap: 18, padding: '18px 22px', borderRadius: 16, background: i === 0 ? 'var(--surface)' : 'transparent', boxShadow: i === 0 ? '0 2px 10px rgba(var(--ink-rgb), 0.06)' : 'none', fontSize: 28, fontWeight: i === 0 ? 600 : 400, color: i === 0 ? 'var(--ink)' : 'var(--ink-2)' }}>
              <Icon size={30} strokeWidth={2} aria-hidden />
              <span style={{ flex: 1 }}>{folder}</span>
              {i === 0 ? <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: 24, color: phase === 'spam' ? 'var(--err)' : 'var(--ink-3)' }}>{copy.number(unread)}</span> : null}
            </div>
          )
        })}
      </aside>
      <main style={{ flex: 1, background: 'var(--surface)', padding: '64px 72px 0', overflow: 'hidden' }}>
        <header style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 36 }}>
          <h1 style={{ fontSize: 60, fontWeight: 600, letterSpacing: '-0.03em' }}>{copy.inbox.title}</h1>
          <span style={{ fontSize: 30, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: phase === 'spam' ? 'var(--err)' : 'var(--ink-3)' }}>{copy.inbox.unread(copy.number(unread))}</span>
        </header>
        <div style={{ position: 'relative' }}>
          {rows.map((row, index) => {
            const t = row.at < 0 ? 1 : ramp(frame, row.at, 7, EASE)
            if (row.at >= 0 && frame < row.at) return null
            const above = rows.slice(0, index).filter(r => r.at >= 0)
            const shift = above.reduce((sum, r) => sum + ramp(frame, r.at, 7, EASE), 0)
            const pending = rows.slice(0, index).length - above.length
            const y = (pending + shift) * ROW_H
            const flash = row.at < 0 ? 0 : 1 - ramp(frame, row.at + 4, 18, EASE)
            return (
              <div
                key={row.key}
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 0,
                  height: ROW_H,
                  translate: `0 ${y + mix(t, -ROW_H * 0.5, 0)}px`,
                  opacity: Math.min(1, t * 1.5),
                  display: 'grid',
                  gridTemplateColumns: '28px 340px 1fr auto',
                  alignItems: 'center',
                  gap: 24,
                  padding: '0 28px',
                  borderBottom: '2px solid var(--line-soft)',
                  background: `rgba(237, 242, 251, ${flash})`,
                  fontSize: 30,
                }}
              >
                <span style={{ width: 14, height: 14, borderRadius: 999, background: row.unread ? 'var(--link)' : 'transparent' }} />
                <span style={{ fontWeight: row.unread ? 600 : 400, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.from}</span>
                <span style={{ color: row.unread ? 'var(--ink)' : 'var(--ink-2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.subject}</span>
                <span style={{ fontSize: 25, color: 'var(--ink-3)' }}>{row.time}</span>
              </div>
            )
          })}
        </div>
      </main>
    </AbsoluteFill>
  )
}
