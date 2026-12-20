import { Fingerprint, KeyRound, LockKeyhole, Vault } from 'lucide-react'

const COPY = {
  fr: {
    caption: 'Comment vos données sont chiffrées au repos',
    layers: [
      { icon: Vault, title: 'Clé maîtresse', text: 'Conservée hors de la base de données.' },
      { icon: KeyRound, title: 'Clé de votre compte', text: 'AES-256-GCM, unique à votre compte, enregistrée chiffrée par la clé maîtresse.' },
      { icon: LockKeyhole, title: 'Vos données', chips: ['Adresses de destination', 'Adresse de contact', 'Expéditeurs bloqués', 'Correspondants'] },
    ],
    link: 'chiffre',
    sideTitle: 'Ce que le serveur ne peut pas ouvrir',
    side: [
      'Votre clé d’accès\u00a0: il n’en garde qu’une empreinte SHA-256.',
      'Votre passkey ou votre fichier\u00a0: un bloc chiffré sur votre appareil.',
      'Votre phrase de 12 mots\u00a0: elle ne lui est jamais transmise.',
    ],
    stolen: 'Une copie volée de la base ne suffit pas à lire vos adresses, et les données d’un compte ne s’ouvrent pas avec la clé d’un autre.',
    limit: 'Limite assumée\u00a0: pour relayer vos e-mails, le serveur en fonctionnement doit pouvoir déchiffrer votre adresse. C’est un chiffrement au repos, pas un service «\u00a0zéro connaissance\u00a0».',
  },
  en: {
    caption: 'How your data is encrypted at rest',
    layers: [
      { icon: Vault, title: 'Master key', text: 'Kept outside the database.' },
      { icon: KeyRound, title: 'Your account key', text: 'AES-256-GCM, unique to your account, stored encrypted by the master key.' },
      { icon: LockKeyhole, title: 'Your data', chips: ['Destination addresses', 'Contact address', 'Blocked senders', 'Correspondents'] },
    ],
    link: 'encrypts',
    sideTitle: 'What the server cannot open',
    side: [
      'Your access key: it only keeps a SHA-256 fingerprint.',
      'Your passkey or file: an encrypted blob on your device.',
      'Your 12-word phrase: it is never sent to it.',
    ],
    stolen: 'A stolen copy of the database is not enough to read your addresses, and one account’s data cannot be opened with another account’s key.',
    limit: 'An honest limit: to relay your emails, the running server must be able to decrypt your address. This is encryption at rest, not a “zero-knowledge” service.',
  },
} as const

export function KeyChain({ lang }: { lang: 'fr' | 'en' }) {
  const x = COPY[lang]
  return (
    <figure className="sec-keys">
      <figcaption className="sr-only">{x.caption}</figcaption>
      <div className="sec-keys__grid">
        <ol className="sec-keys__chain">
          {x.layers.map((layer, i) => {
            const Icon = layer.icon
            return (
              <li key={layer.title} className="sec-keys__layer" data-depth={i}>
                {i > 0 && <span className="sec-keys__link">{x.link}</span>}
                <div className="sec-keys__card">
                  <span className="sec-keys__icon" aria-hidden><Icon /></span>
                  <div>
                    <span className="sec-keys__title">{layer.title}</span>
                    {'chips' in layer
                      ? <ul className="sec-keys__chips">{layer.chips.map(c => <li key={c}>{c}</li>)}</ul>
                      : <span className="sec-keys__text">{layer.text}</span>}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
        <div className="sec-keys__side">
          <p className="sec-keys__side-title"><Fingerprint aria-hidden />{x.sideTitle}</p>
          <ul>{x.side.map(item => <li key={item}>{item}</li>)}</ul>
        </div>
      </div>
      <div className="sec-flow__notes">
        <p className="sec-flow__note" data-tone="ok">{x.stolen}</p>
        <p className="sec-flow__note">{x.limit}</p>
      </div>
    </figure>
  )
}
