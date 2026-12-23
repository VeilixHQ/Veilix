import { connection } from 'next/server'
import { readEditor } from '@/lib/editor'
import { Terms } from './Terms'

export default async function ConditionsUtilisation() {
  await connection()
  return <Terms editor={readEditor(process.env)} />
}
