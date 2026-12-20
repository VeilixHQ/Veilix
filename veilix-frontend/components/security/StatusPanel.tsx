'use client'
import { ArrowUpRight } from 'lucide-react'
import { STATUS_PAGE_URL, STATUS_TEXT, type Service } from '@/lib/status'
import { useServiceStatus } from '@/hooks/useServiceStatus'

const COPY = {
  fr: {
    loading: 'Lecture de l’état en direct…',
    unavailable: 'L’état en direct n’a pas pu être chargé',
    unavailableHint: 'La page d’état reste consultable directement.',
    open: 'Ouvrir la page d’état',
    newTab: 'nouvel onglet',
    source: 'Sondes externes Better Stack, indépendantes de nos serveurs.',
    checked: (time: string) => `Relevé à ${time}.`,
    since: (pct: string, date: string, days: number) => `${pct} de disponibilité depuis le début de la surveillance, le ${date} (${days} jour${days > 1 ? 's' : ''}).`,
    bars: (name: string, days: number) => `${name}\u00a0: historique des ${days} derniers jours surveillés`,
    locale: 'fr-FR',
  },
  en: {
    loading: 'Reading live status…',
    unavailable: 'Live status could not be loaded',
    unavailableHint: 'The status page remains available directly.',
    open: 'Open the status page',
    newTab: 'new tab',
    source: 'External Better Stack probes, independent from our servers.',
    checked: (time: string) => `Checked at ${time}.`,
    since: (pct: string, date: string, days: number) => `${pct} availability since monitoring began on ${date} (${days} day${days > 1 ? 's' : ''}).`,
    bars: (name: string, days: number) => `${name}: history of the last ${days} monitored days`,
    locale: 'en-GB',
  },
} as const

function dayLabel(day: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
}

function ServiceRow({ service, lang }: { service: Service; lang: 'fr' | 'en' }) {
  const x = COPY[lang]
  const labels = STATUS_TEXT[lang].service
  const pct = new Intl.NumberFormat(x.locale, { style: 'percent', maximumFractionDigits: service.availability === 1 ? 0 : 2 }).format(service.availability)
  const first = service.days[0]
  return (
    <li className="sec-status__service">
      <div className="sec-status__row">
        <span className="sec-status__name">{service.name}</span>
        <span className="sec-status__state" data-state={service.state}>{labels[service.state]}</span>
      </div>
      {service.days.length > 0 && (
        <>
          <div className="sec-status__bars" role="img" aria-label={x.bars(service.name, service.days.length)}>
            {service.days.map(d => <span key={d.day} data-state={d.state} title={`${dayLabel(d.day, x.locale)} : ${labels[d.state]}`} />)}
          </div>
          <p className="sec-status__meta">{x.since(pct, dayLabel(first.day, x.locale), service.days.length)}</p>
        </>
      )}
    </li>
  )
}

export function StatusPanel({ lang }: { lang: 'fr' | 'en' }) {
  const { status, settled } = useServiceStatus()
  const x = COPY[lang]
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
          {status.services.map(service => <ServiceRow key={service.name} service={service} lang={lang} />)}
        </ul>
      )}
      {settled && !status && <p className="sec-status__meta">{x.unavailableHint}</p>}
      <div className="sec-status__foot">
        <p className="sec-status__meta">{x.source}{time ? ` ${x.checked(time)}` : ''}</p>
        <a href={STATUS_PAGE_URL} target="_blank" rel="noopener noreferrer" className="sec-link">
          {x.open}<ArrowUpRight aria-hidden />
          <span className="sr-only"> ({x.newTab})</span>
        </a>
      </div>
    </div>
  )
}
