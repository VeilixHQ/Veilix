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
import { Privacy, Story, Figures, PricingTeaser, Questions, FinalCta } from '@/components/home/Sections'
import { Timeline } from '@/components/home/Timeline'
import { Showcase } from '@/components/home/Showcase'
import '@/components/home/home.css'

export default function Home() {
  const router = useRouter()
  const signupOpen = useSignupOpen()
  const [lang, setLang] = useLang()
  const t = T[lang]
  const h = HOME[lang]
  const href = startHref(signupOpen)
  const startLabel = signupOpen ? t.cta1 : t.waitlist.cta
  const faqs = t.faqs

  useEffect(() => {
    checkAuth().then(authed => {
      if (authed) router.push('/dashboard')
    })
  }, [router])

  return (
    <div lang={lang}>
      <SiteNav t={t} lang={lang} setLang={setLang} />
      <main id="contenu">
        <Hero text={h.hero} veil={h.veil} startHref={href} startLabel={startLabel} />
        <HowItWorks text={h.how} />
        <Timeline text={h.features} />
        <Showcase lang={lang} />
        <Privacy text={h.privacy} />
        <Story text={h.story} />
        <Figures text={h.figures} />
        <PricingTeaser t={t} />
        <Questions text={h.questions} faqs={faqs} />
        <FinalCta text={h.final} startHref={href} startLabel={startLabel} sub={signupOpen ? t.trialNote : t.waitlist.sub} />
      </main>
      <SiteFooter t={t} />
    </div>
  )
}
