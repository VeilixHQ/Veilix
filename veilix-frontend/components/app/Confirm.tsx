'use client'
import { useCallback, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, DeleteButton, Dialog } from '@/components/ui'
import type { ButtonAction } from '@/components/ui'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

export type ConfirmRequest = {
  title: string
  description?: ReactNode
  confirmLabel: string
  tone?: 'default' | 'danger'
  action?: ButtonAction
}

export type Confirm = (request: ConfirmRequest) => Promise<boolean>

export function useConfirm(lang: Lang): [Confirm, ReactNode] {
  const [request, setRequest] = useState<ConfirmRequest | null>(null)
  const resolver = useRef<((answer: boolean) => void) | null>(null)
  const common = APP[lang].common

  const confirm = useCallback<Confirm>(next => new Promise<boolean>(resolve => {
    resolver.current?.(false)
    resolver.current = resolve
    setRequest(next)
  }), [])

  const answer = useCallback((value: boolean) => {
    resolver.current?.(value)
    resolver.current = null
    setRequest(null)
  }, [])

  const danger = request?.tone === 'danger'
  const element = (
    <Dialog
      open={request !== null}
      onClose={() => answer(false)}
      title={request?.title ?? ''}
      description={request?.description}
      tone={danger ? 'danger' : 'default'}
      closeLabel={common.close}
      footer={request && (
        <>
          <Button variant="secondary" onClick={() => answer(false)}>{common.cancel}</Button>
          {danger
            ? <DeleteButton label={request.confirmLabel} open onClick={() => answer(true)} />
            : <Button variant="primary" action={request.action ?? 'confirm'} onClick={() => answer(true)}>{request.confirmLabel}</Button>}
        </>
      )}
    />
  )

  return [confirm, element]
}
