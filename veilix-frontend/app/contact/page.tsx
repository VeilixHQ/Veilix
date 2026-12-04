'use client'
import { Button, Input, Notice, Textarea } from '@/components/ui'
import { Mail, MessageSquare } from 'lucide-react'
import { useState } from 'react'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { T } from '@/lib/translations'
import { PT } from '@/lib/translations-pages'
import { useLang } from '@/hooks/useLang'

export default function Contact() {
  const [lang, setLang] = useLang()
  const t = T[lang]
  const pt = PT[lang].contact

  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    window.location.href = `mailto:contact@veilix.fr?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`
    setSent(true)
  }

  return (
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" hideNavLinks />

      <main id="contenu" className="page-wrap doc doc--narrow">
        <div className="doc-head">
          <div className="doc-eyebrow">{pt.kicker}</div>
          <h1 className="ui-h1">{pt.title}</h1>
          <p className="doc-body">{pt.sub}</p>
        </div>

        <div className="contact-channels">
          {[
            { icon: <Mail aria-hidden />, label: pt.email, value: 'contact@veilix.fr', href: 'mailto:contact@veilix.fr', external: false },
            { icon: <MessageSquare aria-hidden />, label: pt.discord, value: pt.discordValue, href: 'https://discord.gg/Cfze5qmvhV', external: true },
          ].map(c => (
            <a key={c.href} href={c.href} className="contact-channel" {...(c.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
              <span className="contact-channel__icon">{c.icon}</span>
              <span>
                <span className="contact-channel__label">{c.label}</span>
                <span className="contact-channel__value">{c.value}</span>
              </span>
            </a>
          ))}
        </div>

        <section className="contact-directory">
          <h2 className="contact-directory__title">{pt.addressesTitle}</h2>
          <dl>
            {pt.addresses.map(item => (
              <div key={item.email} className="contact-directory__row">
                <dt>{item.role}</dt>
                <dd><a href={`mailto:${item.email}`}>{item.email}</a></dd>
              </div>
            ))}
          </dl>
        </section>

        {!sent ? (
          <section className="doc-card">
            <h2 className="doc-card__title">{pt.formTitle}</h2>
            <form onSubmit={handleSubmit} className="contact-form">
              <Input label={pt.subjectLabel} type="text" value={subject} onChange={e => setSubject(e.target.value)} placeholder={pt.subjectPlaceholder} required />
              <Textarea label={pt.messageLabel} value={message} onChange={e => setMessage(e.target.value)} placeholder={pt.messagePlaceholder} rows={5} required />
              <Button type="submit" action="send" block size="lg">{pt.send}</Button>
            </form>
          </section>
        ) : (
          <Notice tone="ok" title={pt.sentTitle} role="status">{pt.sentDesc}</Notice>
        )}
      </main>

      <SiteFooter t={t} />
    </div>
  )
}