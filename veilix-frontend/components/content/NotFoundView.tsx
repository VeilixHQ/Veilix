'use client'
import { StatusShell, StatusBlock } from '@/components/content/StatusShell'
import { ButtonLink } from '@/components/ui'
import { useLang } from '@/hooks/useLang'
import { localizedHref } from '@/lib/i18n-routes'

const TEXTS = {
  fr: {
    title: 'Page introuvable',
    text: 'Cette page n’existe pas ou a été déplacée. L’adresse est peut-être incomplète.',
    home: 'Retour à l’accueil',
    faq: 'Questions fréquentes',
  },
  en: {
    title: 'Page not found',
    text: 'This page does not exist or has moved. The address may be incomplete.',
    home: 'Back to home',
    faq: 'Frequently asked questions',
  },
}

export function NotFoundView() {
  const [lang, setLang] = useLang()
  const text = TEXTS[lang]
  return (
    <StatusShell lang={lang} setLang={setLang}>
      <StatusBlock
        title={text.title}
        actions={
          <>
            <ButtonLink href={localizedHref('/', lang)} size="lg">{text.home}</ButtonLink>
            <ButtonLink href={localizedHref('/faq', lang)} size="lg" variant="ghost" motion="none">{text.faq}</ButtonLink>
          </>
        }
      >
        <p>{text.text}</p>
      </StatusBlock>
    </StatusShell>
  )
}
