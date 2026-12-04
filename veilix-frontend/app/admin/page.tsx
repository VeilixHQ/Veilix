'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/Button'
import { adminBeta } from '@/lib/api'
import { formatDate, isPast } from '@/lib/beta'

type Phase = { open: boolean; capacity: number | null; seats_taken: number; waiting: number; invited: number; registered: number; ends_at: string | null; opens_at: string | null; invite_url: string | null }
type Launch = { at: string | null; opens_at: string | null; stage: 'closed' | 'public_beta' | 'launched'; waitlist: number; notify_enabled: boolean; billing_ready: boolean; signup_open: boolean }
type PublicBeta = { at: string | null; ends_at: string | null; open: boolean; signups: number; awaiting_card: number; trialing: number; paying: number; ended: number; with_alias: number; aliases: number }
type Tester = { code_id: number; phase: string; code_status: string; created_at: string; expires_at: string; used_at: string | null; contact: string | null; key_id: number | null; key_status: string | null; suspension_reason: string | null; feedback_due_at: string | null; reminded_at: string | null; feedback_count: number; aliases: number }
type Overview = { phases: { private: Phase }; public_beta: PublicBeta; launch: Launch; metrics: Record<string, number>; testers: Tester[] }
type Feedback = { id: number; key_id: number; submitted_at: string; is_final: boolean; answers: Record<string, unknown> }

const CARD: React.CSSProperties = { background: 'var(--c-0d0d10)', border: '1px solid rgba(var(--ink-rgb),0.06)', borderRadius: 12, padding: '16px 18px', minWidth: 0 }
const CELL: React.CSSProperties = { padding: '9px 10px', borderBottom: '1px solid rgba(var(--ink-rgb),0.05)', textAlign: 'left', whiteSpace: 'nowrap', fontSize: 12.5 }
const METRIC_LABELS: Record<string, string> = { testers: 'Testeurs inscrits', with_alias: 'Ont créé un alias', aliases: 'Alias créés', feedback: 'Retours reçus', suspended: 'Suspendus' }

function stateOf(t: Tester) {
  if (t.key_status === 'suspended') return t.suspension_reason === 'fraud' ? 'Révoqué' : 'Suspendu (retour)'
  if (t.key_status === 'pending_payment') return 'Attente paiement'
  if (t.key_status === 'active') return t.reminded_at ? 'Rappel envoyé' : 'Actif'
  if (t.code_status === 'unused') return 'Invité'
  if (t.code_status === 'released') return 'Libéré'
  return t.code_status
}

