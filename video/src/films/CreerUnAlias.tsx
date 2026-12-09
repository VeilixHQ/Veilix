import { Check, Copy, Globe, Inbox, Paperclip, Sparkles, UserPlus } from 'lucide-react'
import { Bar, Button, Card, Closing, Cursor, Done, Envelope, LogoMark, Scene, Toggle, enter, mix, out, pressCurve, ramp, scramble, typed, useClock, useStage, type Lang } from '../kit'

const ALIAS_LOCAL = 'x7k2m9pl4q'
const ALIAS = `${ALIAS_LOCAL}@alias.veilix.fr`

const TEXT = {
  fr: {
    cues: ['Un clic, et l’alias est créé.', 'Vous le copiez.', 'Vous l’utilisez pour vous inscrire.', 'Les e-mails arrivent dans votre boîte habituelle.', ''],
    title: 'Mes alias',
    create: 'Nouvel alias',
    empty: 'Aucun alias pour l’instant',
    copy: 'Copier',
    copied: 'Copié',
    site: 'boutique.example',
    signupTitle: 'Créer un compte',
    name: 'Nom',
    nameValue: 'Camille',
    email: 'Adresse e-mail',
    signup: 'S’inscrire',
    signedUp: 'Compte créé avec votre alias',
    sender: 'Le site',
    alias: 'Votre alias',
    inbox: 'Votre boîte',
    inboxValue: 'camille@exemple.fr',
    subject: 'Votre commande est confirmée',
    via: 'reçu via',
    closing: 'Le site voit l’alias. Vous seul voyez votre adresse.',
    closingSub: 'veilix.fr',
  },
  en: {
    cues: ['One click, and the alias exists.', 'You copy it.', 'You use it to sign up.', 'Emails land in your usual inbox.', ''],
    title: 'My aliases',
    create: 'New alias',
    empty: 'No alias yet',
    copy: 'Copy',
    copied: 'Copied',
    site: 'shop.example',
    signupTitle: 'Create an account',
    name: 'Name',
    nameValue: 'Camille',
    email: 'Email address',
    signup: 'Sign up',
    signedUp: 'Account created with your alias',
    sender: 'The site',
    alias: 'Your alias',
    inbox: 'Your inbox',
    inboxValue: 'camille@example.com',
    subject: 'Your order is confirmed',
    via: 'received via',
    closing: 'The site sees the alias. Only you see your address.',
    closingSub: 'veilix.fr',
  },
}

const A_END = 150
const B_END = 270
const C_END = 390

