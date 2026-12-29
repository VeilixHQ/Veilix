const FRESH_MS = 30_000
const USABLE_MS = 2 * 60_000

export function createSignupReader(ask: () => Promise<boolean>, clock: () => number) {
  let open = false
  let checkedAt = Number.NEGATIVE_INFINITY
  let pending: Promise<void> | null = null

  function refresh() {
    pending ??= ask()
      .then(answer => { open = answer }, () => {})
      .then(() => {
        checkedAt = clock()
        pending = null
      })
    return pending
  }

  return async () => {
    const age = clock() - checkedAt
    if (age < FRESH_MS) return open
    const refreshed = refresh()
    if (age >= USABLE_MS) await refreshed
    return open
  }
}
