import type { ReactNode } from 'react'
import { Ban, Inbox, ShieldAlert } from 'lucide-react'
import { Card, Envelope, Pill, Toggle, mix, ramp, useClock } from '../kit'

export type Trip = { start: number; blocked: boolean; duration?: number }

export function laneGeometry(W: number, H: number) {
  const cardTop = H / 2 - 50
  return { cardTop, laneY: cardTop - 120, toggleX: W - 40 - 46, toggleY: cardTop + 74, fromX: 150, toX: W - 150, midX: W / 2 }
}

export function Lane({ W, laneY, from, fromTone = 'plain', to, trips }: { W: number; laneY: number; from: ReactNode; fromTone?: 'plain' | 'warn'; to: string; trips: Trip[] }) {
  const { frame } = useClock()
  return (
    <>
      <div style={{ position: 'absolute', left: 150, right: 150, top: laneY - 1, height: 2, background: 'repeating-linear-gradient(90deg, var(--ink-3) 0 10px, transparent 10px 20px)', opacity: 0.35 }} />
      <div style={{ position: 'absolute', left: 0, top: laneY - 22 }}><Pill tone={fromTone}>{from}</Pill></div>
      <div style={{ position: 'absolute', right: 0, top: laneY - 22 }}>
        <Pill><Inbox size={22} style={{ marginRight: 10 }} />{to}</Pill>
      </div>
      {trips.map(trip => {
        const duration = trip.duration ?? 30
        if (frame < trip.start || frame > trip.start + duration + 14) return null
        const p = ramp(frame, trip.start, duration)
        if (trip.blocked) {
          const travel = ramp(frame, trip.start, duration * 0.6)
          const x = mix(travel, 300, W / 2 - 60)
          const hit = ramp(frame, trip.start + duration * 0.6, 6)
          const fade = 1 - ramp(frame, trip.start + duration * 0.6 + 8, 12)
          return (
            <div key={trip.start}>
              <Envelope x={x} y={laneY} opacity={ramp(frame, trip.start, 5) * fade} tone={hit > 0 ? 'err' : 'ink'} scale={1 - 0.12 * hit} />
              {hit > 0 && (
                <span style={{ position: 'absolute', left: W / 2 - 60 + 30, top: laneY - 60, color: 'var(--err)', opacity: hit * fade, transform: `scale(${mix(hit, 0.6, 1)})` }}>
                  <Ban size={34} strokeWidth={2.4} />
                </span>
              )}
            </div>
          )
        }
        const x = mix(p, 300, W - 300)
        const opacity = ramp(frame, trip.start, 5) * (1 - ramp(frame, trip.start + duration - 4, 6))
        return <Envelope key={trip.start} x={x} y={laneY} opacity={opacity} />
      })}
    </>
  )
}

export function AliasCard({ W, top, address, note, stats, on, disabledLabel, warning }: { W: number; top: number; address: string; note: string; stats: string; on: number; disabledLabel?: string; warning?: { t: number; title: string; sep: string; text: string } }) {
  const off = 1 - on
  return (
    <div style={{ position: 'absolute', left: 0, top, width: W }}>
      <Card style={{ padding: '36px 40px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, height: 76 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 }}>
            <span className="vx-mono" style={{ fontSize: 32, color: off > 0.5 ? 'var(--ink-3)' : 'var(--ink)' }}>{address}</span>
            {disabledLabel && off > 0 && <span style={{ opacity: off }}><Pill>{disabledLabel}</Pill></span>}
          </div>
          <Toggle on={on} />
        </div>
        <p style={{ marginTop: 6, fontSize: 28, color: off > 0.5 ? 'var(--ink-3)' : 'var(--ink)' }}>{note}</p>
        <p style={{ marginTop: 10, fontSize: 24, color: 'var(--ink-3)', fontVariantNumeric: 'tabular-nums' }}>{stats}</p>
        {warning && warning.t > 0 && (
          <div style={{ overflow: 'hidden', height: mix(warning.t, 0, 150), marginTop: mix(warning.t, 0, 22) }}>
            <div style={{ display: 'flex', gap: 16, padding: '22px 24px', borderRadius: 20, background: 'var(--warn-bg)', color: 'var(--warn)', fontSize: 24, lineHeight: 1.4, opacity: warning.t }}>
              <ShieldAlert size={30} style={{ flex: 'none', marginTop: 2 }} />
              <span><strong style={{ fontWeight: 600 }}>{warning.title}</strong>{warning.sep}{warning.text}</span>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
