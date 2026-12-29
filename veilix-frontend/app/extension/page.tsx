'use client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import Image from 'next/image'
import { useSearchParams } from 'next/navigation'
import { CadreExtension } from '@/components/extension/CadreExtension'
import { EpinglerExtension } from '@/components/extension/EpinglerExtension'
import { LIEN_CHROME, LIEN_FIREFOX, PAGE_CONNEXION, ecouterExtension, lireNavigateur, type Navigateur } from '@/components/extension/navigateur'
import { comparerEspace, type EspaceRelie } from '@/components/extension/espace'
import { ButtonLink, Notice, Status, Unbroken } from '@/components/ui'
import { APP } from '@/lib/translations-app'
import { useLang } from '@/hooks/useLang'
import { billing } from '@/lib/api'

const ABONNEMENT_EN_PLACE = ['trialing', 'active']
const sansAbonnement = () => () => {}

function useNavigateur(): Navigateur | null {
  return useSyncExternalStore(sansAbonnement, lireNavigateur, () => null)
}

export default function PageExtension() {
  const [lang, setLang] = useLang()
  const t = APP[lang].extension
  const retourDePaiement = useSearchParams().get('abonnement') === 'actif'
  const [paye, setPaye] = useState(false)
  const navigateur = useNavigateur()
  const [presence, setPresence] = useState<'installee' | EspaceRelie | null>(null)

  useEffect(() => {
    if (!retourDePaiement) return
    let actuel = true
    billing.status().then(({ subscription_status: etat }) => {
      if (actuel) setPaye(etat !== null && ABONNEMENT_EN_PLACE.includes(etat))
    }, () => {})
    return () => { actuel = false }
  }, [retourDePaiement])

  useEffect(() => ecouterExtension(message => {
    if (message.type !== 'present') return
    if (message.connected) void comparerEspace(message.account).then(setPresence)
    else setPresence('installee')
  }), [])

  const espace = (principal: boolean) => <ButtonLink href="/dashboard" variant={principal ? 'primary' : 'secondary'} size="lg">{t.dashboard}</ButtonLink>
  const boutique = navigateur === 'firefox' ? LIEN_FIREFOX : navigateur === 'chromium' ? LIEN_CHROME : ''

  function installation() {
    if (presence === 'autre') {
      return (
        <>
          <div className="ext-block"><Notice tone="warn" role="alert" title={t.otherSpace}><p>{t.otherSpaceHelp}</p></Notice></div>
          <div className="ext-actions">{espace(true)}</div>
        </>
      )
    }
    if (presence === 'meme' || presence === 'inconnu') {
      return (
        <>
          <div className="ext-block"><Notice tone="ok" role="status" title={t.ready}><p>{t.readyHelp}</p></Notice></div>
          <div className="ext-actions">{espace(true)}</div>
          <EpinglerExtension lang={lang} />
        </>
      )
    }
    if (presence === 'installee') {
      return (
        <>
          <div className="ext-block"><Notice tone="ok" role="status" title={t.detected}><p>{t.detectedHelp}</p></Notice></div>
          <div className="ext-actions"><ButtonLink href={PAGE_CONNEXION} variant="primary" size="lg">{t.connect}</ButtonLink>{espace(false)}</div>
        </>
      )
    }
    if (boutique) {
      return (
        <>
          <div className="ext-actions">
            <ButtonLink href={boutique} variant="primary" size="lg" target="_blank" rel="noopener noreferrer" aria-label={`${navigateur === 'firefox' ? t.addFirefox : t.addChrome} (${t.newTab})`}>{navigateur === 'firefox' ? t.addFirefox : t.addChrome}</ButtonLink>
            {espace(false)}
          </div>
          <p className="ext-note">{t.storeNext}</p>
        </>
      )
    }
    return (
      <>
        {navigateur && (
          <div className="ext-block">
            {LIEN_CHROME
              ? <Notice><p>{navigateur === 'mobile' ? t.mobile : navigateur === 'firefox' ? t.firefoxSoon : t.otherBrowser}</p></Notice>
              : <Notice title={t.soon}><p>{t.soonHelp}</p></Notice>}
          </div>
        )}
        <div className="ext-actions">{espace(true)}</div>
      </>
    )
  }

  return (
    <CadreExtension lang={lang} setLang={setLang}>
      <div className="ext-page">
        <div className="ext-intro">
          {paye && <Status tone="ok">{t.paidStatus}</Status>}
          <h1 className="ui-h1">{t.title}</h1>
          <p className="ui-lead"><Unbroken>{t.lead}</Unbroken></p>
          {installation()}
        </div>
        <figure className="ext-preview">
          <Image src={`/extension/apercu-${lang}.png`} width={920} height={1120} sizes="(min-width: 960px) 460px, 100vw" alt={t.previewAlt} />
          <figcaption>{t.preview}</figcaption>
        </figure>
        <section className="ext-facts" aria-labelledby="extension-facts">
          <h2 id="extension-facts" className="ui-h2">{t.factsTitle}</h2>
          <dl>{t.facts.map(fait => <div key={fait.title}><dt>{fait.title}</dt><dd>{fait.text}</dd></div>)}</dl>
        </section>
      </div>
    </CadreExtension>
  )
}
