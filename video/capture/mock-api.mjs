const LABELS = {
  fr: ['Banque', 'Lettre d’information', 'Forum photo', 'Boutique'],
  en: ['Bank', 'Newsletter', 'Photo forum', 'Shop'],
}

export function aliases(lang, state) {
  const [bank, news, forum, shop] = LABELS[lang]
  const base = [
    { id: 3, alias_email: 'b3n8w5tr2f@alias.veilix.fr', label: bank, status: 'active', forwarded_count: 12, blocked_count: 0, created_at: '2026-11-04T09:00:00Z' },
    { id: 2, alias_email: 'm6p1s4yz8b@alias.veilix.fr', label: news, status: 'active', forwarded_count: 61, blocked_count: 9, created_at: '2026-11-06T09:00:00Z' },
    { id: 1, alias_email: 'f2m6c8yb5k@alias.veilix.fr', label: forum, status: 'active', forwarded_count: 7, blocked_count: 3, created_at: '2026-11-08T09:00:00Z' },
  ].map(a => ({ ...a, destination_email: 'camille@exemple.fr' }))
  if (!state.created) return base
  return [{ id: 4, alias_email: 'x7k2m9pl4q@alias.veilix.fr', destination_email: 'camille@exemple.fr', label: shop, status: 'active', forwarded_count: 4, blocked_count: state.blocked, created_at: '2026-12-08T09:00:00Z' }, ...base]
}

export function respond(method, path, state, lang) {
  if (path.startsWith('/key/me')) return { plan: 'pro', status: 'active', credits: 0, aliases_used: state.created ? 4 : 3, alias_quota: 100, destinations_used: 1, destination_limit: 3, created_at: '2026-11-01', badges: [] }
  if (path === '/alias' && method === 'POST') {
    state.created = true
    return aliases(lang, state)[0]
  }
  if (path === '/alias') return aliases(lang, state)
  if (path.startsWith('/beta/status')) return { signup_open: true, phase: 'public', spots_left: null }
  if (path.startsWith('/beta/')) return { phase: 'public', feedback_due_at: null, overdue: false }
  if (path.startsWith('/destinations')) return [{ id: 'd1', email: 'camille@exemple.fr', verified: true, is_default: true, aliases: state.created ? 4 : 3, created_at: null }]
  if (path.startsWith('/preferences')) return { leak_alerts: true, weekly_digest: true, digest_sent_at: null }
  if (path.startsWith('/billing/status')) return { open: true, subscription_status: 'active', period_end: null, can_manage: false }
  if (path.startsWith('/pgp')) return { configured: false, enabled: false, fingerprint: null, user_ids: [], expires_at: null }
  if (path.startsWith('/domains') || path.startsWith('/recovery') || path.startsWith('/tokens')) return []
  return {}
}
