const ENDS = ['pointerup', 'pointercancel', 'blur'] as const

let pressed = false
let waiting: (() => void)[] = []

function lift(): void {
  pressed = false
  const ready = waiting
  waiting = []
  setTimeout(() => { for (const resume of ready) resume() })
}

addEventListener('pointerdown', () => { pressed = true }, true)
for (const type of ENDS) addEventListener(type, lift, true)

export function released(): Promise<void> {
  return pressed ? new Promise(resolve => { waiting.push(resolve) }) : Promise.resolve()
}
