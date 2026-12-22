'use client'

export const SECRET_CLIPBOARD_MS = 60 * 1000

let copied: string | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let watching = false
let overdue = false

function forget(): void {
  copied = null
  overdue = false
  if (timer) clearTimeout(timer)
  timer = null
}

function retryClear(): void {
  if (overdue) void clearCopiedSecret()
}

function watchOtherCopies(): void {
  if (watching) return
  watching = true
  document.addEventListener('copy', forget)
  document.addEventListener('cut', forget)
  window.addEventListener('focus', retryClear)
  window.addEventListener('pointerup', retryClear)
  window.addEventListener('keyup', retryClear)
}

export async function copySecret(value: string): Promise<void> {
  await navigator.clipboard.writeText(value)
  watchOtherCopies()
  forget()
  copied = value
  timer = setTimeout(() => { void clearCopiedSecret() }, SECRET_CLIPBOARD_MS)
}

export async function clearCopiedSecret(): Promise<void> {
  const target = copied
  if (target === null) return
  try {
    await navigator.clipboard.writeText('')
    if (copied === target) forget()
  } catch {
    if (copied === target) overdue = true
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
