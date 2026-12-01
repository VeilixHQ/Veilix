'use client'
import { ArrowRight } from 'lucide-react'
import { FT } from '@/lib/translations-features'
import type { Lang } from '@/lib/translations'
import { ButtonLink, CopyButton as UiCopyButton } from '@/components/ui'

export const MONO = 'var(--font-mono)'

export function isPack(plan: string) {
  return ['pack', 'premium', 'admin'].includes(plan)
}

export function PackUpsell({ lang, title, desc }: { lang: Lang; title: string; desc: string }) {
  const t = FT[lang].settings
  return (
    <section className="ui-panel" style={{ background: 'var(--veil-1)', borderColor: 'var(--veil-3)' }}>
      <span className="ui-tag ui-tag--outline">{t.packBadge}</span>
      <h2 className="ui-h3" style={{ marginTop: 14 }}>{title}</h2>
      <p className="ui-muted" style={{ fontSize: 'var(--t-sm)', margin: '6px 0 18px', maxWidth: '60ch', lineHeight: 1.6 }}>{desc}</p>
      <ButtonLink href="/pricing" size="sm" iconEnd={<ArrowRight />}>{t.upgrade}</ButtonLink>
    </section>
  )
}

export function CopyButton({ value, lang }: { value: string; lang: Lang }) {
  const t = FT[lang].settings
  return <UiCopyButton value={value} label={t.copy} copiedLabel={t.copied} />
}
