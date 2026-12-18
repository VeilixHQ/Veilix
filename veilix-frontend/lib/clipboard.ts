'use client'

export const SECRET_CLIPBOARD_MS = 60 * 1000

let copied: string | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let watching = false

function forget(): void {
  copied = null
  if (timer) clearTimeout(timer)
  timer = null
}

function watchOtherCopies(): void {
  if (watching) return
  watching = true
  document.addEventListener('copy', forget)
  document.addEventListener('cut', forget)
}

export async function copySecret(value: string): Promise<void> {
  await navigator.clipboard.writeText(value)
  watchOtherCopies()
  forget()
  copied = value
  timer = setTimeout(() => { void clearCopiedSecret() }, SECRET_CLIPBOARD_MS)
}

export async function clearCopiedSecret(): Promise<void> {
  if (copied === null) return
  forget()
  try {
    await navigator.clipboard.writeText('')
  } catch {
  }
}
