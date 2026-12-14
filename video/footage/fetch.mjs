import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, renameSync, rmSync, createWriteStream } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { assetAutorise, controlerEmpreinte, controlerSortie, empreinteFichier, enregistrerSortie } from './integrite.mjs'

const TAILLE_MAX = 500 * 1024 * 1024
const SAUTS_MAX = 5
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const clipsPath = join(root, 'footage/clips.json')
const clips = JSON.parse(readFileSync(clipsPath, 'utf8'))
const outDir = join(root, 'public/footage')
const cacheDir = join(root, 'footage/cache')
const figer = process.argv.includes('--figer')
mkdirSync(outDir, { recursive: true })
mkdirSync(cacheDir, { recursive: true })

function findSource(html, id) {
  const patterns = [
    new RegExp(`https://assets\\.mixkit\\.co/videos/${id}/${id}-1080\\.mp4`),
    new RegExp(`https://assets\\.mixkit\\.co/active_storage/video_items/${id}/\\d+/${id}-video-1080\\.mp4`),
    new RegExp(`https://assets\\.mixkit\\.co/videos/${id}/${id}-720\\.mp4`),
    new RegExp(`https://assets\\.mixkit\\.co/active_storage/video_items/${id}/\\d+/${id}-video-720\\.mp4`),
  ]
  for (const pattern of patterns) {
    const match = html.match(pattern)
    if (match) return match[0].replace(/-720\.mp4$/, '-1080.mp4')
  }
  const tag = html.match(/src="(https:\/\/assets\.mixkit\.co\/[a-z0-9]{20,})"/)
  return tag ? tag[1] : null
}

async function sourceDuClip(clip) {
  const page = await fetch(`https://mixkit.co/free-stock-video/${clip.slug}/`)
  if (!page.ok) throw new Error(`${clip.id} : page introuvable (${page.status})`)
  const html = await page.text()
  if (!html.includes('Stock Video Free License') || html.includes('Stock Video Restricted License')) {
    throw new Error(`${clip.id} : licence gratuite introuvable, clip refusé`)
  }
  const source = findSource(html, clip.id)
  if (!source) throw new Error(`${clip.id} : fichier vidéo introuvable`)
  return source
}

async function telecharger(clip, adresse, destination) {
  let url = adresse
  for (let saut = 0; saut <= SAUTS_MAX; saut++) {
    if (!assetAutorise(url)) throw new Error(`${clip.id} : adresse refusée hors de https://assets.mixkit.co/ (${url})`)
    const reponse = await fetch(url, { redirect: 'manual' })
    if (reponse.status >= 300 && reponse.status < 400) {
      await reponse.body?.cancel()
      const suivante = reponse.headers.get('location')
      if (!suivante) throw new Error(`${clip.id} : redirection sans destination`)
      url = new URL(suivante, url).href
      continue
    }
    if (!reponse.ok || !reponse.body) throw new Error(`${clip.id} : téléchargement impossible (${reponse.status})`)
    const partiel = `${destination}.part`
    rmSync(partiel, { force: true })
    let taille = 0
    const limite = new Transform({
      transform(bloc, _encodage, suite) {
        taille += bloc.length
        if (taille > TAILLE_MAX) suite(new Error(`${clip.id} : fichier de plus de ${TAILLE_MAX} octets refusé`))
        else suite(null, bloc)
      },
    })
    try {
      await pipeline(Readable.fromWeb(reponse.body), limite, createWriteStream(partiel, { flags: 'wx' }))
    } catch (erreur) {
      rmSync(partiel, { force: true })
      throw erreur
    }
    renameSync(partiel, destination)
    return
  }
  throw new Error(`${clip.id} : trop de redirections`)
}

function ecrireClips() {
  const lignes = clips.map(clip => `  { ${Object.entries(clip).map(([cle, valeur]) => `${JSON.stringify(cle)}: ${JSON.stringify(valeur)}`).join(', ')} }`)
  writeFileSync(clipsPath, `[\n${lignes.join(',\n')}\n]\n`)
}

let nonVerifies = 0
for (const clip of clips) {
  const target = join(outDir, `${clip.id}.mp4`)
  const source = join(cacheDir, `${clip.id}.mp4`)
  const trace = join(cacheDir, `${clip.id}.sortie.sha256`)
  if (!existsSync(source)) await telecharger(clip, await sourceDuClip(clip), source)
  const empreinte = await empreinteFichier(source)
  let resultat
  try {
    resultat = controlerEmpreinte(clip, empreinte, { figer })
  } catch (erreur) {
    rmSync(source, { force: true })
    throw erreur
  }
  if (resultat.statut === 'figée') {
    clip.sha256 = resultat.sha256
    ecrireClips()
    console.log(`${clip.id} : empreinte enregistrée dans clips.json`)
  } else if (resultat.statut === 'non vérifiée') {
    nonVerifies += 1
    console.warn(`AVERTISSEMENT ${resultat.avertissement}`)
  }
  if (existsSync(target) && statSync(target).size > 0 && (await controlerSortie(target, trace))) {
    console.log(`${clip.id} déjà présent`)
    continue
  }
  execFileSync('/usr/bin/ffmpeg', ['-v', 'error', '-y', '-protocol_whitelist', 'file', '-i', source, '-an', '-c:v', 'copy', target], { stdio: 'inherit' })
  await enregistrerSortie(target, trace)
  console.log(`${clip.id} prêt`)
}
if (nonVerifies > 0) {
  console.warn(`AVERTISSEMENT ${nonVerifies} clip(s) sans empreinte dans clips.json : regardez-les, puis relancez avec --figer et versionnez clips.json.`)
}
