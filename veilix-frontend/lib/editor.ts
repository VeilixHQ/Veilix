export type Editor = {
  name: string
  address: string
  phone: string
  phoneHref: string
  siret: string
  rcs: string
}

export function readEditor(env: Record<string, string | undefined>): Editor | null {
  const name = env.LEGAL_NAME?.trim()
  const address = env.LEGAL_ADDRESS?.trim()
  const phone = env.LEGAL_PHONE?.trim()
  const city = env.LEGAL_RCS_CITY?.trim()
  const siret = env.LEGAL_SIRET?.replace(/\s/g, '').match(/^(\d{3})(\d{3})(\d{3})(\d{5})$/)
  if (!name || !address || !phone || !city || !siret) return null
  const siren = `${siret[1]}\u00a0${siret[2]}\u00a0${siret[3]}`
  return {
    name,
    address,
    phone,
    phoneHref: `tel:${phone.replace(/[^\d+]/g, '')}`,
    siret: `${siren}\u00a0${siret[4]}`,
    rcs: `${city} ${siren}`,
  }
}
