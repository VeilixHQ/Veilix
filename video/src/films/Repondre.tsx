import { Inbox, Reply, Send, Store } from 'lucide-react'
import { Bar, Button, Card, Cursor, Envelope, LogoMark, Pill, Scene, enter, mix, out, pressCurve, ramp, typed, useClock, useStage, type Lang } from '../kit'

const ALIAS = 'x7k2m9pl4q@alias.veilix.fr'

const TEXT = {
  fr: {
    cues: ['Vous répondez depuis votre boîte habituelle.', 'Veilix remplace votre adresse par l’alias.', 'La boutique ne voit que l’alias.'],
    myInbox: 'camille@exemple.fr, boîte de réception',
    site: 'boutique.example',
    subject: 'Votre commande est confirmée',
    via: 'reçu via',
    reply: 'Répondre',
    to: 'À',
    toValue: 'support@boutique.example',
    body: 'Bonjour, pouvez-vous changer l’adresse de livraison ?',
    send: 'Envoyer',
    you: 'Vous',
    youValue: 'camille@exemple.fr',
    relay: 'Veilix',
    relayValue: 'adresse remplacée',
    shop: 'La boutique',
    shopInbox: 'support@boutique.example, boîte de réception',
    from: 'De',
    reSubject: 'Re : Votre commande est confirmée',
    hidden: 'Votre adresse n’apparaît nulle part',
  },
  en: {
    cues: ['You reply from your usual inbox.', 'Veilix swaps your address for the alias.', 'The shop only sees the alias.'],
    myInbox: 'camille@example.com, inbox',
    site: 'shop.example',
    subject: 'Your order is confirmed',
    via: 'received via',
    reply: 'Reply',
    to: 'To',
    toValue: 'support@shop.example',
    body: 'Hello, could you change the delivery address?',
    send: 'Send',
    you: 'You',
    youValue: 'camille@example.com',
    relay: 'Veilix',
    relayValue: 'address swapped',
    shop: 'The shop',
    shopInbox: 'support@shop.example, inbox',
    from: 'From',
    reSubject: 'Re: Your order is confirmed',
    hidden: 'Your address appears nowhere',
  },
}

const A_END = 118
const B_END = 190

function Compose({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  const { frame } = useClock()
  const { W, H } = useStage()
  if (frame >= A_END) return null
  const top = H / 2 - 300
  const open = ramp(frame, 46, 16)
  const body = ramp(frame, 62, 36)
  const replyX = 40 + 110
  const replyY = top + 40 + 76 + 140 + 42
  const sendX = W - 40 - 110
  const sendY = top + 40 + 76 + 140 + 260 - 42
  return (
    <>
      <div style={{ position: 'absolute', left: 0, top, width: W, ...enter(frame, 0), ...(frame > A_END - 12 ? out(frame, A_END - 12) : {}) }}>
        <Card>
          <Bar><Inbox size={24} />{t.myInbox}</Bar>
          <div style={{ height: 140 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 26 }}>
              <strong style={{ fontWeight: 600 }}>{t.site}</strong>
              <span style={{ color: 'var(--ink-3)' }}>09:41</span>
            </div>
            <p style={{ marginTop: 8, fontSize: 30 }}>{t.subject}</p>
            <p style={{ marginTop: 8, fontSize: 22, color: 'var(--ink-3)' }}>{t.via} <span className="vx-mono">{ALIAS}</span></p>
          </div>
          {open === 0 ? (
            <Button variant="secondary" icon={<Reply size={28} />} pressed={pressCurve(frame, 40)} style={{ width: 220 }}>{t.reply}</Button>
          ) : (
            <div style={{ height: mix(open, 84, 260), overflow: 'hidden', opacity: open }}>
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', paddingBottom: 16, borderBottom: '1px solid var(--line)', fontSize: 24 }}>
                <span style={{ color: 'var(--ink-3)' }}>{t.to}</span>
                <span>{t.toValue}</span>
              </div>
              <p style={{ marginTop: 18, minHeight: 80, fontSize: 28, lineHeight: 1.4 }}>
                {typed(t.body, body)}
                {body < 1 && <span style={{ display: 'inline-block', width: 3, height: 32, marginLeft: 2, verticalAlign: 'middle', background: 'var(--ink)' }} />}
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button icon={<Send size={28} />} pressed={pressCurve(frame, 104)} style={{ width: 220 }}>{t.send}</Button>
              </div>
            </div>
          )}
        </Card>
      </div>
      <Cursor path={[{ at: 14, x: W - 100, y: H - 20 }, { at: 36, x: replyX, y: replyY }, { at: 70, x: replyX, y: replyY }, { at: 98, x: sendX, y: sendY }]} presses={[40, 104]} hideAfter={110} />
    </>
  )
}

function Node({ x, y, icon, role, value, dark, appear, pulse = 0 }: { x: number; y: number; icon: React.ReactNode; role: string; value: string; dark?: boolean; appear: number; pulse?: number }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: x - 145,
        top: y - 110,
        width: 290,
        height: 220,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        borderRadius: 30,
        textAlign: 'center',
        background: dark ? 'var(--ink)' : 'var(--surface)',
        color: dark ? 'var(--ink-inverse)' : 'var(--ink)',
        boxShadow: `0 24px 50px rgba(11,22,48,0.14), 0 0 0 ${mix(pulse, 0, 12)}px rgba(171,196,255,${mix(pulse, 0, 0.55)})`,
        opacity: appear,
        transform: `translateY(${mix(appear, 30, 0)}px)`,
      }}
    >
      <span style={{ width: 68, height: 68, borderRadius: '50%', display: 'grid', placeContent: 'center', background: dark ? 'rgba(255,255,255,0.12)' : 'var(--veil-2)' }}>{icon}</span>
      <span style={{ fontSize: 24, fontWeight: 600 }}>{role}</span>
      <span style={{ fontSize: 21, color: dark ? 'rgba(255,255,255,0.75)' : 'var(--ink-3)' }}>{value}</span>
    </div>
  )
}

