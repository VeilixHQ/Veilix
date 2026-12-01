'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowUpRight, Send, Trash2 } from 'lucide-react'
import { Button, ButtonLink, Dialog, Notice, Panel, Textarea } from '@/components/ui'
import { BetaFeedback, BetaKeyStatus, deleteMyAccount, getMyBetaStatus, sendBetaFeedback } from '@/lib/api'
import { TRUSTPILOT_REVIEW_URL, formatDate, isPast } from '@/lib/beta'
import { forgetIdentity } from '@/lib/crypto'

const FEATURES: { id: string; label: string }[] = [
  { id: 'creation', label: "Création d'alias" },
  { id: 'transfert', label: 'Réception des e-mails' },
  { id: 'reponse', label: 'Réponse depuis un alias' },
  { id: 'desactivation', label: 'Désactivation' },
  { id: 'suppression', label: 'Suppression' },
  { id: 'tags', label: 'Tags' },
  { id: 'tableau_de_bord', label: 'Tableau de bord' },
]

const EMPTY: BetaFeedback = {
  features_tried: [],
  alias_lifecycle: 'oui',
  forwarding_ok: 'oui',
  problem: '',
  unclear: '',
  recommend: 8,
  recommend_why: '',
}

function Choice({ name, legend, value, options, onChange }: { name: string; legend: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <fieldset className="choice">
      <legend className="ui-label">{legend}</legend>
      <div className="choice__options">
        {options.map(([id, label]) => (
          <label key={id} className="choice__option">
            <input type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function FeedbackForm({ status, onClose, onSent }: { status: BetaKeyStatus; onClose: () => void; onSent: (s: BetaKeyStatus) => void }) {
  const [form, setForm] = useState<BetaFeedback>(EMPTY)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  function toggleFeature(id: string) {
    setForm(f => ({ ...f, features_tried: f.features_tried.includes(id) ? f.features_tried.filter(x => x !== id) : [...f.features_tried, id] }))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    try {
      onSent(await sendBetaFeedback(form))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible')
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      wide
      title={status.final_window ? 'Mon retour final' : 'Mon retour sur la bêta'}
      description="Quelques minutes suffisent. N’indiquez aucune donnée personnelle ni contenu d’e-mail."
    >
      <form onSubmit={submit} className="form-stack">
        <fieldset className="choice">
          <legend className="ui-label">Qu’avez-vous essayé ?</legend>
          <div className="choice__options">
            {FEATURES.map(f => (
              <label key={f.id} className="choice__option">
                <input type="checkbox" checked={form.features_tried.includes(f.id)} onChange={() => toggleFeature(f.id)} />
                <span>{f.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Choice name="lifecycle" legend="Avez-vous réussi à créer, utiliser et supprimer un alias ?" value={form.alias_lifecycle} options={[['oui', 'Oui'], ['partiel', 'En partie'], ['non', 'Non']]} onChange={v => setForm(f => ({ ...f, alias_lifecycle: v as BetaFeedback['alias_lifecycle'] }))} />
        <Choice name="forwarding" legend="Les e-mails ont-ils été transférés correctement ?" value={form.forwarding_ok} options={[['oui', 'Oui'], ['partiel', 'Pas toujours'], ['non', 'Non'], ['pas_teste', 'Pas testé']]} onChange={v => setForm(f => ({ ...f, forwarding_ok: v as BetaFeedback['forwarding_ok'] }))} />
        <Textarea label="Une erreur ou une difficulté ? À quelle étape ?" maxLength={2000} value={form.problem} onChange={e => setForm(f => ({ ...f, problem: e.target.value }))} />
        <Textarea label="Qu’est-ce qui vous a paru peu clair ou à améliorer ?" maxLength={2000} value={form.unclear} onChange={e => setForm(f => ({ ...f, unclear: e.target.value }))} />
        <div className="ui-field">
          <label htmlFor="feedback-recommend" className="ui-label">Recommanderiez-vous Veilix ? <span className="ui-num" style={{ marginLeft: 'auto' }}>{form.recommend} / 10</span></label>
          <input id="feedback-recommend" type="range" min={0} max={10} value={form.recommend} onChange={e => setForm(f => ({ ...f, recommend: Number(e.target.value) }))} className="range" />
          <Textarea aria-label="Pourquoi ?" placeholder="Pourquoi ?" maxLength={1000} value={form.recommend_why} onChange={e => setForm(f => ({ ...f, recommend_why: e.target.value }))} style={{ minHeight: 80 }} />
        </div>
        {error && <Notice tone="err" role="alert">{error}</Notice>}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button type="submit" motion="send" iconEnd={<Send />} loading={sending} pendingLabel="Envoi…">Envoyer mon retour</Button>
        </div>
      </form>
    </Dialog>
  )
}

export function BetaPanel({ onFeedbackSent }: { onFeedbackSent: () => void }) {
  const [status, setStatus] = useState<BetaKeyStatus | null>(null)
  const [open, setOpen] = useState(false)
  const [thanks, setThanks] = useState(false)

  useEffect(() => {
    let alive = true
    const params = new URLSearchParams(window.location.search)
    const fromEmail = params.get('retour') === '1'
    getMyBetaStatus()
      .then(next => {
        if (!alive) return
        setStatus(next)
        if (fromEmail) {
          params.delete('retour')
          const query = params.toString()
          window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`)
          if (next.phase && !next.final_sent) setOpen(true)
        }
      })
      .catch(() => { if (alive) setStatus(null) })
    return () => { alive = false }
  }, [])

  if (!status || !status.phase) return null
  if (status.ends_at && isPast(status.ends_at) && !status.suspended_for_feedback) return null

  const phaseLabel = status.phase === 'private' ? 'Bêta privée' : 'Bêta publique'
  let tone: 'info' | 'ok' | 'warn' | 'err' = 'info'
  let message = status.feedback_due_at ? `Prochain retour attendu le ${formatDate(status.feedback_due_at)}.` : 'Merci pour vos retours.'
  if (status.final_sent) {
    tone = 'ok'
    message = 'Retour final reçu. Merci pour votre participation.'
  } else if (status.suspended_for_feedback) {
    tone = 'err'
    message = 'Accès suspendu faute de retour. Envoyez votre retour pour le réactiver immédiatement.'
  } else if (status.overdue) {
    tone = 'warn'
    message = `Retour en retard depuis le ${formatDate(status.feedback_due_at)}. ${status.reminded ? 'Sans retour 48 heures après le rappel, l’accès est suspendu.' : ''}`
  } else if (status.final_window && status.ends_at) {
    message = `Retour final attendu avant la clôture du ${formatDate(status.ends_at)}.`
  }

  return (
    <>
      <div style={{ marginBottom: 'var(--s-5)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Notice
          tone={tone}
          title={phaseLabel}
          actions={!status.final_sent ? <Button size="sm" onClick={() => setOpen(true)}>Donner mon retour</Button> : undefined}
        >
          <span role="status">{thanks ? 'Retour envoyé. Merci !' : message}</span>
        </Notice>
        {status.final_sent && (
          <Notice
            title="Envie de partager votre expérience ?"
            actions={<ButtonLink href={TRUSTPILOT_REVIEW_URL} variant="secondary" size="sm" iconEnd={<ArrowUpRight />} motion="none">Laisser un avis sur Trustpilot</ButtonLink>}
          >
            Vous pouvez laisser un avis public sur Trustpilot, positif comme négatif. C’est facultatif et sans aucune incidence sur votre accès ou votre offre.
          </Notice>
        )}
      </div>
      {open && (
        <FeedbackForm
          status={status}
          onClose={() => setOpen(false)}
          onSent={next => {
            setStatus(next)
            setOpen(false)
            setThanks(true)
            onFeedbackSent()
          }}
        />
      )}
    </>
  )
}

export function DeleteAccount() {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    setDeleting(true)
    setError('')
    try {
      await deleteMyAccount()
      await forgetIdentity()
      router.push('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible')
      setDeleting(false)
    }
  }

  return (
    <Panel
      tone="danger"
      title="Quitter Veilix"
      description="Supprime définitivement votre clé, vos alias, vos destinations et vos retours de bêta. Les e-mails envoyés à vos alias ne seront plus transférés."
    >
      {confirming ? (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 'var(--t-sm)', color: 'var(--err)', fontWeight: 600 }}>Cette action est irréversible.</span>
          <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>Annuler</Button>
          <Button variant="danger-solid" size="sm" icon={<Trash2 />} loading={deleting} pendingLabel="Suppression…" onClick={remove}>Supprimer définitivement</Button>
        </div>
      ) : (
        <Button variant="danger" size="sm" icon={<Trash2 />} onClick={() => setConfirming(true)}>Supprimer mon compte et mes données</Button>
      )}
      {error && <div style={{ marginTop: 12 }}><Notice tone="err" role="alert">{error}</Notice></div>}
    </Panel>
  )
}
