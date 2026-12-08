import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const clips = JSON.parse(readFileSync(join(root, 'footage/clips.json'), 'utf8'))
const outDir = join(root, 'public/footage')
mkdirSync(outDir, { recursive: true })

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

for (const clip of clips) {
  const target = join(outDir, `${clip.id}.mp4`)
  if (existsSync(target) && statSync(target).size > 0) {
    console.log(`${clip.id} déjà présent`)
    continue
  }
  const page = await fetch(`https://mixkit.co/free-stock-video/${clip.slug}/`)
  if (!page.ok) throw new Error(`${clip.id} : page introuvable (${page.status})`)
  const html = await page.text()
  if (!html.includes('Stock Video Free License') || html.includes('Stock Video Restricted License')) {
    throw new Error(`${clip.id} : licence gratuite introuvable, clip refusé`)
  }
  const source = findSource(html, clip.id)
  if (!source) throw new Error(`${clip.id} : fichier vidéo introuvable`)
  execFileSync('/usr/bin/ffmpeg', ['-v', 'error', '-y', '-i', source, '-an', '-c:v', 'copy', target], { stdio: 'inherit' })
  console.log(`${clip.id} téléchargé`)
}
