'use client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { LaunchWaitlist } from '@/components/LaunchWaitlist'
import { Button, ButtonLink } from '@/components/Button'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { Input } from '@/components/Input'
import { Checkbox } from '@/components/ui'
import { ApiError, BetaPublicStatus, getBetaStatus, joinBeta } from '@/lib/api'
import { BETA_RIGHTS, BETA_TERMS, EMAIL_PATTERN, betaRhythm, betaView, formatDate, formatLastDay, isPast } from '@/lib/beta'
import { T } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'

function subscribeToUrl() {
  return () => {}
}

function readInvitation() {
  return new URLSearchParams(window.location.search).get('invitation')
}

function noInvitationOnServer() {
  return null
}


export default function BetaPage() {
  const invitation = useSyncExternalStore(subscribeToUrl, readInvitation, noInvitationOnServer)
  const isPrivate = Boolean(invitation)
  const signupOpen = useSignupOpen()
  const [lang, setLang] = useLang()
  const t = T[lang]

  const [status, setStatus] = useState<BetaPublicStatus | null>(null)
  const [failed, setFailed] = useState(false)
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isPrivate) return
    getBetaStatus().then(setStatus).catch(() => setFailed(true))
  }, [isPrivate])

  const view = betaView(status, failed, isPrivate)
  const shown = isPrivate ? 'private' : view === 'form' || view === 'closed' ? 'public' : null
  const phase = shown && status ? status[shown] : null
  const phaseName = shown === 'private' ? 'privée' : 'publique'
  const launchLine = status?.public_beta_at && !isPast(status.public_beta_at)
    ? `Bêta publique ouverte à tous le ${formatDate(status.public_beta_at)}, avec 14 jours d'essai gratuit.`
    : status?.launch_at && !isPast(status.launch_at)
    ? `Lancement officiel de Veilix le ${formatDate(status.launch_at)}.`
    : 'Merci de votre intérêt pour Veilix.'
  const canSubmit = view === 'form' && accepted && EMAIL_PATTERN.test(email.trim())

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setSending(true)
    setError('')
    try {
      await joinBeta(email.trim(), invitation, website)
      setSent(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError('Trop de tentatives depuis votre connexion. Réessayez dans une heure.')
      } else if (err instanceof ApiError && (err.status === 403 || err.status === 409 || err.status === 400)) {
        setError(err.message)
      } else {
        setError('Serveur inaccessible. Réessayez plus tard.')
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} mode="auth" />

      <main id="contenu" className="wait-shell">
        <div className="wait-column">
          {isPrivate ? (<>
          <div className="wait-head">
            <span className="ui-tag">
              {shown === 'private' ? 'Bêta privée, sur invitation' : shown === 'public' ? 'Bêta publique' : view === 'invitation' ? 'Bêta sur invitation' : 'Bêta Veilix'}
            </span>
            <h1 className="ui-h1">Rejoindre la bêta Veilix</h1>
            {view === 'form' && !sent && (
              <p>
                {isPrivate
                  ? "Entrez votre adresse : votre code personnel arrive par e-mail dans la minute. Pendant la bêta privée, le Pack de lancement vous est offert, sans carte bancaire."
                  : "Entrez votre adresse : votre code personnel arrive par e-mail dans la minute. Après la création de votre clé, vous choisissez votre offre, Pro ou Pack de lancement."}
              </p>
            )}
            {phase?.opens_at && phase.ends_at && (
              <p className="wait-dates">
                Du {formatDate(phase.opens_at)} au {formatLastDay(phase.ends_at)}
                {isPrivate && phase.signups_close_at && phase.signups_close_at !== phase.ends_at && (
                  <span>Inscriptions jusqu&apos;au {formatLastDay(phase.signups_close_at)}</span>
                )}
              </p>
            )}
          </div>

          {shown === 'private' && (view === 'form' || view === 'upcoming') && (
            <div className="wait-offers">
              <p className="wait-offers__title">Après la bêta : 3 mois offerts</p>
              <p className="wait-card__text">
                {status?.launch_at ? `Au lancement officiel de Veilix, le ${formatDate(status.launch_at)}, ` : 'Au lancement officiel de Veilix, '}
                vous gardez le Pack de lancement avec 3 mois offerts. Une carte bancaire vous sera demandée à ce moment-là, sans aucun prélèvement pendant ces 3 mois, et vous pouvez résilier avant la fin de l&apos;offre.
              </p>
            </div>
          )}

          {sent ? (
            <div className="wait-card wait-card--center" role="status">
              <p className="wait-card__title">C&apos;est noté.</p>
              <p className="wait-card__text wait-card__text--spaced">
                Vérifiez votre boîte mail : vous y trouverez votre code, ou votre place dans la liste d&apos;attente. Dès qu&apos;une place se libère, le code vous est envoyé automatiquement.
              </p>
              <ButtonLink href="/access?mode=code" size="md" action="key" block>J&apos;ai mon code</ButtonLink>
            </div>
          ) : view === 'loading' ? (
            <div className="wait-card wait-card--center" role="status">
              <p className="wait-card__text">Chargement…</p>
            </div>
          ) : view === 'unavailable' ? (
            <div className="wait-card wait-card--center" role="alert">
              <p className="wait-card__title">Serveur inaccessible</p>
              <p className="wait-card__text">Réessayez dans quelques instants.</p>
            </div>
          ) : view === 'invitation' ? (
            <div className="wait-card wait-card--center">
              <p className="wait-card__title">La bêta est sur invitation</p>
              <p className="wait-card__text wait-card__text--spaced">
                Les inscriptions sont réservées aux personnes invitées. Si vous avez reçu une invitation, ouvrez le lien qu&apos;elle contient pour vous inscrire.
              </p>
              <p className="wait-aside">
                Vous avez déjà votre code ? <Link href="/access?mode=code" className="doc-strong-link">Créer ma clé</Link>
              </p>
            </div>
          ) : view === 'paused' ? (
            <div className="wait-card wait-card--center">
              <p className="wait-card__title">Aucune inscription n&apos;est ouverte pour le moment</p>
              <p className="wait-card__text">{launchLine}</p>
            </div>
          ) : view === 'upcoming' ? (
            <div className="wait-card wait-card--center">
              <p className="wait-card__title">La bêta {phaseName} ouvre le {formatDate(phase?.opens_at ?? null)}</p>
              <p className="wait-card__text">Revenez à cette date avec ce même lien : votre code vous sera envoyé dès votre inscription.</p>
            </div>
          ) : view === 'closed' ? (
            <div className="wait-card wait-card--center">
              <p className="wait-card__title">Les inscriptions à la bêta {phaseName} sont closes</p>
              <p className="wait-card__text">{launchLine}</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="wait-card wait-form">
              <Input
                id="beta-email"
                type="email"
                label="Votre adresse e-mail"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="vous@exemple.fr"
                autoComplete="email"
                required
              />

              <div aria-hidden="true" className="wait-trap">
                <label htmlFor="beta-website">Site web</label>
                <input id="beta-website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} />
              </div>

              <div>
                <p id="beta-terms-title" className="wait-terms__title">Conditions de participation</p>
                <div className="wait-terms" tabIndex={0} role="region" aria-labelledby="beta-terms-title">
                  <p>{BETA_TERMS}</p>
                  <p>{betaRhythm(isPrivate ? 'private' : 'public')}</p>
                  <p>{BETA_RIGHTS}</p>
                  <p>
                    Votre adresse sert uniquement à vous envoyer votre code et à vous écrire pendant la bêta. Elle est chiffrée en AES-256-GCM avant d&apos;être enregistrée, avec une clé conservée à part de la base de données.
                  </p>
                </div>
              </div>

              <Checkbox id="beta-accept" checked={accepted} onChange={e => setAccepted(e.target.checked)}>
                J&apos;accepte les <a href="/conditions-utilisation#beta" target="_blank" rel="noopener" className="ui-link">conditions de participation à la bêta</a>.
              </Checkbox>

              {error && <p role="alert" className="wait-error">{error}</p>}

              <Button type="submit" variant="primary" size="lg" action="signup" block loading={sending} disabled={!canSubmit}>
                Recevoir mon code
              </Button>
              <p className="wait-aside">
                Vous avez déjà votre code ? <Link href="/access?mode=code" className="doc-strong-link">Créer ma clé</Link>
              </p>
            </form>
          )}
          </>) : signupOpen ? (
            <div className="wait-card wait-card--center" role="status">
              <h1 className="ui-h2 wait-open__title">Veilix est ouvert à tous</h1>
              <p className="wait-card__text wait-card__text--spaced">Plus besoin d&apos;invitation : créez votre clé et profitez de 14 jours d&apos;essai.</p>
              <ButtonLink href="/access?mode=new" size="lg">Essayer 14 jours</ButtonLink>
            </div>
          ) : <LaunchWaitlist lang={lang} />}
        </div>
      </main>

      <SiteFooter t={t} />
    </div>
  )
}
