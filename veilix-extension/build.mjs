import { chmod, cp, mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join, relative } from 'node:path'
import { build, transform } from 'esbuild'

const root = import.meta.dirname
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const test = process.argv.includes('--test')
const staging = process.argv.includes('--staging')
const prefix = test ? 'test-' : staging ? 'staging-' : ''
const [api, site] = test
  ? [process.env.VEILIX_API_URL ?? 'http://127.0.0.1:8791', process.env.VEILIX_SITE_URL ?? 'http://localhost:8792']
  : staging ? ['https://staging.veilix.fr/api', 'https://staging.veilix.fr'] : ['https://api.veilix.fr', 'https://veilix.fr']
const aliasDomain = staging ? 'alias.staging.veilix.fr' : 'alias.veilix.fr'
const pattern = url => `${url.replace(/:\d+$/, '')}/*`
const sitePattern = path => `${site.replace(/:\d+$/, '')}${path}`

function manifest(target) {
  const suggested = keys => ({ default: keys })
  return {
    manifest_version: 3,
    name: staging ? 'Veilix (staging)' : '__MSG_nom__',
    short_name: 'Veilix',
    description: '__MSG_description__',
    version,
    default_locale: 'en',
    homepage_url: 'https://veilix.fr',
    icons: { 16: 'icones/16.png', 32: 'icones/32.png', 48: 'icones/48.png', 128: 'icones/128.png' },
    action: { default_popup: 'popup.html', default_title: 'Veilix', default_icon: { 16: 'icones/16.png', 32: 'icones/32.png', 48: 'icones/48.png' } },
    options_ui: { page: 'options.html', open_in_tab: true },
    background: target === 'firefox' ? { scripts: ['background.js'] } : { service_worker: 'background.js' },
    permissions: ['storage', 'activeTab', 'alarms'],
    optional_permissions: ['notifications'],
    host_permissions: [pattern(api)],
    content_scripts: [
      { matches: ['https://*/*', 'http://*/*'], exclude_matches: test ? [sitePattern('/extension*')] : [sitePattern('/*'), 'https://veilix.fr/*', 'https://api.veilix.fr/*'].filter((match, rank, all) => all.indexOf(match) === rank), js: ['content.js'], run_at: 'document_idle' },
      { matches: [sitePattern('/extension'), sitePattern('/extension?*'), sitePattern('/extension/connexion*')], js: ['connexion.js'], run_at: 'document_idle' },
    ],
    commands: {
      '_execute_action': { suggested_key: suggested('Alt+Shift+V'), description: '__MSG_ouvrir__' },
      'nouvel-alias': { suggested_key: suggested('Alt+Shift+M'), description: '__MSG_nouvel__' },
      'alias-existants': { suggested_key: suggested('Alt+Shift+E'), description: '__MSG_existants__' },
      'copier-alias-recent': { suggested_key: suggested('Alt+Shift+L'), description: '__MSG_copier__' },
    },
    content_security_policy: { extension_pages: `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self' ${new URL(api).origin}; base-uri 'none'; form-action 'none'; frame-ancestors http://*:* https://*:*` },
    web_accessible_resources: [{ resources: ['cadre.html'], matches: ['https://*/*', 'http://*/*'], ...(target === 'firefox' ? {} : { use_dynamic_url: true }) }],
    ...(target === 'firefox'
      ? { browser_specific_settings: { gecko: { id: staging ? 'extension-staging@veilix.fr' : 'extension@veilix.fr', strict_min_version: '140.0', data_collection_permissions: { required: ['authenticationInfo', 'browsingActivity'] } } } }
      : { minimum_chrome_version: '120', incognito: 'split' }),
  }
}

const styles = async (...names) => (await Promise.all(names.map(name => readFile(join(root, 'src', name), 'utf8')))).join('\n')
const minify = async css => (await transform(css, { loader: 'css', minify: true })).code

const DATE = new Date('2026-01-01T00:00:00Z')

async function assemble(target) {
  const out = join(root, 'dist', `${prefix}${target}`)
  await rm(out, { recursive: true, force: true })
  await mkdir(join(out, 'polices'), { recursive: true })
  await build({
    entryPoints: {
      background: join(root, 'src/background/index.ts'),
      content: join(root, 'src/content/index.ts'),
      connexion: join(root, 'src/connexion/index.ts'),
      popup: join(root, 'src/popup/popup.ts'),
      cadre: join(root, 'src/cadre/index.ts'),
    },
    outdir: out,
    bundle: true,
    format: 'iife',
    target: target === 'firefox' ? 'firefox140' : 'chrome120',
    charset: 'utf8',
    minifySyntax: true,
    define: {
      __API_URL__: JSON.stringify(api),
      __SITE_URL__: JSON.stringify(site),
      __ALIAS_DOMAIN__: JSON.stringify(aliasDomain),
      __SHADOW__: JSON.stringify(test ? 'open' : 'closed'),
      __PAGE_CSS__: JSON.stringify(await minify(await styles('styles/jetons.css', 'styles/commun.css', 'styles/page.css'))),
    },
  })
  const windowStyles = ['styles/polices.css', 'styles/jetons.css', 'styles/commun.css', 'styles/fenetre.css']
  await writeFile(join(out, 'popup.css'), await minify(await styles(...windowStyles, 'popup/popup.css')))
  await writeFile(join(out, 'cadre.css'), await minify(await styles('styles/polices.css', 'styles/jetons.css', 'styles/commun.css', 'styles/cadre.css')))
  await cp(join(root, 'src/cadre/cadre.html'), join(out, 'cadre.html'))
  await cp(join(root, 'src/popup/popup.html'), join(out, 'popup.html'))
  await cp(join(root, 'src/popup/options.html'), join(out, 'options.html'))
  await cp(join(root, 'src/_locales'), join(out, '_locales'), { recursive: true })
  await cp(join(root, 'icones'), join(out, 'icones'), { recursive: true })
  await cp(join(root, 'node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2'), join(out, 'polices/instrument-sans.woff2'))
  await cp(join(root, 'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2'), join(out, 'polices/plex-mono.woff2'))
  await cp(join(root, '..', 'LICENSE'), join(out, 'LICENSE'))
  await writeFile(join(out, 'manifest.json'), `${JSON.stringify(manifest(target), null, 2)}\n`)
  if (!test) {
    const archive = join(root, 'dist', `veilix-${prefix}${target}-${version}.zip`)
    await rm(archive, { force: true })
    const files = (await readdir(out, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => relative(out, join(entry.parentPath, entry.name))).sort()
    for (const file of files) {
      await utimes(join(out, file), DATE, DATE)
      await chmod(join(out, file), 0o644)
    }
    execFileSync('zip', ['-qX', archive, ...files], { cwd: out, env: { ...process.env, TZ: 'UTC' } })
  }
  return out
}

for (const target of ['chrome', 'firefox']) console.log(await assemble(target))
