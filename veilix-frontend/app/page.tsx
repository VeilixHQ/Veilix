'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { checkAuth } from '@/lib/api'
import { T, Lang } from '@/lib/translations'
import { HOME } from '@/lib/translations-home'
import { startHref } from '@/lib/launch'
import { useSignupOpen } from '@/hooks/useSignupOpen'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { Hero } from '@/components/home/Hero'
import { HowItWorks } from '@/components/home/HowItWorks'
import { Features, Privacy, Story, Figures, Questions, FinalCta } from '@/components/home/Sections'
import '@/components/home/home.css'

const FAQ_TEASER = [0, 2, 4, 7]

export default function Home() {
  const router = useRouter()
  const signupOpen = useSignupOpen()
  const [lang, setLang] = useState<Lang>('fr')
  const t = T[lang]
  const h = HOME[lang]
  const href = startHref(signupOpen)
  const startLabel = signupOpen ? t.cta1 : t.waitlist.cta
  const faqs = FAQ_TEASER.map(i => t.faqs[i]).filter(Boolean)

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
        <Features text={h.features} />
        <Privacy text={h.privacy} />
        <Story text={h.story} />
        <Figures text={h.figures} />
        <Questions text={h.questions} faqs={faqs} />
        <FinalCta text={h.final} startHref={href} startLabel={startLabel} sub={signupOpen ? h.final.sub : t.waitlist.sub} />
      </main>
      <SiteFooter t={t} />
    </div>
  )
}
