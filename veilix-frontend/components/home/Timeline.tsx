'use client'
import { useEffect, useRef } from 'react'
import { ArrowDown, ArrowRight, Ban, Code, FileKey, Globe, Inbox, Lock, Paperclip, Reply, ShieldAlert, Sparkles } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { Container, LogoMark } from '@/components/ui'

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
    case 'compare':
      return (
        <div className="tl-art">
          <div className="tl-art__kv"><span>{art.seen}</span><strong className="mono">{alias}</strong></div>
          <div className="tl-art__kv tl-art__kv--veiled"><span>{art.personal}</span><strong className="mono">camille@exemple.fr</strong><em><Lock aria-hidden /></em></div>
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
    case 'stats':
      return (
        <div className="tl-art">
          <div className="tl-art__bar"><span style={{ width: '78%' }} /><em>128 {art.relayed}</em></div>
          <div className="tl-art__bar tl-art__bar--soft"><span style={{ width: '34%' }} /><em>42 {art.blockedCount}</em></div>
          <p className="tl-art__caption">{art.sample}</p>
        </div>
      )
    case 'alert':
      return (
        <div className="tl-art">
          <div className="tl-art__toast"><ShieldAlert aria-hidden /><div><strong>{art.alertTitle}</strong><span>{art.alertText}</span></div></div>
          <div className="tl-art__toast tl-art__toast--ghost" aria-hidden><ShieldAlert /><div><strong>{art.alertTitle}</strong><span>{art.alertText}</span></div></div>
        </div>
      )
    case 'pgp':
      return (
        <div className="tl-art">
          <div className="tl-art__code mono"><span>-----BEGIN PGP MESSAGE-----</span><span>hQIMA8f2…kL9xQ0Bn</span><span>-----END PGP MESSAGE-----</span></div>
          <div className="tl-art__file"><FileKey aria-hidden />{art.encrypted}</div>
        </div>
      )
    default:
      return (
        <div className="tl-art">
          <div className="tl-art__code mono"><span><b>POST</b> /alias</span><span>Authorization: vlx_••••••••</span><span>{'{ "label": "boutique" }'}</span></div>
          <div className="tl-art__file"><Code aria-hidden />API</div>
        </div>
      )
  }
}

export function Timeline({ text }: { text: HomeText['features'] }) {
  const rootRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const items = Array.from(root.querySelectorAll<HTMLElement>('.tl-item'))
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce || !('IntersectionObserver' in window)) {
      root.style.setProperty('--tl-p', '1')
      items.forEach(item => { item.dataset.visible = 'true' })
      return
    }
    items.forEach(item => { item.dataset.visible = 'false' })
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          (entry.target as HTMLElement).dataset.visible = 'true'
          observer.unobserve(entry.target)
        }
      })
    }, { rootMargin: '0px 0px -18% 0px', threshold: 0.15 })
    items.forEach(item => observer.observe(item))

    const track = root.querySelector<HTMLElement>('.tl-list')
    let frame = 0
    const update = () => {
      frame = 0
      if (!track) return
      const rect = track.getBoundingClientRect()
      const anchor = window.innerHeight * 0.62
      const p = Math.min(Math.max((anchor - rect.top) / rect.height, 0), 1)
      root.style.setProperty('--tl-p', p.toFixed(4))
    }
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <section ref={rootRef} className="home-section tl" aria-labelledby="home-features">
      <Container>
        <header className="tl-head">
          <h2 id="home-features" className="ui-h1">{text.title}</h2>
          <p>{text.sub}</p>
        </header>
        <div className="tl-list">
          <div className="tl-line" aria-hidden>
            <span className="tl-line__fill" />
            <span className="tl-line__head"><ArrowDown /></span>
          </div>
          <ol>
            {text.items.map((item, i) => (
              <li key={item.title} className="tl-item" data-side={i % 2 === 0 ? 'left' : 'right'}>
                <span className="tl-item__num" aria-hidden>{String(i + 1).padStart(2, '0')}</span>
                <div className="tl-item__body">
                  <span className="tl-item__index" aria-hidden>{String(i + 1).padStart(2, '0')}</span>
                  <h3 className="ui-h3">
                    {item.title}
                    {'pack' in item && item.pack && <span className="ui-tag ui-tag--outline tl-item__pack">{text.pack}</span>}
                  </h3>
                  <p>{item.text}</p>
                </div>
                <div className="tl-item__art" aria-hidden>
                  <Illustration kind={item.art} art={text.art} />
                </div>
              </li>
            ))}
          </ol>
        </div>
      </Container>
    </section>
  )
}
