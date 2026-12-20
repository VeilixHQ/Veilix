export const BETA_TERMS = "En rejoignant la bêta de Veilix, vous acceptez de participer activement aux tests et de transmettre les retours demandés dans les délais indiqués. Votre code d’accès est strictement personnel\u00a0: tout partage, vente, publication ou contournement des règles entraînera sa révocation immédiate et la suspension de votre accès sans préavis. En cas de retour manquant, un rappel vous sera envoyé. Sans réponse dans les 48 heures suivant ce rappel, votre accès à la bêta sera automatiquement suspendu. Votre accès pourra être réactivé après réception du retour si la phase de test est toujours en cours."

export const BETA_TERMS_EN = 'By joining the Veilix beta, you agree to take an active part in testing and to send the requested feedback within the stated deadlines. Your access code is strictly personal: any sharing, sale, publication or attempt to get around the rules will lead to its immediate revocation and the suspension of your access without notice. If feedback is missing, you will receive a reminder. Without a reply within 48 hours of that reminder, your beta access will be suspended automatically. Your access can be reactivated once the feedback is received, if the test phase is still running.'

export function betaRhythm(phase: 'private' | 'public', lang: 'fr' | 'en' = 'fr') {
  if (lang === 'en') {
    const frequency = phase === 'private' ? 'every week' : 'every 2 weeks'
    return `First feedback within 7 days of activation, then feedback ${frequency}. Final feedback no later than 48 hours before the end.`
  }
  const frequency = phase === 'private' ? 'chaque semaine' : 'toutes les 2 semaines'
  return `Premier retour sous 7 jours après l’activation, puis un retour ${frequency}. Retour final au plus tard 48 heures avant la clôture.`
}

export const BETA_RIGHTS = "Vous pouvez quitter la bêta à tout moment et supprimer vos données depuis votre tableau de bord. N’utilisez pas Veilix pour des messages indispensables pendant la bêta."

export const BETA_RIGHTS_EN = 'You can leave the beta at any time and delete your data from your dashboard. Do not use Veilix for essential messages during the beta.'

export function betaTerms(lang: 'fr' | 'en' = 'fr') {
  return lang === 'en' ? BETA_TERMS_EN : BETA_TERMS
}

export function betaRights(lang: 'fr' | 'en' = 'fr') {
  return lang === 'en' ? BETA_RIGHTS_EN : BETA_RIGHTS
}

export const TRUSTPILOT_REVIEW_URL = 'https://fr.trustpilot.com/evaluate/veilix.fr'

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function toDate(value: string) {
  return new Date(value.endsWith('Z') ? value : `${value}Z`)
}

function frenchDay(date: Date) {
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).replace(/^1 /, '1er ')
}

export function formatDate(value: string | null, lang: 'fr' | 'en' = 'fr') {
  if (!value) return ''
  if (lang === 'en') return toDate(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })
  return frenchDay(toDate(value))
}

export function formatLastDay(value: string | null, lang: 'fr' | 'en' = 'fr') {
  if (!value) return ''
  const day = new Date(toDate(value).getTime() - 60_000)
  if (lang === 'en') return day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })
  return frenchDay(day)
}

export function isPast(value: string | null) {
  return Boolean(value) && toDate(value as string).getTime() <= Date.now()
}

type PhaseWindow = { open: boolean; opens_at: string | null; signups_close_at: string | null }

export type BetaView = 'loading' | 'unavailable' | 'form' | 'upcoming' | 'invitation' | 'paused' | 'closed'

export function betaView(
  status: { private: PhaseWindow; public: PhaseWindow } | null,
  failed: boolean,
  invited: boolean,
): BetaView {
  if (failed) return 'unavailable'
  if (!status) return 'loading'
  const phase = invited ? status.private : status.public
  if (phase.open) return 'form'
  const notStarted = !phase.opens_at || !isPast(phase.opens_at)
  if (invited) return notStarted && phase.opens_at ? 'upcoming' : 'closed'
  if (!notStarted) return 'closed'
  return isPast(status.private.signups_close_at) ? 'paused' : 'invitation'
}
