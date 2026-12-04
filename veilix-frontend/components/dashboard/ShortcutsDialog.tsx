'use client'
import { Dialog, Kbd } from '@/components/ui'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

export function ShortcutsDialog({ open, onClose, modifier, lang = 'fr' }: { open: boolean; onClose: () => void; modifier: string; lang?: Lang }) {
  const text = APP[lang].shortcuts
  const rows: { keys: string[]; label: string }[] = [
    { keys: [modifier, 'K'], label: text.find },
    { keys: ['/'], label: text.filter },
    { keys: ['N'], label: text.create },
    { keys: ['?'], label: text.help },
    { keys: [text.escape], label: text.close },
  ]
  return (
    <Dialog open={open} onClose={onClose} title={text.title} description={text.description} closeLabel={APP[lang].common.close}>
      <dl className="shortcuts">
        {rows.map(row => (
          <div key={row.label} className="shortcuts__row">
            <dt>{row.label}</dt>
            <dd>{row.keys.map(key => <Kbd key={key}>{key}</Kbd>)}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  )
}
