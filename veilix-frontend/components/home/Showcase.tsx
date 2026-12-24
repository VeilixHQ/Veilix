'use client'
import { useMemo, useRef, useState } from 'react'
import { ArrowRight, RotateCcw, Search } from 'lucide-react'
import { ButtonLink, Container, Input, Tag } from '@/components/ui'
import { AliasRow } from '@/components/dashboard/AliasRow'
import { aliasMatches, sortAliases, type Alias } from '@/components/dashboard/types'

type Lang = 'fr' | 'en'

const TEXT = {
  fr: {
    title: 'Votre espace, tel que vous l’utiliserez.',
    sub: 'Ce sont les vrais composants du tableau de bord. Essayez-les\u00a0: tout se passe dans votre navigateur.',
    points: [
      'Retrouvez un alias par sa note, son adresse ou sa boîte de destination.',
      'Coupez un alias d’un geste, sans le supprimer, et rallumez-le quand vous voulez.',
      'Voyez pour chaque adresse ce qui a été relayé et ce qui a été bloqué.',
    ],
    disclaimer: 'Données d’exemple. Rien n’est envoyé à nos serveurs. Le signalement des expéditeurs inhabituels est réservé au Pack de lancement.',
    region: 'Exemple interactif de l’espace Veilix',
    heading: 'Mes alias',
    sample: 'Exemple',
    count: (total: number, active: number) => `${total} alias, ${active} actif${active > 1 ? 's' : ''}`,
    search: 'Rechercher un alias, une note…',
    searchLabel: 'Rechercher dans l’exemple',
    empty: 'Aucun alias de l’exemple ne correspond.',
    reset: 'Réinitialiser l’exemple',
    results: (n: number) => `${n} résultat${n > 1 ? 's' : ''}`,
    labels: ['Boutique déco', 'Banque en ligne', 'Lettre d’information', null],
  },
  en: {
    title: 'Your space, exactly as you will use it.',
    sub: 'These are the real dashboard components. Try them: everything happens in your browser.',
    points: [
      'Find an alias by its note, its address or its destination inbox.',
      'Switch an alias off in one move, without deleting it, and back on whenever you like.',
      'See, for each address, what was forwarded and what was blocked.',
    ],
    disclaimer: 'Sample data. Nothing is sent to our servers. Unusual sender flags are included in the Launch pack only.',
    region: 'Interactive example of the Veilix space',
    heading: 'My aliases',
    sample: 'Sample',
    count: (total: number, active: number) => `${total} aliases, ${active} active`,
    search: 'Search an alias, a note…',
    searchLabel: 'Search the sample',
    empty: 'No sample alias matches.',
    reset: 'Reset the sample',
    results: (n: number) => `${n} result${n > 1 ? 's' : ''}`,
    labels: ['Home decor shop', 'Online bank', 'Newsletter', null],
  },
} as const

function sample(lang: Lang): Alias[] {
  const labels = TEXT[lang].labels
  const destination = lang === 'fr' ? 'camille@exemple.fr' : 'sam@example.com'
  return [
    { id: 4, alias_email: 'k3v9q2mz7d@alias.veilix.fr', destination_email: destination, label: labels[0], status: 'active', forwarded_count: 38, blocked_count: 112, leak_detected_at: '2026-11-30T08:00:00Z' },
    { id: 3, alias_email: 'n8r2w5tx1c@alias.veilix.fr', destination_email: destination, label: labels[1], status: 'active', forwarded_count: 12, blocked_count: 0 },
    { id: 2, alias_email: 'p4j7h3sd9e@alias.veilix.fr', destination_email: destination, label: labels[2], status: 'disabled', forwarded_count: 61, blocked_count: 0 },
    { id: 1, alias_email: 'f2m6c8yb5k@alias.veilix.fr', destination_email: destination, label: labels[3], status: 'active', forwarded_count: 3, blocked_count: 0 },
  ]
}

