import conditions from '@/app/conditions-utilisation/conditions.json'
import type { Lang } from '@/lib/translations'

const TEXT: Record<Lang, { phone: string; site: string; email: string; newTab: string }> = {
  fr: {
    phone: 'Tél.\u00a0:',
    site: 'Site internet\u00a0:',
    email: 'E-mail\u00a0:',
    newTab: 'nouvel onglet',
  },
  en: {
    phone: 'Phone:',
    site: 'Website:',
    email: 'Email:',
    newTab: 'new tab',
  },
}

export function ConsumerMediator({ lang }: { lang: Lang }) {
  const t = TEXT[lang]
  return (
    <div className="doc-body">
      <p>{conditions[lang].mediation}</p>
      <p>
        <strong>CM2C</strong><br />
        49 rue de Ponthieu<br />
        75008 Paris{lang === 'en' && ', France'}
      </p>
      <p>
        {t.phone} <a href="tel:+33189470014" className="ui-link">01 89 47 00 14</a><br />
        {t.site} <a href="https://www.cm2c.net/declarer-un-litige.php" target="_blank" rel="noopener noreferrer" className="ui-link">cm2c.net/declarer-un-litige<span className="sr-only"> ({t.newTab})</span></a><br />
        {t.email} <a href="mailto:litiges@cm2c.net" className="ui-link">litiges@cm2c.net</a>
      </p>
    </div>
  )
}
