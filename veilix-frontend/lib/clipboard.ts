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

export interface ReservedCopy {
  fill: (text: string | null) => Promise<boolean>
}

export function reserveCopy(): ReservedCopy | null {
  if (typeof window === 'undefined' || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return null
  if (navigator.vendor !== 'Apple Computer, Inc.') return null
  let resolveBlob: (blob: Blob) => void = () => {}
  let rejectBlob: (reason: unknown) => void = () => {}
  const blob = new Promise<Blob>((resolve, reject) => {
    resolveBlob = resolve
    rejectBlob = reject
  })
  let written: Promise<boolean>
  try {
    written = navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]).then(() => true, () => false)
  } catch {
    return null
  }
  return {
    fill: text => {
      if (text === null) rejectBlob(new Error('cancelled'))
      else resolveBlob(new Blob([text], { type: 'text/plain' }))
      return written
    },
  }
}