function Relay({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  const { frame } = useClock()
  const { W, H } = useStage()
  if (frame < A_END - 6 || frame >= B_END) return null
  const y = H / 2 - 40
  const xs = [150, W / 2, W - 150]
  const leg1 = ramp(frame, 128, 22)
  const leg2 = ramp(frame, 156, 22)
  const x = frame < 154 ? mix(leg1, xs[0], xs[1]) : mix(leg2, xs[1], xs[2])
  const pulse = ramp(frame, 146, 5) * (1 - ramp(frame, 152, 14))
  const swapped = frame >= 152
  return (
    <div style={{ position: 'absolute', inset: 0, ...(frame > B_END - 12 ? out(frame, B_END - 12) : {}) }}>
      <div style={{ position: 'absolute', left: xs[0], right: W - xs[2], top: y - 1, height: 2, background: 'repeating-linear-gradient(90deg, var(--ink-3) 0 10px, transparent 10px 20px)', opacity: 0.35 }} />
      <Node x={xs[0]} y={y} icon={<Inbox size={32} />} role={t.you} value={t.youValue} appear={ramp(frame, A_END - 6, 14)} />
      <Node x={xs[1]} y={y} icon={<LogoMark size={34} />} role={t.relay} value={t.relayValue} dark appear={ramp(frame, A_END - 2, 14)} pulse={pulse} />
      <Node x={xs[2]} y={y} icon={<Store size={32} />} role={t.shop} value={t.site} appear={ramp(frame, A_END + 2, 14)} />
      {frame >= 126 && frame < 182 && (
        <>
          <Envelope x={x} y={y - 160} opacity={ramp(frame, 126, 4) * (1 - ramp(frame, 176, 6))} />
          <div className="vx-mono" style={{ position: 'absolute', left: x - 260, width: 520, top: y - 232, textAlign: 'center', fontSize: 22, color: swapped ? 'var(--link)' : 'var(--ink-3)', opacity: ramp(frame, 128, 6) * (1 - ramp(frame, 176, 6)) }}>
            {swapped ? ALIAS : t.youValue}
          </div>
        </>
      )}
    </div>
  )
}

function Received({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  const { frame } = useClock()
  const { W, H } = useStage()
  if (frame < B_END - 6) return null
  const top = H / 2 - 210
  const mark = ramp(frame, B_END + 16, 14)
  return (
    <div style={{ position: 'absolute', left: 0, top, width: W, ...enter(frame, B_END - 6) }}>
      <Card>
        <Bar><Store size={24} />{t.shopInbox}</Bar>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, padding: '18px 22px', borderRadius: 20, background: `rgba(226, 234, 252, ${mix(mark, 0, 1)})`, boxShadow: `inset 0 0 0 ${mix(mark, 0, 2)}px var(--veil-6)` }}>
          <span style={{ fontSize: 26, color: 'var(--ink-3)' }}>{t.from}</span>
          <span className="vx-mono" style={{ fontSize: 30 }}>{ALIAS}</span>
        </div>
        <p style={{ marginTop: 22, fontSize: 30 }}>{t.reSubject}</p>
        <p style={{ marginTop: 8, fontSize: 26, color: 'var(--ink-2)' }}>{t.body}</p>
        <div style={{ marginTop: 26, opacity: mark }}><Pill tone="ok">{t.hidden}</Pill></div>
      </Card>
    </div>
  )
}

export function Repondre({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  return (
    <Scene lang={lang} cues={[{ at: 0, text: t.cues[0] }, { at: A_END, text: t.cues[1] }, { at: B_END, text: t.cues[2] }]}>
      <Compose lang={lang} />
      <Relay lang={lang} />
      <Received lang={lang} />
    </Scene>
  )
}
