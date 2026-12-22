'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import './section-nav.css'

export type SectionNavItem = { id: string; label: string }

const SETTLE_MS = 1500

function px(value: string) {
  const n = parseFloat(value)
  return Number.isFinite(n) ? n : 0
}

function readingLine(section?: Element | null) {
  const padding = px(getComputedStyle(document.documentElement).scrollPaddingTop)
  return padding + (section ? px(getComputedStyle(section).scrollMarginTop) : 0)
}

function atBottom() {
  return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
}

function inView(id: string) {
  const section = document.getElementById(id)
  const rect = section?.getBoundingClientRect()
  return Boolean(rect && rect.top < window.innerHeight && rect.bottom > readingLine(section))
}

export function SectionNav({ items, label, title }: { items: readonly SectionNavItem[]; label: string; title?: string }) {
  const [active, setActive] = useState(items[0]?.id ?? '')
  const listRef = useRef<HTMLUListElement>(null)
  const lock = useRef<string | null>(null)
  const timer = useRef(0)
  const end = useRef(Infinity)
  const ids = items.map(item => item.id).join(' ')

  const pick = useCallback(() => {
    if (lock.current) return
    const order = ids.split(' ')
    if (atBottom()) end.current = Math.min(end.current, window.scrollY)
    if (window.scrollY >= end.current) {
      setActive(order[order.length - 1])
      return
    }
    end.current = Infinity
    let current = order[0]
    for (const id of order) {
      const section = document.getElementById(id)
      if (section && section.getBoundingClientRect().top <= readingLine(section) + 1) current = id
    }
    setActive(current)
  }, [ids])

  const release = useCallback(() => {
    const id = lock.current
    if (!id) return
    lock.current = null
    window.clearTimeout(timer.current)
    if (!inView(id)) pick()
  }, [pick])

  useEffect(() => {
    const sections = ids.split(' ').map(id => document.getElementById(id)).filter((el): el is HTMLElement => el !== null)
    if (sections.length === 0) return
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(pick)
    }
    const thresholds = Array.from({ length: 11 }, (_, i) => i / 10)
    let observer: IntersectionObserver | null = null
    const observe = () => {
      end.current = Infinity
      observer?.disconnect()
      observer = new IntersectionObserver(schedule, { rootMargin: `-${Math.round(readingLine(sections[0]))}px 0px 0px 0px`, threshold: thresholds })
      sections.forEach(section => observer?.observe(section))
    }
    const onScroll = () => {
      if (atBottom()) schedule()
    }
    observe()
    schedule()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('scrollend', release)
    window.addEventListener('resize', observe)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer.current)
      observer?.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('scrollend', release)
      window.removeEventListener('resize', observe)
    }
  }, [ids, pick, release])

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const place = (scroll: boolean) => {
      const link = list.querySelector<HTMLAnchorElement>('a[aria-current]')
      if (!link) return
      list.style.setProperty('--marker-y', `${link.offsetTop}px`)
      list.style.setProperty('--marker-h', `${link.offsetHeight}px`)
      list.dataset.ready = 'true'
      if (scroll && list.scrollWidth > list.clientWidth) {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        list.scrollTo({ left: link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' })
      }
    }
    place(true)
    const resize = new ResizeObserver(() => place(false))
    resize.observe(list)
    return () => resize.disconnect()
  }, [active])

  const choose = (id: string) => {
    lock.current = id
    setActive(id)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(release, SETTLE_MS)
  }

  return (
    <nav aria-label={label} className="section-nav">
      {title && <p className="section-nav__title" aria-hidden>{title}</p>}
      <ul ref={listRef} className="section-nav__list">
        {items.map(item => (
          <li key={item.id}>
            <a href={`#${item.id}`} aria-current={active === item.id ? 'location' : undefined} onClick={() => choose(item.id)}>{item.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
