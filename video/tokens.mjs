import { readFileSync, writeFileSync } from 'node:fs'

const css = readFileSync(new URL('../veilix-frontend/app/globals.css', import.meta.url), 'utf8')
const start = css.indexOf(':root {')
const end = css.indexOf('\n}', start)
if (start < 0 || end < 0) throw new Error('Bloc :root introuvable dans globals.css')
writeFileSync(new URL('./src/tokens.css', import.meta.url), css.slice(start, end + 2) + '\n')
console.log('Jetons copiés depuis veilix-frontend/app/globals.css')
