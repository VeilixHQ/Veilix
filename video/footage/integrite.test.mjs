import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assetAutorise, controlerEmpreinte, controlerSortie, empreinteFichier, enregistrerSortie } from './integrite.mjs'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)

test('seuls les fichiers de assets.mixkit.co en HTTPS sont autorisés', () => {
  assert.equal(assetAutorise('https://assets.mixkit.co/videos/1/1-1080.mp4'), true)
  assert.equal(assetAutorise('http://assets.mixkit.co/videos/1/1-1080.mp4'), false)
  assert.equal(assetAutorise('https://assets.mixkit.co.exemple.invalid/x.mp4'), false)
  assert.equal(assetAutorise('https://exemple.invalid/x.mp4'), false)
  assert.equal(assetAutorise('https://user@assets.mixkit.co/x.mp4'), false)
  assert.equal(assetAutorise('https://assets.mixkit.co:8443/x.mp4'), false)
  assert.equal(assetAutorise('pas une adresse'), false)
})

test('une empreinte connue identique est acceptée', () => {
  assert.deepEqual(controlerEmpreinte({ id: '1', sha256: A }, A, { figer: false }), { statut: 'conforme' })
})

test('une empreinte connue différente est refusée, même avec --figer', () => {
  assert.throws(() => controlerEmpreinte({ id: '1', sha256: A }, B, { figer: false }), /empreinte/)
  assert.throws(() => controlerEmpreinte({ id: '1', sha256: A }, B, { figer: true }), /empreinte/)
})

test('une empreinte absente est acceptée avec un avertissement', () => {
  const resultat = controlerEmpreinte({ id: '1' }, A, { figer: false })
  assert.equal(resultat.statut, 'non vérifiée')
  assert.match(resultat.avertissement, /--figer/)
})

test('--figer enregistre une empreinte absente', () => {
  assert.deepEqual(controlerEmpreinte({ id: '1' }, A, { figer: true }), { statut: 'figée', sha256: A })
})

test('une empreinte mal formée dans clips.json est refusée', () => {
  assert.throws(() => controlerEmpreinte({ id: '1', sha256: 'abc' }, A, { figer: false }), /mal formée/)
})

test('un fichier produit remplacé ensuite est refusé', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'footage-'))
  try {
    const sortie = join(dossier, '1.mp4')
    const trace = join(dossier, '1.sortie.sha256')
    writeFileSync(sortie, 'video d origine')
    await enregistrerSortie(sortie, trace)
    assert.equal(await controlerSortie(sortie, trace), true)
    writeFileSync(sortie, 'autre video')
    await assert.rejects(controlerSortie(sortie, trace), /modifié/)
  } finally {
    rmSync(dossier, { recursive: true, force: true })
  }
})

test('un fichier produit sans trace n’est pas tenu pour vérifié', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'footage-'))
  try {
    writeFileSync(join(dossier, '1.mp4'), 'video')
    assert.equal(await controlerSortie(join(dossier, '1.mp4'), join(dossier, '1.sortie.sha256')), false)
  } finally {
    rmSync(dossier, { recursive: true, force: true })
  }
})

test('l’empreinte d’un fichier est son SHA-256', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'footage-'))
  try {
    writeFileSync(join(dossier, 'x'), 'abc')
    assert.equal(await empreinteFichier(join(dossier, 'x')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  } finally {
    rmSync(dossier, { recursive: true, force: true })
  }
})
