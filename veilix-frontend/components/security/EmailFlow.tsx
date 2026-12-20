import { Inbox, Send, Server, ShieldCheck } from 'lucide-react'

const COPY = {
  fr: {
    caption: 'Le trajet d’un e-mail envoyé à votre alias',
    steps: [
      { icon: Send, title: 'L’expéditeur', where: 'Un site, une boutique, une lettre d’information', text: 'Il écrit à votre alias. Il ne connaît que cette adresse.' },
      { icon: Server, title: 'Réception', where: 'Stalwart, serveur Veilix à Falkenstein', text: 'Notre propre serveur de messagerie reçoit le message, sans prestataire extérieur.' },
      { icon: ShieldCheck, title: 'Relais Veilix', where: 'Hetzner, Falkenstein', checks: ['Retrouve l’alias et applique vos blocages', 'Contrôle SPF, DKIM, DMARC et anti-spam', 'Déchiffre votre adresse, le temps de la remise', 'Chiffre le message en PGP si vous l’avez activé'] },
      { icon: Inbox, title: 'Votre boîte', where: 'Gmail, Outlook, Proton…', text: 'Scaleway (Paris) remet le message, ou notre serveur directement pour Outlook.com, Hotmail et Live. Votre vraie adresse n’a jamais été révélée.' },
    ],
    stored: 'Vos e-mails sont relayés, jamais archivés\u00a0: leur copie de secours, chiffrée le temps du transit, est effacée dès la remise, au plus tard après 10 minutes.',
    limit: 'Limite à connaître\u00a0: sans PGP, l’e-mail n’est pas chiffré de bout en bout, comme tout e-mail classique.',
  },
  en: {
    caption: 'The journey of an email sent to your alias',
    steps: [
      { icon: Send, title: 'The sender', where: 'A website, a shop, a newsletter', text: 'They write to your alias. That is the only address they know.' },
      { icon: Server, title: 'Reception', where: 'Stalwart, Veilix server in Falkenstein', text: 'Our own mail server receives the message, with no outside provider.' },
      { icon: ShieldCheck, title: 'Veilix relay', where: 'Hetzner, Falkenstein', checks: ['Finds the alias and applies your blocks', 'Checks SPF, DKIM, DMARC and spam', 'Decrypts your address, for delivery only', 'Encrypts the message with PGP if enabled'] },
      { icon: Inbox, title: 'Your inbox', where: 'Gmail, Outlook, Proton…', text: 'Scaleway (Paris) delivers the message, or our server does directly for Outlook.com, Hotmail and Live. Your real address was never revealed.' },
    ],
    stored: 'Your emails are relayed, never archived: their backup copy, encrypted while in transit, is erased once delivered, after 10 minutes at most.',
    limit: 'Worth knowing: without PGP, email is not end-to-end encrypted, like any regular email.',
  },
} as const

export function EmailFlow({ lang }: { lang: 'fr' | 'en' }) {
  const x = COPY[lang]
  return (
    <figure className="sec-flow">
      <figcaption className="sr-only">{x.caption}</figcaption>
      <ol className="sec-flow__steps">
        {x.steps.map((step, i) => {
          const Icon = step.icon
          const relay = 'checks' in step
          return (
            <li key={step.title} className="sec-flow__step" data-relay={relay || undefined}>
              {i > 0 && <span className="sec-flow__arrow" aria-hidden />}
              <span className="sec-flow__icon" aria-hidden><Icon /></span>
              <span className="sec-flow__title">{step.title}</span>
              <span className="sec-flow__where">{step.where}</span>
              {relay
                ? <ul className="sec-flow__checks">{step.checks.map(c => <li key={c}>{c}</li>)}</ul>
                : <span className="sec-flow__text">{step.text}</span>}
            </li>
          )
        })}
      </ol>
      <div className="sec-flow__notes">
        <p className="sec-flow__note" data-tone="ok">{x.stored}</p>
        <p className="sec-flow__note">{x.limit}</p>
      </div>
    </figure>
  )
}
