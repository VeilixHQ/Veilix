function legacyCopy(value: string): boolean {
  let written = false
  const write = (event: ClipboardEvent): void => {
    if (!event.isTrusted || !event.clipboardData) return
    event.stopImmediatePropagation()
    event.preventDefault()
    event.clipboardData.setData('text/plain', value)
    written = true
  }
  addEventListener('copy', write, true)
  try {
    return document.execCommand('copy') && written
  } finally {
    removeEventListener('copy', write, true)
  }
}

export async function copy(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    try {
      return legacyCopy(value)
    } catch {
      return false
    }
  }
}
