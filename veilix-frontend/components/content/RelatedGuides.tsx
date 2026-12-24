import Link from 'next/link'
import { localizedHref } from '@/lib/i18n-routes'
import type { Lang } from '@/lib/translations'

const TITLE: Record<Lang, string> = { fr: 'À lire aussi', en: 'Read next' }

const GUIDES: ReadonlyArray<{ path: string } & Record<Lang, string>> = [
  { path: '/alias-email-anonyme', fr: 'Alias email anonyme\u00a0: le guide complet', en: 'Anonymous email alias: the complete guide' },
  { path: '/email-jetable', fr: 'Email jetable ou alias\u00a0: lequel choisir', en: 'Disposable email or alias: which to choose' },
  { path: '/temp-mail', fr: 'Temp mail\u00a0: les services gratuits comparés', en: 'Temp mail: free services compared' },
  { path: '/adresse-mail-piratee', fr: 'Adresse mail piratée\u00a0: vérifier et réagir', en: 'Hacked email address: how to check and react' },
  { path: '/mot-de-passe-compromis', fr: 'Mot de passe compromis\u00a0: le tester sans le transmettre', en: 'Compromised password: test it without sending it' },
  { path: '/comparatif/meilleurs-alias-email', fr: 'Comparatif des services d’alias email', en: 'Comparison of email alias services' },
  { path: '/comparatif/alternative-simplelogin', fr: 'Alternative à SimpleLogin\u00a0: ce que Veilix fait en plus et en moins', en: 'SimpleLogin alternative: what Veilix does better and worse' },
]

export function RelatedGuides({ current, lang }: { current: string; lang: Lang }) {
  const here = localizedHref(current, lang)
  const guides = GUIDES.map(guide => ({ href: localizedHref(guide.path, lang), label: guide[lang] })).filter(guide => guide.href !== here)
  return (
    <nav aria-labelledby="a-lire-aussi">
      <h2 id="a-lire-aussi">{TITLE[lang]}</h2>
      <ul>
        {guides.map(guide => <li key={guide.href}><Link href={guide.href}>{guide.label}</Link></li>)}
      </ul>
    </nav>
  )
}
