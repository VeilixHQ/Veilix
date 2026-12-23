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

function fieldSelected(field: HTMLInputElement | HTMLTextAreaElement): boolean {
  return field.selectionStart !== null && field.selectionStart !== field.selectionEnd
}

function forgetIfReplaced(event: ClipboardEvent): void {
  const active = document.activeElement
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    if (fieldSelected(active) && (event.type === 'copy' || !active.readOnly)) return forget()
  }
  if (event.type === 'copy' && String(document.getSelection() ?? '') !== '') forget()
}

function retryClear(): void {
  if (overdue) void clearCopiedSecret()
}

function watchOtherCopies(): void {
  if (watching) return
  watching = true
  document.addEventListener('copy', forgetIfReplaced)
  document.addEventListener('cut', forgetIfReplaced)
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

function nextEvent(names: string[], signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const done = () => {
      names.forEach(name => window.removeEventListener(name, done))
      signal.removeEventListener('abort', done)
      resolve()
    }
    if (signal.aborted) return resolve()
    names.forEach(name => window.addEventListener(name, done))
    signal.addEventListener('abort', done)
  })
}

export async function clearCopiedSecretBeforeReload(signal: AbortSignal): Promise<void> {
  await clearCopiedSecret()
  if (copied !== null && !document.hasFocus()) {
    await nextEvent(['focus'], signal)
    await clearCopiedSecret()
  }
  if (copied !== null) {
    await nextEvent(['pointerup', 'keyup'], signal)
    await clearCopiedSecret()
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
