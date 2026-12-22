import { connection } from 'next/server'
import { readEditor } from '@/lib/editor'
import { LegalNotice } from './LegalNotice'

export default async function MentionsLegales() {
  await connection()
  return <LegalNotice editor={readEditor(process.env)} />
}
