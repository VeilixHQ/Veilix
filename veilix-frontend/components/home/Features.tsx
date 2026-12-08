import { ArrowRight, Ban, FileKey, Globe, Inbox, Paperclip, Reply, ShieldAlert, Sparkles } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { ButtonLink, Container, LogoMark } from '@/components/ui'

type Art = HomeText['features']['art']

function Illustration({ kind, art }: { kind: string; art: Art }) {
  const alias = 'x7k2m9pl4q@alias.veilix.fr'
  switch (kind) {
    case 'generate':
      return (
        <div className="tl-art">
          <div className="tl-art__row"><span className="ui-tag">{art.aliasLabel}</span><span className="tl-art__chip tl-art__chip--ink"><Sparkles aria-hidden /></span></div>
          <div className="tl-art__alias mono">{alias}</div>
          <div className="tl-art__alias tl-art__alias--ghost mono">r3n8w5jt2a@alias.veilix.fr</div>
        </div>
      )
    case 'relay':
      return (
        <div className="tl-art">
          <div className="tl-art__flow">
            <span className="tl-art__node"><Globe aria-hidden /><small>{art.sender}</small></span>
            <ArrowRight aria-hidden className="tl-art__arrow" />
            <span className="tl-art__node tl-art__node--ink"><LogoMark size={16} /><small>{art.alias}</small></span>
            <ArrowRight aria-hidden className="tl-art__arrow" />
            <span className="tl-art__node"><Inbox aria-hidden /><small>{art.inbox}</small></span>
          </div>
          <div className="tl-art__file"><Paperclip aria-hidden />{art.attachment}</div>
        </div>
      )
    case 'reply':
      return (
        <div className="tl-art">
          <div className="tl-art__kv"><span>{art.replyFrom}</span><strong className="mono">{alias}</strong></div>
          <div className="tl-art__kv"><span>{art.replyTo}</span><strong>support@boutique.example</strong></div>
          <div className="tl-art__subject"><Reply aria-hidden />{art.replySubject}</div>
        </div>
      )
    case 'control':
      return (
        <div className="tl-art">
          <div className="tl-art__row"><span className="mono tl-art__small tl-art__addr">x7k2m9pl4q<wbr />@alias.veilix.fr</span><span className="tl-art__switch" aria-hidden /></div>
          <div className="tl-art__row tl-art__rule">
            <Ban aria-hidden className="tl-art__rule-icon" />
            <span className="tl-art__rule-text"><span>{art.domain}</span><span className="mono">*.promo.example</span></span>
            <span className="tl-art__badge tl-art__badge--err">{art.blocked}</span>
          </div>
        </div>
      )
    case 'alert':
      return (
        <div className="tl-art">
          <div className="tl-art__toast"><ShieldAlert aria-hidden /><div><strong>{art.alertTitle}</strong><span>{art.alertText}</span></div></div>
          <div className="tl-art__toast tl-art__toast--ghost" aria-hidden><ShieldAlert /><div><strong>{art.alertTitle}</strong><span>{art.alertText}</span></div></div>
        </div>
      )
    default:
      return (
        <div className="tl-art">
          <div className="tl-art__code mono"><span>-----BEGIN PGP MESSAGE-----</span><span>hQIMA8f2…kL9xQ0Bn</span><span>-----END PGP MESSAGE-----</span></div>
          <div className="tl-art__file"><FileKey aria-hidden />{art.encrypted}</div>
        </div>
      )
  }
}

export function Features({ text }: { text: HomeText['features'] }) {
  return (
    <section className="home-section features" aria-labelledby="home-features">
      <Container>
        <div className="home-head">
          <h2 id="home-features" className="ui-h1">{text.title}</h2>
          <p>{text.sub}</p>
        </div>
        <div className="features__groups">
          {text.groups.map(group => (
            <section key={group.title} className="features__group" aria-labelledby={`features-${group.arts[0]}`}>
              <h3 id={`features-${group.arts[0]}`} className="features__group-title">{group.title}</h3>
              <ul className="features__list">
                {group.arts.map(kind => {
                  const item = text.items.find(entry => entry.art === kind)
                  if (!item) return null
                  return (
                    <li key={item.title} className="features__item">
                      <div className="features__art" aria-hidden>
                        <Illustration kind={item.art} art={text.art} />
                      </div>
                      <h4 className="features__title">
                        {item.title}
                        {'pack' in item && item.pack && <span className="ui-tag ui-tag--outline features__pack">{text.pack}</span>}
                      </h4>
                      <p>{item.text}</p>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
        <div className="home-cta">
          <ButtonLink href={text.cta.href} variant="secondary" action="forward">{text.cta.label}</ButtonLink>
        </div>
      </Container>
    </section>
  )
}
