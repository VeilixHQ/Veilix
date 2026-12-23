import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = import.meta.dirname
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const target = join(root, '..', 'veilix-frontend', 'public', 'extension')
await mkdir(target, { recursive: true })
await copyFile(join(root, 'dist', `veilix-chrome-${version}.zip`), join(target, 'veilix-chrome.zip'))
console.log(join(target, 'veilix-chrome.zip'))
