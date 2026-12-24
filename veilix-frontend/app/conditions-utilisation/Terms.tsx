'use client'
import { useState, useSyncExternalStore } from 'react'
import { ConsumerMediator } from '@/components/content/ConsumerMediator'
import { ContentShell } from '@/components/content/ContentShell'
import type { Editor } from '@/lib/editor'
import type { Lang } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'
import { Notice, Tabs } from '@/components/ui'
import conditions from './conditions.json'

type Tab = 'cgu' | 'cgv' | 'beta' | 'abus'
type Section = { title: string; content?: string; box?: string[]; boxLang?: string; mediator?: boolean }
type Content = {
  kicker: string
  title: string
  updated: string
  tabs: Record<Tab, string>
  titles: Record<Tab, string>
  intro: Partial<Record<Tab, string>>
  sections: Record<Tab, Section[]>
  seller: string
  recipient: string
}

const BOX_LEAD = /^(Article L\.\s[\d-]+|Formulaire de rétractation|Withdrawal form)/
const TAB_IDS: Tab[] = ['cgu', 'cgv', 'beta', 'abus']
const CONTENT: Record<Lang, Content> = conditions

function BoxParagraph({ text }: { text: string }) {
  const lead = BOX_LEAD.exec(text)?.[0]
  return <p>{lead && <strong>{lead}</strong>}{text.slice(lead?.length ?? 0)}</p>
}

function subscribeToHash(callback: () => void) {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

function readHash() {
  return window.location.hash.slice(1)
}

function noHashOnServer() {
  return ''
}

export function Terms({ editor }: { editor: Editor | null }) {
  const [lang, setLang] = useLang()
  const c = CONTENT[lang]
  const hash = useSyncExternalStore(subscribeToHash, readHash, noHashOnServer)
  const [chosen, setChosen] = useState<Tab | null>(null)
  const active: Tab = chosen ?? (TAB_IDS.includes(hash as Tab) ? (hash as Tab) : 'cgu')

  const seller = editor ? `${editor.name} EI, ${editor.address}, ${editor.phone},` : c.seller
  const recipient = editor ? `${editor.name} EI, ${editor.address}` : c.recipient

  function choose(tab: Tab) {
    setChosen(tab)
    window.history.replaceState(null, '', `#${tab}`)
  }

  return (
    <ContentShell breadcrumb={c.title} lang={lang} setLang={setLang} article={false}>
        <div className="doc-head doc-head--tight">
          <h1 className="ui-h1">{c.title}</h1>
          <p className="doc-meta">{c.updated}</p>
        </div>

        <Tabs
          id="cgu-tabs"
          controls="cgu-panel"
          label={c.kicker}
          value={active}
          onChange={choose}
          tabs={TAB_IDS.map(id => ({ value: id, label: c.tabs[id] }))}
        />

        <div id="cgu-panel" role="tabpanel" aria-labelledby={`cgu-tabs-${active}`} tabIndex={0} className="doc-panel">
          <h2 className="doc-panel__title">{c.titles[active]}</h2>

          {c.intro[active] && <Notice>{c.intro[active]}</Notice>}

          <div className="doc-sections doc-sections--tight">
            {c.sections[active].map(section => (
              <section key={section.title}>
                <h3 className="doc-h3">{section.title}</h3>
                {section.mediator && <ConsumerMediator lang={lang} />}
                {section.content && <div className="doc-body">{section.content.replace('{editor}', seller).split('\n').map(paragraph => <p key={paragraph}>{paragraph}</p>)}</div>}
                {section.box && (
                  <div className="doc-legal-box" lang={section.boxLang}>
                    {section.box.map(paragraph => <BoxParagraph key={paragraph} text={paragraph.replace('{recipient}', recipient)} />)}
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      </ContentShell>
  )
}
