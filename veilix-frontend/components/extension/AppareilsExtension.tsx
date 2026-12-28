'use client'
import { useCallback, useEffect, useState, type MouseEvent } from 'react'
import { disconnectExtension, getExtensionDevices, type ExtensionDevice, type ExtensionDevices } from '@/lib/api'
import { parseServerDate } from '@/lib/dates'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import { useConfirm } from '@/components/app/Confirm'
import { Button, ButtonLink } from '@/components/ui'
import { LIEN_CHROME } from './navigateur'
import '@/components/app/app.css'
import './extension.css'

type Props = {
  lang: Lang
  onToast: (message: string, type: 'success' | 'error' | 'info') => void
  onDisconnected?: () => void
}

function ouvrirEnRechargeant(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  window.location.assign(event.currentTarget.href)
}

export function AppareilsExtension({ lang, onToast, onDisconnected }: Props) {
  const t = APP[lang].extension
  const [liste, setListe] = useState<ExtensionDevices | null>(null)
  const [echec, setEchec] = useState(false)
  const [confirm, confirmation] = useConfirm(lang)

  const charger = useCallback(() => getExtensionDevices().then(
    reponse => { setListe(reponse); setEchec(false) },
    () => setEchec(true),
  ), [])

  useEffect(() => { void charger() }, [charger])

  async function deconnecter(appareil: ExtensionDevice) {
    if (!(await confirm({ title: t.disconnectTitle(appareil.name), description: t.disconnectText, confirmLabel: t.disconnect, tone: 'danger' }))) return
    try {
      await disconnectExtension(appareil.id)
      onToast(t.disconnected, 'success')
      await charger()
      onDisconnected?.()
    } catch {
      onToast(t.failedHelp, 'error')
    }
  }

  const jour = (valeur: string) => parseServerDate(valeur).toLocaleDateString(APP[lang].common.locale)

  return (
    <section className="ui-panel" aria-labelledby="extension-devices">
      <h2 id="extension-devices" className="ui-h3 set-title">{t.devicesTitle}</h2>
      <p className="set-desc">{t.devicesDesc}</p>
      {echec ? (
        <div role="alert" className="set-inline set-inline--last">
          <p className="set-muted">{t.devicesError}</p>
          <Button variant="secondary" size="sm" action="refresh" onClick={() => void charger()}>{t.retry}</Button>
        </div>
      ) : liste === null ? (
        <p role="status" className="set-muted">{APP[lang].common.loading}</p>
      ) : (
        <>
          <p className="ext-devices__count">{liste.devices.length ? t.devicesCount(liste.devices.length, liste.limit) : t.devicesEmpty}</p>
          {liste.devices.length > 0 && (
            <ul className="set-list">
              {liste.devices.map((appareil, rang) => (
                <li key={appareil.id}>
                  <div className="set-list__main">
                    <div className="set-list__name">{appareil.name}</div>
                    <div className="set-list__meta">{t.connectedOn(jour(appareil.created_at))}{appareil.last_used_on && `, ${t.usedOn(jour(appareil.last_used_on))}`}</div>
                    {liste.limit !== null && rang >= liste.limit && <div className="set-list__meta" data-tone="warn">{t.inactive}</div>}
                  </div>
                  <Button variant="secondary" size="sm" action="logout" aria-label={`${t.disconnect} ${appareil.name}`} onClick={() => deconnecter(appareil)}>{t.disconnect}</Button>
                </li>
              ))}
            </ul>
          )}
          {!onDisconnected && <ButtonLink href="/extension" variant="secondary" size="sm" onClick={ouvrirEnRechargeant}>{LIEN_CHROME ? t.getExtension : t.discover}</ButtonLink>}
        </>
      )}
      {confirmation}
    </section>
  )
}
