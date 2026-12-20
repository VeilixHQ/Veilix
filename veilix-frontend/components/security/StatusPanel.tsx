'use client'
import { ArrowUpRight } from 'lucide-react'
import { STATUS_PAGE_URL, STATUS_TEXT, type Service } from '@/lib/status'
import { useServiceStatus } from '@/hooks/useServiceStatus'
import type { PT } from '@/lib/translations-pages'
import { PAGE_FORMATS } from '@/lib/formats-pages'

type Text = (typeof PT)['fr' | 'en']['securite']['status']

const DAY_MS = 86_400_000

function dayLabel(day: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
}

function shift(day: string, days: number) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

function ServiceRow({ service, text, lang }: { service: Service; text: Text; lang: 'fr' | 'en' }) {
  const labels = STATUS_TEXT[lang].service
  const format = PAGE_FORMATS[lang].status
  const pct = new Intl.NumberFormat(text.locale, { style: 'percent', maximumFractionDigits: service.availability === 1 ? 0 : 2 }).format(service.availability)
  const first = service.days[0]
  const latest = service.days[service.days.length - 1]
  const name = format.name(service.name)
  const slots = service.days.length <= 30 ? 30 : 90
  const empty = Math.max(0, slots - service.days.length)
  const start = first ? shift(first.day, -empty) : null
  return (
    <li className="sec-status__service">
      <div className="sec-status__row">
        <span className="sec-status__name">{name}</span>
        <span className="sec-status__state" data-state={service.state}>{labels[service.state]}</span>
      </div>
      {first && latest && start && (
        <>
          <div className="sec-status__bars" role="img" aria-label={format.bars(name, service.days.length)} style={{ '--slots': slots } as React.CSSProperties}>
            {Array.from({ length: empty }, (_, i) => <span key={`none-${i}`} data-state="none" title={`${dayLabel(shift(start, i), text.locale)}, ${text.none}`} />)}
            {service.days.map(d => <span key={d.day} data-state={d.state} title={`${dayLabel(d.day, text.locale)}, ${labels[d.state]}`} />)}
          </div>
          <div className="sec-status__axis" aria-hidden>
            <span>{dayLabel(start, text.locale)}</span>
            <span>{dayLabel(latest.day, text.locale)}</span>
          </div>
          <p className="sec-status__meta">{format.since(pct, dayLabel(first.day, text.locale), service.days.length)}</p>
        </>
      )}
    </li>
  )
}

export function StatusPanel({ text, newTab, lang }: { text: Text; newTab: string; lang: 'fr' | 'en' }) {
  const { status, settled } = useServiceStatus()
  const x = text
  const format = PAGE_FORMATS[lang].status
  const state = status?.state ?? (settled ? 'unknown' : 'loading')
  const title = !settled ? x.loading : status ? STATUS_TEXT[lang][status.state] : x.unavailable
  const time = status ? new Intl.DateTimeFormat(x.locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(status.checkedAt)) : null

  return (
    <div className="sec-status" data-state={state} aria-busy={!settled}>
      <div className="sec-status__head">
        <span className="sec-status__dot" aria-hidden />
        <p className="sec-status__title" role="status">{title}</p>
      </div>
      {!settled && (
        <ul className="sec-status__services" aria-hidden>
          {[0, 1].map(index => (
            <li key={index} className="sec-status__service">
              <div className="sec-status__row"><span className="ui-skeleton sec-status__skeleton-name" /></div>
              <span className="ui-skeleton sec-status__skeleton-bars" />
              <span className="ui-skeleton sec-status__skeleton-meta" />
              <span className="ui-skeleton sec-status__skeleton-meta sec-status__skeleton-meta--more" />
            </li>
          ))}
        </ul>
      )}
      {status && status.services.length > 0 && (
        <ul className="sec-status__services">
          {status.services.map(service => <ServiceRow key={service.name} service={service} text={text} lang={lang} />)}
        </ul>
      )}
      {settled && !status && <p className="sec-status__meta">{x.unavailableHint}</p>}
      <div className="sec-status__foot">
        <p className="sec-status__meta">{x.source}{time ? ` ${format.checked(time)}` : ''}</p>
        <a href={STATUS_PAGE_URL} target="_blank" rel="noopener noreferrer" className="ui-link sec-link">
          {x.open}<ArrowUpRight aria-hidden />
          <span className="sr-only"> ({newTab})</span>
        </a>
      </div>
    </div>
  )
}
