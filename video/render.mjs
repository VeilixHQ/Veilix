import { execFileSync } from 'node:child_process'
import { mkdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { bundle } from '@remotion/bundler'
import { renderMedia, renderStill, selectComposition } from '@remotion/renderer'

const BROWSER = process.env.REMOTION_BROWSER || '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'
const OUT = path.resolve('out')
const args = process.argv.slice(2)
const mode = args.includes('--stills') ? 'stills' : 'films'
const only = args.find(a => a.startsWith('--only='))?.slice(7)
const langs = (args.find(a => a.startsWith('--lang='))?.slice(7) || 'fr').split(',')
const formats = (args.find(a => a.startsWith('--formats='))?.slice(10) || 'carre,vertical').split(',')
const films = ['creer-un-alias', 'couper-un-alias', 'repondre-depuis-alias', 'alerte-de-fuite'].filter(id => !only || only.split(',').includes(id))

const POSTER = { 'creer-un-alias': 330, 'couper-un-alias': 120, 'repondre-depuis-alias': 215, 'alerte-de-fuite': 125 }

mkdirSync(OUT, { recursive: true })
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts') })

for (const film of films) {
  for (const format of formats) {
    for (const lang of langs) {
      const id = `${film}-${format}`
      const inputProps = { lang }
      const composition = await selectComposition({ serveUrl, id, inputProps, browserExecutable: BROWSER })
      const base = path.join(OUT, `${film}-${format}-${lang}`)
      if (mode === 'stills') {
        const step = Math.max(1, Math.floor(composition.durationInFrames / 10))
        for (let frame = 0; frame < composition.durationInFrames; frame += step) {
          await renderStill({ serveUrl, composition, inputProps, frame, output: `${base}-f${String(frame).padStart(3, '0')}.png`, browserExecutable: BROWSER, scale: 0.5 })
        }
        console.log(`Planche : ${id} (${lang})`)
        continue
      }
      await renderStill({ serveUrl, composition, inputProps, frame: POSTER[film], output: `${base}.jpg`, imageFormat: 'jpeg', jpegQuality: 86, browserExecutable: BROWSER })
      await renderMedia({ serveUrl, composition, inputProps, codec: 'h264', crf: 26, pixelFormat: 'yuv420p', outputLocation: `${base}.mp4`, browserExecutable: BROWSER, x264Preset: 'slow' })
      await renderMedia({ serveUrl, composition, inputProps, codec: 'vp9', crf: 38, outputLocation: `${base}.webm`, browserExecutable: BROWSER })
      if (format === 'carre') {
        execFileSync('npx', ['remotion', 'ffmpeg', '-y', '-loglevel', 'error', '-i', `${base}.mp4`, '-vf', 'scale=720:-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', '28', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', `${base}-web.mp4`])
        execFileSync('npx', ['remotion', 'ffmpeg', '-y', '-loglevel', 'error', '-i', `${base}.mp4`, '-vf', 'scale=720:-2', '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '40', '-row-mt', '1', '-an', `${base}-web.webm`])
        execFileSync('npx', ['remotion', 'ffmpeg', '-y', '-loglevel', 'error', '-i', `${base}.jpg`, '-vf', 'scale=720:-2', '-q:v', '4', `${base}-web.jpg`])
      }
      const kb = file => Math.round(statSync(file).size / 1024)
      console.log(`${id} (${lang}) : mp4 ${kb(`${base}.mp4`)} Ko, webm ${kb(`${base}.webm`)} Ko`)
    }
  }
}
