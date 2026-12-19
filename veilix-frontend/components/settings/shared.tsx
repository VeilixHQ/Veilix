'use client'
import { ArrowRight } from 'lucide-react'
import { FT } from '@/lib/translations-features'
import type { Lang } from '@/lib/translations'
import { ButtonLink, CopyButton as UiCopyButton } from '@/components/ui'

export function isPack(plan: string) {
  return ['pack', 'premium', 'admin'].includes(plan)
}

export function PackUpsell({ lang, title, desc }: { lang: Lang; title: string; desc: string }) {
  const t = FT[lang].settings
  return (
    <section className="ui-panel set-upsell">
      <span className="ui-tag ui-tag--outline">{t.packBadge}</span>
      <h2 className="ui-h3">{title}</h2>
      <p>{desc}</p>
      <ButtonLink href="/pricing" size="sm" iconEnd={<ArrowRight />}>{t.upgrade}</ButtonLink>
    </section>
  )
}

export function CopyButton({ value, lang, sensitive = false }: { value: string; lang: Lang; sensitive?: boolean }) {
  const t = FT[lang].settings
  return <UiCopyButton value={value} label={t.copy} copiedLabel={t.copied} sensitive={sensitive} />
}
