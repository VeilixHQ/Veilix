'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { checkAuth } from '@/lib/api'
import { T } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'
import { HOME } from '@/lib/translations-home'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Hero } from '@/components/home/Hero'
import { HowItWorks } from '@/components/home/HowItWorks'
import { Compare } from '@/components/home/Compare'
import { FinalCta } from '@/components/home/Sections'
import { Journey } from '@/components/home/Journey'
import { Proofs } from '@/components/home/Proofs'
import { Timeline } from '@/components/home/Timeline'
import { Showcase } from '@/components/home/Showcase'
import '@/components/home/home.css'

export function Home() {
  const router = useRouter()
  const signupOpen = useSignupOpen()
  const [lang, setLang] = useLang()
  const t = T[lang]
  const h = HOME[lang]
  const href = startHref(signupOpen, lang)
  const startLabel = signupOpen ? t.cta1 : t.waitlist.cta

  useEffect(() => {
    checkAuth().then(authed => {
      if (authed) router.push('/dashboard')
    })
  }, [router])

  return (
    <div lang={lang}>
      <SiteNav t={t} lang={lang} setLang={setLang} />
      <main id="contenu">
        <Hero text={h.hero} veil={h.veil} lang={lang} startHref={href} startLabel={startLabel} note={signupOpen ? h.hero.startNote : h.hero.waitNote} />
        <HowItWorks text={h.how} signupOpen={signupOpen} startHref={href} />
        <Compare text={h.compare} />
        <Timeline text={h.features} />
        <Showcase lang={lang} startHref={href} startLabel={startLabel} />
        <Journey text={h.journey} />
        <Proofs text={h.proofs} lang={lang} />
        <FinalCta text={h.final} startHref={href} startLabel={startLabel} sub={signupOpen ? t.trialNote : t.waitlist.sub} />
      </main>
      <SiteFooter t={t} />
    </div>
  )
}
