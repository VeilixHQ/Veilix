'use client'
import { Button, Notice } from '@/components/ui'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

export function LoadFailed({ lang, onRetry }: { lang: Lang; onRetry: () => void }) {
  const text = APP[lang].common

  function retry(event: React.MouseEvent<HTMLButtonElement>) {
    event.currentTarget.closest<HTMLElement>('[role="tabpanel"]')?.focus({ preventScroll: true })
    onRetry()
  }

  return (
    <div className="set-stack set-stack--sm">
      <Notice tone="warn" role="alert">{text.loadFailed}</Notice>
      <div className="set-actions">
        <Button variant="secondary" size="sm" action="refresh" onClick={retry}>{text.retry}</Button>
      </div>
    </div>
  )
}