export default function AdminPage() {
  const [data, setData] = useState<Overview | null>(null)
  const [feedback, setFeedback] = useState<Feedback[]>([])
  const [denied, setDenied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)

  async function copyInvite(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setNotice('Copie impossible, sélectionnez le lien à la main')
    }
  }

  const load = useCallback(() => {
    return Promise.all([adminBeta.overview(), adminBeta.feedback()])
      .then(([overview, list]) => {
        setData(overview)
        setFeedback(list)
      })
      .catch(() => setDenied(true))
  }, [])

  useEffect(() => {
    let alive = true
    Promise.all([adminBeta.overview(), adminBeta.feedback()])
      .then(([overview, list]) => {
        if (!alive) return
        setData(overview)
        setFeedback(list)
      })
      .catch(() => { if (alive) setDenied(true) })
    return () => { alive = false }
  }, [])

  async function act(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try {
      await action()
      setNotice(done)
      await load()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Action refusée')
    } finally {
      setBusy(false)
    }
  }

  const privateBeta = data?.phases.private
  const launched = data?.launch.stage === 'launched'
  const publicBeta = data?.public_beta
  const conversion = publicBeta && publicBeta.signups > 0 ? Math.round((publicBeta.paying / publicBeta.signups) * 100) : null

  if (denied) {
    return (
      <main style={{ minHeight: '100vh', background: 'var(--c-060608)', color: 'var(--c-f1f5f9)', fontFamily: 'inherit', display: 'grid', placeItems: 'center', padding: 24 }}>
        <div style={{ textAlign: 'center' }}>
          <p style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Page introuvable</p>
          <Link href="/" style={{ color: 'var(--c-a78bfa)', fontSize: 13 }}>Retour à l&apos;accueil</Link>
        </div>
      </main>
    )
  }

  return (
    <main style={{ minHeight: '100vh', background: 'var(--c-060608)', color: 'var(--c-f1f5f9)', fontFamily: 'inherit', padding: '40px max(16px, 3vw) 64px' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 28 }}>
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-0.6px' }}>Suivi des bêtas et du lancement</h1>
            <p style={{ fontSize: 13, color: 'var(--c-64748b)' }}>Les invitations, rappels et suspensions partent automatiquement toutes les 10 minutes.</p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            {notice && <span role="status" style={{ fontSize: 12.5, color: 'var(--c-a78bfa)' }}>{notice}</span>}
            <Button variant="secondary" size="sm" action="refresh" loading={busy} onClick={() => act(adminBeta.tick, 'Tâches exécutées')}>Lancer les tâches maintenant</Button>
          </div>
        </header>

        {!data || !privateBeta ? (
          <p style={{ color: 'var(--c-64748b)', fontSize: 13 }}>Chargement...</p>
        ) : (
          <>
            <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
              <div style={CARD}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                  <strong style={{ fontSize: 14 }}>Bêta privée</strong>
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: privateBeta.open ? 'var(--c-4ade80)' : 'var(--c-64748b)' }}>{privateBeta.open ? 'Ouverte' : 'Fermée'}</span>
                </div>
                <div style={{ fontSize: 26, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                  {privateBeta.seats_taken}<span style={{ fontSize: 14, color: 'var(--c-475569)' }}> / {privateBeta.capacity ?? '-'} places</span>
                </div>
                <p style={{ fontSize: 12, color: 'var(--c-64748b)', marginTop: 6, lineHeight: 1.6 }}>
                  {privateBeta.waiting} en attente · {privateBeta.invited} invités · {privateBeta.registered} inscrits
                  {privateBeta.ends_at && <><br />Clôture le {formatDate(privateBeta.ends_at)}</>}
                </p>
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid rgba(var(--ink-rgb),0.06)' }}>
                  <p style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--c-94a3b8)', marginBottom: 6 }}>Lien d&apos;invitation à envoyer aux testeurs</p>
                  {privateBeta.invite_url ? (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <code style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11.5, padding: '6px 8px', borderRadius: 6, background: 'rgba(var(--ink-rgb),0.04)', color: 'var(--c-cbd5e1)', userSelect: 'all' }}>{privateBeta.invite_url}</code>
                      <Button variant="secondary" size="sm" action={copied ? 'confirm' : 'copy'} onClick={() => copyInvite(privateBeta.invite_url as string)}>{copied ? 'Copié' : 'Copier'}</Button>
                    </div>
                  ) : (
                    <p style={{ fontSize: 11.5, color: 'var(--c-f87171)', lineHeight: 1.5 }}>BETA_PRIVATE_INVITE_TOKEN n&apos;est pas défini côté serveur : aucune inscription privée possible.</p>
                  )}
                </div>
              </div>
              {publicBeta && (
                <div style={CARD}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                    <strong style={{ fontSize: 14 }}>Bêta publique</strong>
                    <span style={{ fontSize: 11.5, fontWeight: 600, color: publicBeta.open ? 'var(--c-4ade80)' : launched ? 'var(--c-64748b)' : 'var(--c-a78bfa)' }}>
                      {publicBeta.open ? 'Ouverte' : launched ? 'Terminée' : isPast(publicBeta.at) ? 'En attente du paiement' : 'À venir'}
                    </span>
                  </div>
                  <div style={{ fontSize: 26, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                    {publicBeta.signups}<span style={{ fontSize: 14, color: 'var(--c-475569)' }}> inscription{publicBeta.signups > 1 ? 's' : ''}</span>
                  </div>
                  <p style={{ fontSize: 12, color: 'var(--c-64748b)', marginTop: 6, lineHeight: 1.6 }}>
                    {publicBeta.awaiting_card} sans carte · {publicBeta.trialing} en essai · {publicBeta.paying} payant{publicBeta.paying > 1 ? 's' : ''} · {publicBeta.ended} parti{publicBeta.ended > 1 ? 's' : ''}
                    <br />
                    {publicBeta.with_alias} ont créé un alias ({publicBeta.aliases} au total)
                    {conversion !== null && <><br />Conversion en payant : {conversion} %</>}
                  </p>
                  <p style={{ fontSize: 12, color: 'var(--c-94a3b8)', marginTop: 8, lineHeight: 1.6 }}>
                    {publicBeta.at ? `Ouverture le ${formatDate(publicBeta.at)}` : 'Date non définie (PUBLIC_BETA_AT)'}
                    {publicBeta.ends_at && ` · fin le ${formatDate(publicBeta.ends_at)}`}
                    <br />
                    Inscription sans code, essai gratuit de 14 jours puis abonnement.
                  </p>
                </div>
              )}
              <div style={CARD}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                  <strong style={{ fontSize: 14 }}>Lancement officiel</strong>
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: launched ? 'var(--c-4ade80)' : 'var(--c-a78bfa)' }}>{launched ? 'Lancé' : data.launch.stage === 'public_beta' ? 'Bêta publique en cours' : isPast(data.launch.at) ? 'En attente du paiement' : 'À venir'}</span>
                </div>
                <div style={{ fontSize: 22, fontWeight: 800 }}>{data.launch.at ? formatDate(data.launch.at) : 'Date non définie'}</div>
                <p style={{ fontSize: 12, color: 'var(--c-64748b)', marginTop: 6, lineHeight: 1.6 }}>
                  {`${data.launch.waitlist} inscrit${data.launch.waitlist > 1 ? 's' : ''} sur la liste d'attente`}
                  <br />
                  {data.launch.notify_enabled
                    ? `Prévenus automatiquement à l'ouverture${data.launch.opens_at ? `, le ${formatDate(data.launch.opens_at)}` : ''}`
                    : 'Envoi automatique désactivé (LAUNCH_NOTIFY_ENABLED)'}
                </p>
                <p style={{ fontSize: 12, marginTop: 8, lineHeight: 1.6, color: data.launch.billing_ready ? 'var(--c-4ade80)' : 'var(--c-f87171)' }}>
                  {data.launch.billing_ready
                    ? 'Paiement Stripe prêt : ouverture automatique à la date prévue'
                    : "Paiement Stripe non configuré : l'inscription ne s'ouvrira pas tant que les variables STRIPE_* manquent"}
                </p>
              </div>
              <div style={CARD}>
                <strong style={{ fontSize: 14 }}>Indicateurs</strong>
                <dl style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 12px', marginTop: 10, fontSize: 12.5 }}>
                  {Object.entries(data.metrics).map(([k, v]) => (
                    <div key={k} style={{ display: 'contents' }}>
                      <dt style={{ color: 'var(--c-94a3b8)' }}>{METRIC_LABELS[k] || k}</dt>
                      <dd style={{ margin: 0, fontWeight: 700, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>

            <section style={{ ...CARD, padding: 0 }}>
              <h2 style={{ fontSize: 15, fontWeight: 700, padding: '14px 18px' }}>Testeurs et codes</h2>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ color: 'var(--c-64748b)' }}>
                      {['Code', 'Contact', 'État', 'Invité le', 'Activé le', 'Prochain retour', 'Retours', 'Alias', ''].map(h => <th key={h} style={{ ...CELL, fontWeight: 600, fontSize: 11.5 }}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {data.testers.map(t => (
                      <tr key={t.code_id}>
                        <td style={CELL}>#{t.code_id}</td>
                        <td style={CELL}>{t.contact || '-'}</td>
                        <td style={CELL}>{stateOf(t)}</td>
                        <td style={CELL}>{formatDate(t.created_at)}</td>
                        <td style={CELL}>{t.used_at ? formatDate(t.used_at) : '-'}</td>
                        <td style={CELL}>{t.feedback_due_at ? formatDate(t.feedback_due_at) : '-'}</td>
                        <td style={{ ...CELL, fontVariantNumeric: 'tabular-nums' }}>{t.feedback_count}</td>
                        <td style={{ ...CELL, fontVariantNumeric: 'tabular-nums' }}>{t.aliases}</td>
                        <td style={{ ...CELL, display: 'flex', gap: 6 }}>
                          {t.code_status !== 'revoked' && t.code_status !== 'released' && (
                            <Button variant="danger" size="sm" action="block" disabled={busy} onClick={() => act(() => adminBeta.revoke(t.code_id), `Code #${t.code_id} révoqué`)}>Révoquer</Button>
                          )}
                          {t.key_id && t.key_status === 'suspended' && (
                            <Button variant="secondary" size="sm" action="unblock" disabled={busy} onClick={() => act(() => adminBeta.reactivate(t.key_id as number), 'Accès réactivé')}>Réactiver</Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h2 style={{ fontSize: 15, fontWeight: 700 }}>Retours reçus</h2>
              {feedback.length === 0 && <p style={{ fontSize: 13, color: 'var(--c-64748b)' }}>Aucun retour pour l&apos;instant.</p>}
              {feedback.map(f => (
                <article key={f.id} style={CARD}>
                  <div style={{ fontSize: 12, color: 'var(--c-64748b)', marginBottom: 8 }}>
                    Clé #{f.key_id} · {formatDate(f.submitted_at)}{f.is_final ? ' · retour final' : ''}
                  </div>
                  <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(140px, auto) 1fr', gap: '4px 14px', fontSize: 12.5 }}>
                    {Object.entries(f.answers).map(([k, v]) => (
                      <div key={k} style={{ display: 'contents' }}>
                        <dt style={{ color: 'var(--c-94a3b8)' }}>{k}</dt>
                        <dd style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{Array.isArray(v) ? v.join(', ') : String(v || '-')}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </section>
          </>
        )}
      </div>
    </main>
  )
}
