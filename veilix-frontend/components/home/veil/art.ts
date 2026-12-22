export type MailText = { sender: string; aliasLabel: string; alias: string; realLabel: string; real: string }

type Paint = CanvasRenderingContext2D

const MARK = [
  '91,14.06 68.8,15.23 44.84,62.37 44.45,46.4 9,33.35 9.39,39.97 10.75,47.76 12.9,54.19 16.6,61.39 22.05,68.8 29.06,76 38.61,83.6 43.28,86.71 44.25,86.71 64.12,68.99',
  '44.84,42.7 44.64,20.88 39.58,13.09 23.8,14.45 16.4,16.4 9,19.71 9.19,30.81',
]

const SHEET_W = 1560
const SHEET_H = 1008
const BORDER = 34

function sheet(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const paint = canvas.getContext('2d')
  if (!paint) throw new Error('canvas')
  return { canvas, paint }
}

function mark(paint: Paint, x: number, y: number, size: number) {
  paint.save()
  paint.translate(x, y)
  paint.scale(size / 84, size / 84)
  paint.translate(-8, -12.5)
  for (const shape of MARK) {
    paint.beginPath()
    for (const point of shape.split(' ')) {
      const [a, b] = point.split(',').map(Number)
      paint.lineTo(a, b)
    }
    paint.closePath()
    paint.fill()
  }
  paint.restore()
}

function envelope(sender: string, label: string, address: string, ink: string, color: (name: string) => string, sans: string, mono: string) {
  const { canvas, paint } = sheet(SHEET_W, SHEET_H)
  paint.fillStyle = color('--surface')
  paint.fillRect(0, 0, SHEET_W, SHEET_H)
  paint.save()
  paint.beginPath()
  paint.rect(0, 0, SHEET_W, SHEET_H)
  paint.rect(BORDER, BORDER, SHEET_W - 2 * BORDER, SHEET_H - 2 * BORDER)
  paint.clip('evenodd')
  for (let i = -20; i < 40; i++) {
    const x = i * 74
    paint.fillStyle = color(i % 2 ? '--veil-7' : '--link')
    paint.beginPath()
    paint.moveTo(x, SHEET_H)
    paint.lineTo(x + 38, SHEET_H)
    paint.lineTo(x + 598, 0)
    paint.lineTo(x + 560, 0)
    paint.fill()
  }
  paint.restore()
  paint.fillStyle = color('--ink-2')
  paint.font = `500 80px ${sans}`
  paint.fillText(sender, 110, 186)
  paint.fillStyle = color('--veil-3')
  paint.beginPath()
  paint.roundRect(1236, 96, 214, 250, 18)
  paint.fill()
  paint.fillStyle = color('--ink')
  mark(paint, 1281, 162, 124)
  paint.strokeStyle = color('--ink-3')
  paint.lineWidth = 5
  for (let i = 0; i < 4; i++) {
    paint.beginPath()
    for (let x = 960; x <= 1216; x += 4) paint.lineTo(x, 170 + i * 34 + Math.sin(x / 26) * 9)
    paint.stroke()
  }
  paint.fillStyle = color('--ink-2')
  paint.font = `500 80px ${sans}`
  paint.fillText(label, 110, 540)
  const at = address.indexOf('@')
  paint.fillStyle = color(ink)
  paint.font = `500 132px ${mono}`
  paint.fillText(address.slice(0, at), 104, 706)
  paint.fillText(address.slice(at), 104, 864)
  return canvas
}

export async function drawArt(text: MailText, crest: { x: number; y: number; size: number; stretch: number }) {
  const style = getComputedStyle(document.documentElement)
  const color = (name: string) => style.getPropertyValue(name).trim()
  const sans = style.getPropertyValue('--font-sans').trim() || 'sans-serif'
  const mono = style.getPropertyValue('--font-mono').trim() || 'monospace'
  await Promise.race([
    Promise.allSettled([document.fonts.load(`500 40px ${sans}`), document.fonts.load(`500 40px ${mono}`)]),
    new Promise(resolve => setTimeout(resolve, 3000)),
  ])
  const relief = sheet(1024, 1024)
  relief.paint.fillStyle = 'black'
  relief.paint.fillRect(0, 0, 1024, 1024)
  relief.paint.fillStyle = 'white'
  relief.paint.setTransform(1, 0, 0, crest.stretch, 0, 0)
  mark(relief.paint, crest.x, crest.y, crest.size)
  return [
    envelope(text.sender, text.aliasLabel, text.alias, '--link', color, sans, mono),
    envelope(text.sender, text.realLabel, text.real, '--ink', color, sans, mono),
    relief.canvas,
  ]
}
