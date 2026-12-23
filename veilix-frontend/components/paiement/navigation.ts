const PAGES_PAIEMENT = /^\/(en\/)?paiement(\/|$)/

export function chargeeAilleurs() {
  const entree = performance.getEntriesByType('navigation')[0]
  return entree !== undefined && !PAGES_PAIEMENT.test(new URL(entree.name).pathname)
}
