'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, GitBranch, Star } from 'lucide-react'
import type { HomeText } from '@/lib/translations-home'
import { T } from '@/lib/translations'
import { STATUS_PAGE_URL, STATUS_TEXT } from '@/lib/status'
import { useServiceStatus } from '@/hooks/useServiceStatus'
import { Container } from '@/components/ui'

const REPO_URL = 'https://github.com/VeilixHQ/Veilix'

export function Proofs({ text, lang }: { text: HomeText['proofs']; lang: 'fr' | 'en' }) {
  const rootRef = useRef<HTMLElement>(null)
  const [near, setNear] = useState(false)
  const [stars, setStars] = useState<number | null>(null)
  const { status, settled } = useServiceStatus(near)
  const newTab = T[lang].footerNewTab
  const statusText = STATUS_TEXT[lang]

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setNear(true)
        observer.disconnect()
      }
    }, { rootMargin: '400px 0px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!near) return
    let alive = true
    fetch('/api/github-stars')
      .then(res => (res.ok ? res.json() : null))
      .then((data: { stars?: unknown } | null) => {
        if (alive && typeof data?.stars === 'number' && Number.isFinite(data.stars)) setStars(data.stars)
      })
      .catch(() => undefined)
    return () => { alive = false }
  }, [near])

  return (
    <section ref={rootRef} className="home-section proofs" aria-labelledby="home-proofs">
      <Container>
        <div className="home-head">
          <h2 id="home-proofs" className="ui-h1">{text.title}</h2>
          <p>{text.sub}</p>
        </div>
        <div className="proofs__grid">
          <div className="proofs__claims">
            <h3 className="proofs__label">{text.claimsLabel}</h3>
            <ul>
              {text.items.map(item => (
                <li key={item.text}>
                  <Link href={item.href} className="proofs__claim">
                    <span>{item.text}</span>
                    <ArrowRight aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
            <div className="proofs__commitments">
              <h3 className="proofs__label">{text.commitments.label}</h3>
              <ul>
                {text.commitments.items.map(item => (
                  <li key={item.text}>
                    <Link href={item.href} className="proofs__commitment">
                      <span>{item.text}</span>
                      <ArrowRight aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="proofs__blocks">
            <article className="proofs__block">
              <h3>{text.code.title}</h3>
              <p>{text.code.text}</p>
              <div className="proofs__foot">
                <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="ui-link proofs__repo">
                  <GitBranch aria-hidden />
                  {text.code.repo}
                  <span className="sr-only"> ({newTab})</span>
                </a>
                {stars !== null && (
                  <span className="proofs__meta"><Star aria-hidden />{text.code.stars(stars)}</span>
                )}
              </div>
            </article>
            <article className="proofs__block">
              <h3>{text.live.title}</h3>
              <p>{text.live.text}</p>
              <div className="proofs__foot">
                {settled && status && (
                  <span className="status-link proofs__state" data-state={status.state}>
                    <span className="status-link__dot" aria-hidden />
                    {statusText[status.state]}
                  </span>
                )}
                <a href={STATUS_PAGE_URL} target="_blank" rel="noopener noreferrer" className="ui-link">
                  {settled && status ? text.live.open : text.live.fallback}
                  <span className="sr-only"> ({newTab})</span>
                </a>
              </div>
            </article>
          </div>
        </div>
      </Container>
    </section>
  )
}
