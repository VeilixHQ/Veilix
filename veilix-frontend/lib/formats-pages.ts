export const PAGE_FORMATS = {
  fr: {
    status: {
      checked: (time: string) => `Relevé à ${time}.`,
      since: (pct: string, date: string, days: number) => `${pct} de disponibilité depuis le début de la surveillance, le ${date} (${days}\u00a0jour${days > 1 ? 's' : ''}).`,
      bars: (name: string, days: number) => `${name}\u00a0: historique des ${days} derniers jours surveillés`,
      name: (raw: string) => raw,
    },
    beta: {
      dates: (from: string, to: string) => `Du ${from} au ${to}`,
      signupsUntil: (day: string) => `Inscriptions jusqu’au ${day}`,
      offersText: (launch: string) => `${launch ? `Au lancement officiel de Veilix, le ${launch}, ` : 'Au lancement officiel de Veilix, '}vous gardez le Pack de lancement avec 90 jours offerts. Une carte bancaire vous sera demandée à ce moment-là, sans aucun débit pendant ces 90 jours, et vous pouvez résilier avant la fin de l’offre.`,
      launchPublic: (day: string) => `Bêta publique ouverte à tous le ${day}, avec 14 jours d’essai gratuit.`,
      launchOfficial: (day: string) => `Lancement officiel de Veilix le ${day}.`,
      upcomingTitle: (phase: 'private' | 'public', day: string) => `La bêta ${phase === 'private' ? 'privée' : 'publique'} ouvre le ${day}`,
      closedTitle: (phase: 'private' | 'public') => `Les inscriptions à la bêta ${phase === 'private' ? 'privée' : 'publique'} sont closes`,
    },
  },
  en: {
    status: {
      checked: (time: string) => `Checked at ${time}.`,
      since: (pct: string, date: string, days: number) => `${pct} availability since monitoring began on ${date} (${days} day${days > 1 ? 's' : ''}).`,
      bars: (name: string, days: number) => `${name}: history of the last ${days} monitored days`,
      name: (raw: string) => ({ 'Site web': 'Website', 'Application et relais des e-mails': 'App and email relay' } as Record<string, string>)[raw] ?? raw,
    },
    beta: {
      dates: (from: string, to: string) => `From ${from} to ${to}`,
      signupsUntil: (day: string) => `Signups until ${day}`,
      offersText: (launch: string) => `${launch ? `At the official launch of Veilix, on ${launch}, ` : 'At the official launch of Veilix, '}you keep the Launch pack with 90 days free. A bank card will be asked for at that time, with no charge during those 90 days, and you can cancel before the offer ends.`,
      launchPublic: (day: string) => `Public beta open to everyone on ${day}, with a 14-day free trial.`,
      launchOfficial: (day: string) => `Official launch of Veilix on ${day}.`,
      upcomingTitle: (phase: 'private' | 'public', day: string) => `The ${phase === 'private' ? 'private' : 'public'} beta opens on ${day}`,
      closedTitle: (phase: 'private' | 'public') => `Signups for the ${phase === 'private' ? 'private' : 'public'} beta are closed`,
    },
  },
}
