import { release } from './quiet.ts'

export type Insertion = {
  field: HTMLInputElement
  before: string
  address: string
  sent?: boolean
}

function write(field: HTMLInputElement, value: string): void {
  field.value = value
  field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText', data: value }))
  field.dispatchEvent(new Event('change', { bubbles: true }))
}

function settled(): Promise<void> {
  return new Promise(resolve => { setTimeout(resolve, 60) })
}

export async function insert(field: HTMLInputElement, address: string): Promise<Insertion | null> {
  if (!field.isConnected || field.disabled || field.readOnly || (field.type !== 'email' && field.type !== 'text')) return null
  if (field.maxLength > 0 && address.length > field.maxLength) return null
  const before = field.value
  release()
  write(field, address)
  await settled()
  return field.value === address ? { field, before, address } : null
}

export function undo(insertion: Insertion): boolean {
  if (!insertion.field.isConnected || insertion.field.value !== insertion.address) return false
  write(insertion.field, insertion.before)
  return true
}
