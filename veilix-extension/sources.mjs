import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

const root = import.meta.dirname
const repository = join(root, '..')
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const archive = join(root, 'dist', `veilix-sources-${version}.zip`)
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate', 'LICENSE', 'veilix-extension', ':!veilix-extension/docs/captures'], { cwd: repository, encoding: 'utf8' }).trim().split('\n')
await mkdir(join(root, 'dist'), { recursive: true })
await rm(archive, { force: true })
execFileSync('zip', ['-qX', archive, ...files], { cwd: repository })
console.log(archive)
