import { button, h, icon } from '../lib/dom.ts'
import { TOPICS } from '../lib/types.ts'
import { helpWays, section, site } from './parts.ts'
import type { View } from './state.ts'

export const help: View = app => {
  const { t } = app
  const keys = button({ label: t.options.shortcuts, kind: 'ghost', symbol: 'next', act: () => app.go('settings', '#raccourcis') })
  return [
    section(t.help.questions, null, h('div', { class: 'questions' }, ...TOPICS.map(topic => {
      const [asked, answer] = t.help.topics[topic]
      const item: HTMLDetailsElement = h('details', { id: `aide-${topic}`, name: 'aide', open: app.topic === topic, on: { toggle: () => {
        if (item.open) app.topic = topic
        else if (app.topic === topic) app.topic = null
      } } }, h('summary', {}, h('span', { text: asked }), icon('down')), h('div', { class: 'questions__reponse' }, h('p', { class: 'texte', text: answer }), helpWays(app, topic)))
      return item
    }))),
    section(t.help.more, null, h('ul', { class: 'acces' }, h('li', {}, keys), h('li', {}, site(app, t.options.faq, t.pages.faq)), h('li', {}, site(app, t.options.contact, t.pages.contact)))),
  ]
}
