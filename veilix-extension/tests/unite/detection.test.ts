import assert from 'node:assert/strict'
import { test } from 'node:test'
import { looksLikeEmail, type FieldHints } from '../../src/content/detect.ts'

const hints = (extra: Partial<FieldHints>): FieldHints => ({ type: 'text', autocomplete: '', inputmode: '', names: [], labels: [], multiple: false, ...extra })

test('champs reconnus', () => {
  for (const extra of [
    { type: 'email' },
    { autocomplete: 'section-a shipping email' },
    { inputmode: 'email' },
    { names: ['userEmail'] },
    { names: ['e-mail'] },
    { names: ['user_mail'] },
    { labels: ['Adresse e-mail'] },
    { labels: ['Courriel *'] },
    { labels: ['Correo electrónico'] },
    { names: ['login'], labels: ['E-mail ou identifiant'] },
    { names: ['nom@exemple.fr'] },
  ]) assert.equal(looksLikeEmail(hints(extra)), true, JSON.stringify(extra))
})

test('champs laissés de côté', () => {
  for (const extra of [
    { type: 'password', names: ['email'] },
    { type: 'search', names: ['email'] },
    { type: 'hidden', names: ['email'] },
    { type: 'tel', autocomplete: 'email' },
    { type: 'email', multiple: true },
    { names: ['prenom'], labels: ['Prénom'] },
    { names: ['emailSubject'] },
    { labels: ['Objet de l’e-mail'] },
    { labels: ['Code reçu par e-mail'] },
    { names: ['search-email'] },
    { names: ['mailing_address'] },
    { names: ['username'], autocomplete: 'username' },
    { autocomplete: 'one-time-code', inputmode: 'email' },
    { labels: ['En cochant cette case vous acceptez de recevoir nos offres par e-mail et celles de nos partenaires chaque semaine'] },
  ]) assert.equal(looksLikeEmail(hints(extra)), false, JSON.stringify(extra))
})
