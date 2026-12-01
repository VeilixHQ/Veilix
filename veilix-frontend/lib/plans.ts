export const PLAN_LABELS: Record<string, string> = {
  credits: 'Sans abonnement',
  pro: 'Pro',
  pack: 'Pack de lancement',
  premium: 'Premium',
  admin: 'Admin',
}

export function planLabel(plan: string | null | undefined) {
  return (plan && PLAN_LABELS[plan]) || 'Pro'
}
