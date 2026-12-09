import { AbsoluteFill, Easing, Img, staticFile, useCurrentFrame } from 'remotion'
import { EASE, EASE_IN_OUT, mix, ramp, type Lang } from '../kit'
import { HERO_COPY } from './copy'
import rectsFr from '../../public/ui/fr/rects.json'
import rectsEn from '../../public/ui/en/rects.json'

type Rect = { x: number; y: number; w: number; h: number }
export type Rects = { generate?: Rect; label?: Rect; alias?: Rect; copy?: Rect; blocked?: Rect }

const RECTS: Record<Lang, Record<string, Rects>> = { fr: rectsFr, en: rectsEn }
const STAGE_H = 1000
const FIT = STAGE_H / 1080
const CAMERA = Easing.bezier(0.25, 0.1, 0.25, 1)

function center(r: Rect) {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 }
}

function Cursor({ x, y, press }: { x: number; y: number; press: number }) {
  return (
    <svg width={58} height={58} viewBox="0 0 24 24" style={{ position: 'absolute', left: x - 6, top: y - 4, scale: String(1 - press * 0.16), transformOrigin: '6px 4px', filter: 'drop-shadow(0 6px 10px rgba(11, 22, 48, 0.35))' }}>
      <path d="M5.5 3.2 19 12.4l-6.3 1.1 3.6 6.9-2.6 1.3-3.6-6.9L5.5 19.4z" fill="#0b1630" stroke="#fff" strokeWidth={1.8} strokeLinejoin="round" />
    </svg>
  )
}

export function UiScreen({ lang, state, focus, cursor, from = 0, to = 1, frames = 60, pulse = [] }: { lang: Lang; state: string; focus?: keyof Rects; cursor?: { to: keyof Rects; click: number }; from?: number; to?: number; frames?: number; pulse?: number[] }) {
  const frame = useCurrentFrame()
  const rects = RECTS[lang][state] ?? {}
  const target = focus ? rects[focus] : undefined
  const focusY = target ? center(target).y : 540
  const k = mix(ramp(frame, 0, frames, CAMERA), from, to)
  const scale = mix(k, FIT, 1)
  const endY = Math.min(0, Math.max(STAGE_H - 1080, STAGE_H / 2 - focusY))
  const tx = (1920 - 1920 * scale) / 2
  const ty = mix(k, 0, endY)
  const clickRect = cursor ? rects[cursor.to] : undefined
  let pointer: { x: number; y: number; press: number; ring: number } | undefined
  if (cursor && clickRect) {
    const end = center(clickRect)
    const startPoint = { x: end.x + 300, y: end.y + 220 }
    const travel = ramp(frame, cursor.click - 26, 22, EASE_IN_OUT)
    const press = ramp(frame, cursor.click - 2, 3, EASE) * (1 - ramp(frame, cursor.click + 3, 5, EASE))
    pointer = { x: mix(travel, startPoint.x, end.x), y: mix(travel, startPoint.y, end.y), press, ring: frame >= cursor.click ? ramp(frame, cursor.click, 10, EASE) : 0 }
  }
  const lastPulse = pulse.filter(p => p <= frame).pop()
  const glow = lastPulse === undefined ? 0 : 1 - ramp(frame, lastPulse + 4, 16, EASE)
  const pressed = cursor && clickRect && frame >= cursor.click - 1 && frame <= cursor.click + 4
  return (
    <AbsoluteFill style={{ background: 'var(--veil-1)' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: STAGE_H, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, scale: String(scale), transformOrigin: '0 0', translate: `${tx}px ${ty}px` }}>
          <Img src={staticFile(`ui/${lang}/${state}.png`)} style={{ width: 1920, height: 1080 }} />
          {target && glow > 0 ? (
            <span style={{ position: 'absolute', left: target.x - 14, top: target.y - 10, width: target.w + 28, height: target.h + 20, borderRadius: 12, background: `rgba(171, 196, 255, ${0.35 * glow})`, boxShadow: `0 0 0 3px rgba(171, 196, 255, ${glow})` }} />
          ) : null}
          {pressed && clickRect ? (
            <span style={{ position: 'absolute', left: clickRect.x, top: clickRect.y, width: clickRect.w, height: clickRect.h, borderRadius: 999, background: 'rgba(255, 255, 255, 0.14)', scale: '0.97' }} />
          ) : null}
          {pointer && clickRect ? (
            <>
              {pointer.ring > 0 && pointer.ring < 1 ? (
                <span style={{ position: 'absolute', left: center(clickRect).x, top: center(clickRect).y, width: 0, height: 0 }}>
                  <span style={{ position: 'absolute', left: -mix(pointer.ring, 40, 90), top: -mix(pointer.ring, 40, 90), width: mix(pointer.ring, 80, 180), height: mix(pointer.ring, 80, 180), borderRadius: 999, border: '3px solid #abc4ff', opacity: 1 - pointer.ring }} />
                </span>
              ) : null}
              <Cursor x={pointer.x} y={pointer.y} press={pointer.press} />
            </>
          ) : null}
        </div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1080 - STAGE_H, display: 'grid', placeItems: 'center', color: 'var(--ink-2)', fontSize: 26, fontWeight: 500 }}>
        {HERO_COPY[lang].notice}
      </div>
    </AbsoluteFill>
  )
}
