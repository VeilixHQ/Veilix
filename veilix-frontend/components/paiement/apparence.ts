import type { Appearance } from '@stripe/stripe-js'

function lecteur() {
  const styles = getComputedStyle(document.documentElement)
  return (nom: string) => styles.getPropertyValue(nom).trim()
}

function policeSysteme(pile: string) {
  return pile.split(',').map(police => police.trim()).filter(police => police && !/instrument/i.test(police)).join(', ')
}

export function apparenceStripe(): Appearance {
  const jeton = lecteur()
  const anneau = jeton('--field-ring')
  return {
    theme: 'stripe',
    disableAnimations: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    labels: 'above',
    variables: {
      colorPrimary: jeton('--ink'),
      colorBackground: jeton('--surface'),
      colorText: jeton('--ink'),
      colorTextSecondary: jeton('--ink-2'),
      colorTextPlaceholder: jeton('--ink-3'),
      colorDanger: jeton('--err'),
      colorSuccess: jeton('--ok'),
      colorWarning: jeton('--warn'),
      colorIconTab: jeton('--ink-2'),
      colorIconTabSelected: jeton('--ink'),
      fontFamily: policeSysteme(jeton('--font-sans')),
      fontSizeBase: jeton('--t-md'),
      fontSizeSm: jeton('--t-sm'),
      fontWeightNormal: '400',
      fontWeightMedium: '500',
      borderRadius: jeton('--r-md'),
      focusBoxShadow: anneau,
      focusOutline: 'none',
      spacingUnit: jeton('--s-1'),
      gridRowSpacing: jeton('--s-4'),
      gridColumnSpacing: jeton('--s-3'),
    },
    rules: {
      '.Label': { color: jeton('--ink'), fontSize: jeton('--t-sm'), fontWeight: '500' },
      '.Input': { border: `1px solid ${jeton('--line-input')}`, boxShadow: 'none', padding: '14px' },
      '.Input:hover': { borderColor: jeton('--ink-2') },
      '.Input:focus': { borderColor: jeton('--ink'), boxShadow: anneau },
      '.Input--invalid': { borderColor: jeton('--err'), boxShadow: 'none' },
      '.Error': { color: jeton('--err'), fontSize: jeton('--t-xs') },
      '.Tab': { border: `1px solid ${jeton('--line')}`, boxShadow: 'none' },
      '.Tab:hover': { borderColor: jeton('--line-strong'), color: jeton('--ink') },
      '.Tab--selected': { borderColor: jeton('--ink'), boxShadow: `0 0 0 1px ${jeton('--ink')}` },
      '.Tab:focus': { boxShadow: anneau },
    },
  }
}