function Dashboard({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  const { frame } = useClock()
  const { W, H } = useStage()
  const cardTop = H / 2 - 190
  const created = frame >= 82
  const scrambleProgress = ramp(frame, 52, 30)
  const local = frame < 52 ? '' : scramble(ALIAS_LOCAL, scrambleProgress, 'alias', frame)
  const settle = ramp(frame, 82, 12)
  const toggle = ramp(frame, 90, 8)
  const copied = frame >= 116
  const buttonX = W - 40 - 150
  const buttonY = cardTop + 40 + 42
  const copyX = 40 + 856 - 28 - 92 - 20 - 85
  const copyY = cardTop + 156 + 60
  if (frame >= A_END) return null
  return (
    <>
      <div style={{ position: 'absolute', left: 0, top: cardTop, width: W, ...enter(frame, 0), ...(frame > A_END - 14 ? out(frame, A_END - 14) : {}) }}>
        <Card style={{ height: 316 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 84 }}>
            <span style={{ fontSize: 46, fontWeight: 600, letterSpacing: '-0.03em' }}>{t.title}</span>
            <Button icon={<Sparkles size={30} />} pressed={pressCurve(frame, 48)} style={{ width: 300 }}>{t.create}</Button>
          </div>
          <div
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              height: 120,
              marginTop: 32,
              padding: '0 28px',
              borderRadius: 24,
              border: created ? `1.5px solid ${settle < 1 ? 'var(--ok-line)' : 'var(--line)'}` : `1.5px dashed ${frame >= 52 ? 'var(--veil-7)' : 'var(--line-strong)'}`,
              background: created ? (settle < 1 ? 'var(--ok-bg)' : 'var(--surface)') : 'var(--surface-sunken)',
              boxShadow: created ? `0 0 0 ${mix(settle, 0, 8)}px rgba(18,121,75,${mix(settle, 0.12, 0)})` : 'none',
            }}
          >
            {local ? (
              <span className="vx-mono" style={{ fontSize: 32 }}>
                {local}
                <span style={{ color: 'var(--ink-3)' }}>@alias.veilix.fr</span>
              </span>
            ) : (
              <span style={{ fontSize: 28, color: 'var(--ink-3)' }}>{t.empty}</span>
            )}
            {created && (
              <div style={{ position: 'absolute', right: 28, top: 0, bottom: 0, display: 'flex', alignItems: 'center', gap: 20, opacity: toggle }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    width: 170,
                    height: 60,
                    borderRadius: 999,
                    border: '1.5px solid var(--line-strong)',
                    fontSize: 24,
                    fontWeight: 500,
                    color: copied ? 'var(--ok)' : 'var(--ink)',
                    background: copied ? 'var(--ok-bg)' : 'var(--surface)',
                    transform: `scale(${1 - 0.06 * pressCurve(frame, 112)})`,
                  }}
                >
                  {copied ? <Check size={24} strokeWidth={2.6} /> : <Copy size={24} />}
                  {copied ? t.copied : t.copy}
                </span>
                <Toggle on={toggle} />
              </div>
            )}
          </div>
        </Card>
      </div>
      <Cursor
        path={[
          { at: 16, x: W - 60, y: H - 40 },
          { at: 44, x: buttonX, y: buttonY },
          { at: 92, x: buttonX, y: buttonY },
          { at: 108, x: copyX, y: copyY },
        ]}
        presses={[48, 112]}
        hideAfter={128}
      />
    </>
  )
}

function Field({ label, children, focus = 0 }: { label: string; children: React.ReactNode; focus?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 22 }}>
      <span style={{ fontSize: 24, fontWeight: 500 }}>{label}</span>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          height: 80,
          padding: '0 24px',
          borderRadius: 18,
          border: `1.5px solid ${focus > 0.5 ? 'var(--veil-7)' : 'var(--line-input)'}`,
          boxShadow: `0 0 0 ${mix(focus, 0, 7)}px rgba(171,196,255,0.4)`,
          fontSize: 28,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
        }}
      >
        {children}
      </div>
    </div>
  )
}

function Signup({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  const { frame } = useClock()
  const { W, H } = useStage()
  if (frame < A_END - 6 || frame >= B_END) return null
  const top = H / 2 - 298
  const typing = ramp(frame, 176, 24)
  const focus = ramp(frame, 170, 8) * (1 - ramp(frame, 226, 8))
  const done = ramp(frame, 238, 12)
  const buttonX = (W - 720) / 2 + 360
  const buttonY = top + 514
  return (
    <>
      <div style={{ position: 'absolute', left: (W - 720) / 2, top, width: 720, ...enter(frame, A_END - 6), ...(frame > B_END - 14 ? out(frame, B_END - 14) : {}) }}>
        <Card style={{ height: 596 }}>
          <Bar><Globe size={24} />{t.site}</Bar>
          <p style={{ fontSize: 40, fontWeight: 600, letterSpacing: '-0.02em', height: 48, marginBottom: 24 }}>{t.signupTitle}</p>
          <Field label={t.name}>{t.nameValue}</Field>
          <Field label={t.email} focus={focus}>
            <span className="vx-mono" style={{ fontSize: 28 }}>{typed(ALIAS, typing)}</span>
            {focus > 0.5 && typing < 1 && <span style={{ width: 3, height: 36, marginLeft: 2, background: 'var(--ink)' }} />}
          </Field>
          {done > 0 ? (
            <Done t={done}>{t.signedUp}</Done>
          ) : (
            <Button icon={<UserPlus size={30} />} pressed={pressCurve(frame, 232)} style={{ width: '100%' }}>{t.signup}</Button>
          )}
        </Card>
      </div>
      <Cursor path={[{ at: 202, x: W - 80, y: H - 30 }, { at: 228, x: buttonX + 120, y: buttonY }]} presses={[232]} hideAfter={246} />
    </>
  )
}

function Node({ x, y, icon, role, value, dark, appear, pulse = 0 }: { x: number; y: number; icon: React.ReactNode; role: string; value: string; dark?: boolean; appear: number; pulse?: number }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: x - 145,
        top: y - 120,
        width: 290,
        height: 240,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        padding: 20,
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
      <span style={{ fontSize: 22, color: dark ? 'rgba(255,255,255,0.75)' : 'var(--ink-3)' }}>{role}</span>
      <span className={dark ? 'vx-mono' : undefined} style={{ fontSize: dark ? 21 : 24, fontWeight: dark ? 500 : 600, lineHeight: 1.3 }}>{dark ? <>{value.split('@')[0]}<br />@{value.split('@')[1]}</> : value}</span>
    </div>
  )
}

