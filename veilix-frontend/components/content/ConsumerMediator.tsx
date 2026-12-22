import type { Lang } from '@/lib/translations'

const TEXT: Record<Lang, { intro: string; phone: string; site: string; email: string; newTab: string }> = {
  fr: {
    intro: 'Conformément aux dispositions du Code de la consommation concernant «\u00a0le processus de médiation des litiges de la consommation\u00a0», après nous avoir sollicités et à défaut de réponse vous satisfaisant, vous avez la possibilité de recourir gratuitement à une procédure de médiation de la consommation auprès de\u00a0:',
    phone: 'Tél.\u00a0:',
    site: 'Site internet\u00a0:',
    email: 'E-mail\u00a0:',
    newTab: 'nouvel onglet',
  },
  en: {
    intro: 'In accordance with the provisions of the French Consumer Code on the mediation of consumer disputes, once you have contacted us and if our reply does not satisfy you, you may use a consumer mediation procedure free of charge with:',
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
      <p>{t.intro}</p>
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
