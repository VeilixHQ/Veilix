import { Key, KeyRound, LockKeyhole } from 'lucide-react'
import type { PT } from '@/lib/translations-pages'

type Text = (typeof PT)['fr' | 'en']['securite']['rest']

const ICONS = [<Key key="master" />, <KeyRound key="account" />, <LockKeyhole key="data" />]

export function KeyChain({ text }: { text: Text }) {
  return (
    <figure className="sec-keys">
      <figcaption className="sr-only">{text.caption}</figcaption>
      <div className="sec-keys__grid">
        <ol className="sec-keys__chain">
          {text.layers.map((layer, i) => (
            <li key={layer.title} className="sec-keys__layer" data-depth={i}>
              {i > 0 && (
                <span className="sec-keys__link">
                  <span className="sec-keys__arrow" aria-hidden>
                    <svg viewBox="0 0 12 12" focusable="false"><path d="M4 1.5 8.5 6 4 10.5" /></svg>
                  </span>
                  {text.link}
                </span>
              )}
              <div className="sec-keys__card">
                <span className="sec-keys__icon" aria-hidden>{ICONS[i]}</span>
                <div className="sec-keys__body">
                  <span className="sec-keys__title">{layer.title}</span>
                  {layer.text && <span className="sec-keys__text">{layer.text}</span>}
                  {layer.chips.length > 0 && <ul className="sec-keys__chips">{layer.chips.map(chip => <li key={chip}>{chip}</li>)}</ul>}
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div className="sec-keys__side">
          <p className="sec-keys__side-title">{text.sideTitle}</p>
          <ul>{text.side.map(item => <li key={item}>{item}</li>)}</ul>
        </div>
      </div>
      <div className="sec-notes">
        <p className="sec-notes__key">{text.stolen}</p>
        <p>{text.limit}</p>
      </div>
    </figure>
  )
}
