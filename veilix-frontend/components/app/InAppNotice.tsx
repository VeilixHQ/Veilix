'use client'
import { useSyncExternalStore } from 'react'
import { CopyButton, Notice } from '@/components/ui'
import { getChannel } from '@/lib/channel'
import { useInAppBrowser } from '@/lib/inapp'
import { T, type Lang } from '@/lib/translations'

function shareableUrl() {
  const url = new URL(window.location.href)
  const channel = getChannel()
  if (channel && channel !== 'direct' && !url.searchParams.has('ref') && !url.searchParams.has('utm_source')) url.searchParams.set('ref', channel)
  url.hash = ''
  return url.toString()
}

const noop = () => () => {}
const onServer = () => ''

export function InAppNotice({ lang }: { lang: Lang }) {
  const inApp = useInAppBrowser()
  const url = useSyncExternalStore(noop, shareableUrl, onServer)
  if (!inApp) return null
  const text = T[lang].access.inApp
  return (
    <div className="access-inapp">
      <Notice title={text.title} actions={<CopyButton appearance="button" value={url} label={text.copy} copiedLabel={text.copied} />}>
        <p>{text.body}</p>
      </Notice>
    </div>
  )
}
