'use client'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AppareilsExtension } from '@/components/extension/AppareilsExtension'
import { CadreExtension } from '@/components/extension/CadreExtension'
import { EpinglerExtension } from '@/components/extension/EpinglerExtension'
import { comparerEspace, type EspaceRelie } from '@/components/extension/espace'
import { demanderOffre, ecouterExtension, prevenirExtension } from '@/components/extension/navigateur'
import { Button, ButtonLink, Notice, Toast, useToast } from '@/components/ui'
import { ApiError, connectExtension } from '@/lib/api'
import { getDeviceMode, getIdentity, onDeviceModeChange, onIdentityChange } from '@/lib/crypto'
import { APP } from '@/lib/translations-app'
import { useLang } from '@/hooks/useLang'

const DELAI_EXTENSION = 2500
const DELAI_CONFIRMATION = 25_000

type Etat = 'attente' | 'connexion' | 'verification' | EspaceRelie | 'limite' | 'paiement' | 'echec'
type Offre = { tokenHash: string; name: string }

const lirePartage = () => getDeviceMode() === 'shared'
const partageServeur = () => false

export default function ConnexionExtension() {
  const [lang, setLang] = useLang()
  const t = APP[lang].extension
  const { toast, showToast, hideToast } = useToast()
  const [identifie, setIdentifie] = useState<boolean | null>(null)
  const [offre, setOffre] = useState<Offre | null>(null)
  const [absente, setAbsente] = useState(false)
  const [etat, setEtat] = useState<Etat>('attente')
  const confirmation = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const partage = useSyncExternalStore(onDeviceModeChange, lirePartage, partageServeur)

  const verifierIdentite = useCallback(() => {
    getIdentity().then(identite => setIdentifie(identite !== null), () => setIdentifie(false))
  }, [])

  useEffect(() => {
    verifierIdentite()
    window.addEventListener('focus', verifierIdentite)
    const oublier = onIdentityChange(verifierIdentite)
    return () => {
      window.removeEventListener('focus', verifierIdentite)
      oublier()
    }
  }, [verifierIdentite])

  useEffect(() => {
    const delai = setTimeout(() => setAbsente(true), DELAI_EXTENSION)
    const oublier = ecouterExtension(message => {
      clearTimeout(delai)
      setAbsente(false)
      if (message.type === 'offer') return setOffre({ tokenHash: message.tokenHash, name: message.name })
      if (message.type === 'toolbar') return
      if (message.type === 'present') {
        if (!message.connected) return
        setEtat('verification')
        void comparerEspace(message.account).then(setEtat)
        return
      }
      clearTimeout(confirmation.current)
      setEtat(message.type === 'confirmed' ? 'meme' : 'echec')
    })
    return () => {
      clearTimeout(delai)
      clearTimeout(confirmation.current)
      oublier()
    }
  }, [])

  async function connecter() {
    if (!offre || etat === 'connexion') return
    setEtat('connexion')
    const recente = await demanderOffre()
    if (recente?.type === 'present' && recente.connected) return
    if (recente?.type !== 'offer') return setEtat('echec')
    try {
      await connectExtension(recente.tokenHash, recente.name)
      confirmation.current = setTimeout(() => setEtat('echec'), DELAI_CONFIRMATION)
      prevenirExtension('connected')
    } catch (error) {
      if (error instanceof ApiError && error.message === 'DEVICE_LIMIT') return setEtat('limite')
      setEtat(error instanceof ApiError && error.status === 402 ? 'paiement' : 'echec')
    }
  }

  const rappel = partage && <Notice tone="warn" title={t.shared}><p>{t.sharedHelp}</p></Notice>

  function contenu() {
    if (etat === 'autre') return <Notice tone="warn" role="alert" title={t.otherSpace}><p>{t.otherSpaceHelp}</p></Notice>
    if (etat === 'meme' || etat === 'inconnu') {
      return (
        <>
          <Notice tone="ok" role="status" title={t.connected} actions={<ButtonLink href="/dashboard" variant="secondary" size="sm">{t.dashboard}</ButtonLink>}><p>{etat === 'meme' ? t.connectedHelp : t.unknownSpace}</p></Notice>
          {rappel}
          <EpinglerExtension lang={lang} />
        </>
      )
    }
    if (absente) {
      return (
        <Notice tone="warn" role="alert" title={t.missing} actions={<><ButtonLink href="/extension" variant="primary" size="sm">{t.install}</ButtonLink><Button variant="secondary" size="sm" action="refresh" onClick={() => window.location.reload()}>{t.reload}</Button></>}>
          <p>{t.missingHelp}</p>
        </Notice>
      )
    }
    if (etat === 'verification' || !offre || identifie === null) {
      return <div className="ext-wait" role="status"><span className="ui-spinner" aria-hidden />{t.looking}</div>
    }
    if (!identifie) {
      return (
        <Notice tone="info" title={t.signIn} actions={<ButtonLink href="/access?mode=restore" target="_blank" rel="noopener" aria-label={`${t.signInAction} (${t.newTab})`} variant="primary" size="sm">{t.signInAction}</ButtonLink>}>
          <p>{t.signInHelp}</p>
        </Notice>
      )
    }
    if (etat === 'paiement') {
      return <Notice tone="warn" role="alert" title={t.payment} actions={<ButtonLink href="/pricing" variant="primary" size="sm">{t.offers}</ButtonLink>} />
    }
    if (etat === 'limite') {
      return (
        <>
          <Notice tone="warn" role="alert" title={t.limit}><p>{t.limitHelp}</p></Notice>
          <AppareilsExtension lang={lang} onToast={showToast} onDisconnected={() => setEtat('attente')} />
        </>
      )
    }
    return (
      <>
        {etat === 'echec' && <Notice tone="err" role="alert" title={t.failed}><p>{t.failedHelp}</p></Notice>}
        {rappel}
        <div className="ext-card">
          <div>
            <p className="ext-card__label">{t.thisDevice}</p>
            <p className="ext-card__name">{offre.name}</p>
          </div>
          <Button variant="primary" loading={etat === 'connexion'} pendingLabel={t.connecting} onClick={connecter}>{etat === 'echec' ? t.retry : t.connect}</Button>
        </div>
      </>
    )
  }

  return (
    <CadreExtension lang={lang} setLang={setLang}>
      <div className="ext-connect">
        <div>
          <h1 className="ui-h1">{t.connectTitle}</h1>
          <p className="ui-lead">{t.connectLead}</p>
        </div>
        {contenu()}
      </div>
      {toast && <Toast key={toast.id} message={toast.message} type={toast.type} title={toast.title} lang={lang} onClose={hideToast} />}
    </CadreExtension>
  )
}
