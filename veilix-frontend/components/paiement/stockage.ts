export const CLE_EMAIL = 'veilix_paiement_email'
export const CLE_OFFRE = 'veilix_paiement_offre'

export function lireStockage(cle: string) {
  try {
    return typeof window === 'undefined' ? '' : window.sessionStorage.getItem(cle) ?? ''
  } catch {
    return ''
  }
}

export function ecrireStockage(cle: string, valeur: string) {
  try {
    window.sessionStorage.setItem(cle, valeur)
  } catch {
    return
  }
}

export function viderStockage() {
  try {
    window.sessionStorage.removeItem(CLE_EMAIL)
    window.sessionStorage.removeItem(CLE_OFFRE)
  } catch {
    return
  }
}
