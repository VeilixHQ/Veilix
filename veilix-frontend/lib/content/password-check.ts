import type { Lang } from '@/lib/translations'

export const PASSWORD_CHECK: Record<Lang, {
  introTitle: string
  introText: string
  label: string
  submit: string
  pending: string
  found: (count: string, times: number) => string
  clean: string
  limited: string
  failed: string
  locale: string
}> = {
  fr: {
    introTitle: 'Vérifier un mot de passe',
    introText: '\u00a0: il ne quitte jamais votre navigateur.',
    label: 'Mot de passe à vérifier',
    submit: 'Vérifier',
    pending: 'Vérification…',
    found: count => `Ce mot de passe apparaît ${count} fois dans des fuites connues. Ne l’utilisez plus, et changez-le partout où vous l’utilisez.`,
    clean: 'Ce mot de passe n’apparaît dans aucune fuite connue de la base Pwned Passwords. Cela ne garantit pas qu’il est solide\u00a0: il doit aussi être long et unique.',
    limited: 'Trop de vérifications depuis votre connexion. Réessayez dans une heure.',
    failed: 'Vérification impossible pour le moment. Réessayez plus tard.',
    locale: 'fr-FR',
  },
  en: {
    introTitle: 'Check a password',
    introText: ': it never leaves your browser.',
    label: 'Password to check',
    submit: 'Check',
    pending: 'Checking…',
    found: (count, times) => `This password appears ${times === 1 ? 'once' : `${count} times`} in known breaches. Stop using it, and change it everywhere you use it.`,
    clean: 'This password does not appear in any known breach in the Pwned Passwords database. That does not guarantee it is strong: it also needs to be long and unique.',
    limited: 'Too many checks from your connection. Try again in an hour.',
    failed: 'The check is not available right now. Try again later.',
    locale: 'en-GB',
  },
}
