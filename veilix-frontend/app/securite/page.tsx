'use client'
import Link from 'next/link'
import { Activity, ArrowRight, ArrowUpRight, Ban, CodeXml, KeyRound, LockKeyhole, Mail, Route, Server, ShieldAlert, UserX, type LucideIcon } from 'lucide-react'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { T } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { useLang } from '@/hooks/useLang'
import { StatusPanel } from '@/components/security/StatusPanel'
import { EmailFlow } from '@/components/security/EmailFlow'
import { KeyChain } from '@/components/security/KeyChain'
import '@/components/security/security.css'

function Block({ id, icon: Icon, title, intro, children }: { id: string; icon: LucideIcon; title: string; intro?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="sec-block">
      <div className="sec-block__head">
        <span className="sec-block__icon" aria-hidden><Icon /></span>
        <h2 id={`${id}-title`} className="sec-block__title">{title}</h2>
      </div>
      {intro && <p className="sec-text sec-block__intro">{intro}</p>}
      {children}
    </section>
  )
}

const EXTRA = {
  fr: {
    updated: 'Mise à jour le 4 décembre 2026',
    status: { title: 'État du service', intro: 'Mesuré en continu de l’extérieur. Si un incident survient, il apparaît ici et sur la page d’état, sans attendre notre communication.' },
    flow: { title: 'Le trajet d’un e-mail', intro: 'Ce qui se passe, étape par étape, quand quelqu’un écrit à l’un de vos alias.' },
    rest: { title: 'Le chiffrement au repos', intro: 'Ce que contient notre base de données, et pourquoi sa copie seule ne suffit pas à lire vos adresses.' },
    leaks: { title: 'Vos comptes déjà exposés', body: "Veilix protège les adresses que vous donnerez demain. Pour celles déjà en circulation, vérifiez si elles figurent dans une fuite et si vos mots de passe sont connus des attaquants.", mail: 'Savoir si votre adresse mail a été piratée', password: 'Vérifier si un mot de passe est compromis' },
  },
  en: {
    updated: 'Updated on 4 December 2026',
    status: { title: 'Service status', intro: 'Measured continuously from the outside. If an incident occurs, it shows up here and on the status page, without waiting for our announcement.' },
    flow: { title: 'The journey of an email', intro: 'What happens, step by step, when someone writes to one of your aliases.' },
    rest: { title: 'Encryption at rest', intro: 'What our database contains, and why a copy of it alone is not enough to read your addresses.' },
    leaks: { title: 'Accounts already exposed', body: 'Veilix protects the addresses you hand out from now on. For those already out there, check whether they appear in a breach and whether your passwords are known to attackers.', mail: 'Check if your email address was hacked (FR)', password: 'Check if a password is compromised (FR)' },
  },
} as const

export default function Securite() {
  const [lang, setLang] = useLang()
  const t = T[lang]
  const s = PT[lang].securite
  const x = EXTRA[lang]
  const toc: [string, string][] = [
    ['etat', x.status.title],
    ['trajet', x.flow.title],
    ['chiffrement', x.rest.title],
    ['knows', s.knows.title],
    ['does-not', s.doesNot.title],
    ['key', s.key.title],
    ['verify', s.verify.title],
    ['infra', s.infra.title],
    ['leaks', x.leaks.title],
    ['report', s.report.title],
  ]

  return (
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" />

      <main id="contenu" className="page-wrap sec-page">
        <div className="doc-head sec-head">
          <div className="doc-eyebrow">{s.kicker}</div>
          <h1 className="ui-h1">{s.title}</h1>
          <p className="sec-lead">{s.sub}</p>
          <p className="sec-text">
            {lang === 'fr' ? 'Le détail, donnée par donnée, avec les prestataires et les limites : ' : 'Every piece of data in detail, with providers and limits: '}
            <Link href="/transparence" className="doc-strong-link">{lang === 'fr' ? 'page Transparence' : 'Transparency page (FR)'}</Link>.
          </p>
          <p className="doc-meta">{x.updated}</p>
        </div>

        <div className="sec-grid">
          <nav aria-label={s.nav} className="sec-toc">
            <p className="sec-toc__title">{s.nav}</p>
            {toc.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
          </nav>

          <div className="sec-blocks">
            <Block id="etat" icon={Activity} title={x.status.title} intro={x.status.intro}>
              <StatusPanel lang={lang} />
            </Block>

            <Block id="trajet" icon={Route} title={x.flow.title} intro={x.flow.intro}>
              <EmailFlow lang={lang} />
            </Block>

            <Block id="chiffrement" icon={LockKeyhole} title={x.rest.title} intro={x.rest.intro}>
              <KeyChain lang={lang} />
            </Block>

            <Block id="knows" icon={UserX} title={s.knows.title}>
              <p className="sec-strong">{s.knows.lead}</p>
              <p className="sec-text">{s.knows.body}</p>
              <Link href="/confidentialite" className="sec-link">{s.knows.link}<ArrowRight aria-hidden /></Link>
            </Block>

            <Block id="does-not" icon={Ban} title={s.doesNot.title}>
              <ul className="sec-list">
                {s.doesNot.items.map(item => <li key={item}>{item}</li>)}
              </ul>
            </Block>

            <Block id="key" icon={KeyRound} title={s.key.title}>
              <ol className="sec-steps">
                {s.key.steps.map((step, i) => (
                  <li key={step} data-last={i === s.key.steps.length - 1 || undefined}>{step}</li>
                ))}
              </ol>
            </Block>

            <Block id="verify" icon={CodeXml} title={s.verify.title}>
              <p className="sec-text">{s.verify.body}</p>
              <a href="https://github.com/VeilixHQ/Veilix" target="_blank" rel="noopener noreferrer" className="sec-link">
                {s.verify.link}<ArrowUpRight aria-hidden />
                <span className="sr-only"> ({s.newTab})</span>
              </a>
            </Block>

            <Block id="infra" icon={Server} title={s.infra.title}>
              <p className="sec-strong">{s.infra.lead}</p>
              <dl className="sec-infra">
                {s.infra.rows.map(row => (
                  <div key={row.name}>
                    <dt>{row.name}</dt>
                    <dd>{row.role}</dd>
                  </div>
                ))}
              </dl>
              <Link href="/confidentialite" className="sec-link">{s.infra.link}<ArrowRight aria-hidden /></Link>
            </Block>

            <Block id="leaks" icon={ShieldAlert} title={x.leaks.title}>
              <p className="sec-text">{x.leaks.body}</p>
              <div className="sec-links">
                <Link href="/adresse-mail-piratee" className="sec-link">{x.leaks.mail}<ArrowRight aria-hidden /></Link>
                <Link href="/mot-de-passe-compromis" className="sec-link">{x.leaks.password}<ArrowRight aria-hidden /></Link>
              </div>
            </Block>

            <Block id="report" icon={Mail} title={s.report.title}>
              <p className="sec-text">{s.report.body}</p>
              <p className="sec-commitment">{s.report.pending}</p>
              <a href="mailto:security@veilix.fr" className="ui-btn ui-btn--secondary sec-report">{s.report.cta}</a>
            </Block>
          </div>
        </div>
      </main>

      <SiteFooter t={t} />
    </div>
  )
}