const saveLocally = () => Promise.resolve()
const ignore = () => {}

export function Showcase({ lang, startHref, startLabel }: { lang: Lang; startHref: string; startLabel: string }) {
  const text = TEXT[lang]
  const [edited, setEdited] = useState<{ lang: Lang; list: Alias[] } | null>(null)
  const [query, setQuery] = useState('')
  const [copied, setCopied] = useState<number | null>(null)
  const timers = useRef<number[]>([])

  const aliases = edited && edited.lang === lang ? edited.list : sample(lang)
  const visible = useMemo(() => sortAliases(aliases.filter(a => aliasMatches(a, query)), 'recent'), [aliases, query])
  const active = aliases.filter(a => a.status === 'active').length
  const changed = edited !== null && edited.lang === lang

  function update(id: number, patch: Partial<Alias>) {
    setEdited({ lang, list: aliases.map(a => (a.id === id ? { ...a, ...patch } : a)) })
  }

  function later(fn: () => void, ms: number) {
    timers.current.push(window.setTimeout(fn, ms))
  }

  function toggle(alias: Alias) {
    update(alias.id, { status: alias.status === 'active' ? 'disabled' : 'active' })
  }

  function copy(alias: Alias) {
    const writing = navigator.clipboard?.writeText(alias.alias_email)
    if (!writing) return
    writing.then(() => {
      setCopied(alias.id)
      later(() => setCopied(current => (current === alias.id ? null : current)), 1600)
    }, ignore)
  }

  function reset() {
    setEdited(null)
    setQuery('')
  }

  return (
    <section id="vitrine" className="home-section showcase" aria-labelledby="showcase-title">
      <Container>
        <div className="showcase__grid">
          <div className="showcase__intro">
            <h2 id="showcase-title" className="ui-h2">{text.title}</h2>
            <p className="showcase__sub">{text.sub}</p>
            <ul className="showcase__points">
              {text.points.map(point => <li key={point}>{point}</li>)}
            </ul>
            <p className="showcase__note">{text.disclaimer}</p>
            <div className="home-cta">
              <ButtonLink href={startHref} size="lg" iconEnd={<ArrowRight />}>{startLabel}</ButtonLink>
            </div>
          </div>

          <div className="showcase__stage">
            <div className="showcase__app" role="region" aria-label={text.region}>
              <div className="showcase__head">
                <div>
                  <p className="showcase__title">{text.heading} <Tag outline>{text.sample}</Tag></p>
                  <p className="showcase__count">{text.count(aliases.length, active)}</p>
                </div>
                {changed && (
                  <button type="button" className="showcase__reset" onClick={reset}>
                    <RotateCcw aria-hidden />{text.reset}
                  </button>
                )}
              </div>
              <Input
                leading={<Search aria-hidden />}
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={text.search}
                aria-label={text.searchLabel}
                autoComplete="off"
                className="showcase__search"
              />
              <p className="sr-only" role="status">{query ? text.results(visible.length) : ''}</p>
              <div className="showcase__body">
              {visible.length > 0 ? (
                <ul className="alias-list showcase__list">
                  {visible.map(alias => (
                    <AliasRow
                      key={alias.id}
                      alias={alias}
                      lang={lang}
                      copied={copied === alias.id}
                      highlighted={false}
                      leaving={false}
                      busy={false}
                      showDestination={false}
                      showMenu={false}
                      saveNote={saveLocally}
                      onCopy={() => copy(alias)}
                      onToggle={() => toggle(alias)}
                      onResend={ignore}
                      onDismissLeak={() => update(alias.id, { leak_detected_at: null })}
                      onSenders={ignore}
                      onDelete={ignore}
                      onNoteSaved={note => update(alias.id, { label: note })}
                      onToast={ignore}
                    />
                  ))}
                </ul>
              ) : (
                <p className="showcase__empty">{text.empty}</p>
              )}
              </div>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