function Flow({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  const { frame } = useClock()
  const { W, H } = useStage()
  if (frame < B_END - 8 || frame >= C_END) return null
  const y = H / 2 - 130
  const xs = [150, W / 2, W - 150]
  const leg1 = ramp(frame, 292, 28)
  const leg2 = ramp(frame, 326, 28)
  const envX = frame < 324 ? mix(leg1, xs[0], xs[1]) : mix(leg2, xs[1], xs[2])
  const envOpacity = ramp(frame, 290, 4) * (1 - ramp(frame, 352, 6))
  const pulse = ramp(frame, 318, 6) * (1 - ramp(frame, 326, 14))
  const mail = ramp(frame, 354, 18)
  const exit = frame > C_END - 14 ? out(frame, C_END - 14) : {}
  return (
    <div style={{ position: 'absolute', inset: 0, ...exit }}>
      <div style={{ position: 'absolute', left: xs[0], right: W - xs[2], top: y - 1, height: 2, background: 'repeating-linear-gradient(90deg, var(--ink-3) 0 10px, transparent 10px 20px)', opacity: 0.35 * ramp(frame, 276, 12) }} />
      <Node x={xs[0]} y={y} icon={<Globe size={32} />} role={t.sender} value={t.site} appear={ramp(frame, B_END - 8, 16)} />
      <Node x={xs[1]} y={y} icon={<LogoMark size={34} />} role={t.alias} value={ALIAS} dark appear={ramp(frame, B_END - 3, 16)} pulse={pulse} />
      <Node x={xs[2]} y={y} icon={<Inbox size={32} />} role={t.inbox} value={t.inboxValue} appear={ramp(frame, B_END + 2, 16)} />
      {frame >= 290 && frame < 360 && <Envelope x={envX} y={y - 150} opacity={envOpacity} />}
      <div style={{ position: 'absolute', left: (W - 760) / 2, top: y + 170, width: 760, opacity: mail, transform: `translateY(${mix(mail, 30, 0)}px)` }}>
        <Card style={{ padding: '30px 36px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 26, marginBottom: 8 }}>
            <strong style={{ fontWeight: 600 }}>{t.site}</strong>
            <span style={{ color: 'var(--ink-3)' }}>09:41</span>
          </div>
          <p style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 30 }}>{t.subject}<Paperclip size={24} color="var(--ink-3)" /></p>
          <p style={{ marginTop: 10, fontSize: 22, color: 'var(--ink-3)' }}>{t.via} <span className="vx-mono">{ALIAS}</span></p>
        </Card>
      </div>
    </div>
  )
}

export function CreerUnAlias({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  return (
    <Scene lang={lang} cues={[{ at: 0, text: t.cues[0] }, { at: 96, text: t.cues[1] }, { at: A_END, text: t.cues[2] }, { at: B_END, text: t.cues[3] }, { at: C_END, text: t.cues[4] }]}>
      <Dashboard lang={lang} />
      <Signup lang={lang} />
      <Flow lang={lang} />
      <Closing start={C_END + 2} title={t.closing} sub={t.closingSub} />
    </Scene>
  )
}
