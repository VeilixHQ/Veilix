'use client'
import { Dialog, Kbd } from '@/components/ui'

export function ShortcutsDialog({ open, onClose, modifier }: { open: boolean; onClose: () => void; modifier: string }) {
  const rows: { keys: string[]; label: string }[] = [
    { keys: [modifier, 'K'], label: 'Rechercher un alias ou une action' },
    { keys: ['/'], label: 'Filtrer la liste des alias' },
    { keys: ['N'], label: 'Nouvel alias avec options' },
    { keys: ['?'], label: 'Afficher cette aide' },
    { keys: ['Échap'], label: 'Fermer une fenêtre' },
  ]
  return (
    <Dialog open={open} onClose={onClose} title="Raccourcis clavier" description="Disponibles sur la page de vos alias, hors champ de saisie.">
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
