import { AbsoluteFill, Sequence } from 'remotion'
import { LogoMark } from '../kit'
import { Footage } from './Footage'

export type Person = { id: string; from: number; focus?: [number, number]; alias: string }

const GUTTER = 10

export function Triptych({ people, step }: { people: Person[]; step: number }) {
  const width = (1920 - GUTTER * (people.length - 1)) / people.length
  return (
    <AbsoluteFill style={{ background: 'var(--ink)' }}>
      {people.map((person, i) => (
        <Sequence key={person.id} from={i * step} layout="none">
          <div style={{ position: 'absolute', top: 0, bottom: 0, left: i * (width + GUTTER), width, overflow: 'hidden' }}>
            <Footage id={person.id} from={person.from} focus={person.focus} />
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: 48, display: 'flex', justifyContent: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 14, padding: '16px 24px', borderRadius: 999, background: 'rgba(255, 255, 255, 0.95)', boxShadow: '0 16px 40px rgba(var(--ink-rgb), 0.32)' }}>
                <LogoMark size={28} color="var(--ink)" />
                <span className="vx-mono" style={{ fontSize: 27, color: 'var(--ink)' }}>{person.alias}</span>
              </span>
            </div>
          </div>
        </Sequence>
      ))}
    </AbsoluteFill>
  )
}
