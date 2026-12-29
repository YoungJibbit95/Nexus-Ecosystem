import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const lab = path.resolve(root, '../NexusAPI/API/nexus-control-plane/lab/cloud-inbox')
const moduleAt = file => import(pathToFileURL(file).href)

async function clientFiles(client) {
  const name = client === 'main' ? 'Main' : 'Mobile'
  const app = path.join(root, 'Nexus ' + name)
  const dep = key => path.join(app, 'node_modules', key)
  const { build } = await moduleAt(dep('vite/dist/node/index.js'))
  const core = path.join(root, 'packages/nexus-core/src')
  const result = await build({
    root: app, configFile: false, publicDir: false, envDir: false, envPrefix: 'NEXUS_SYNTHETIC_LAB_', logLevel: 'error',
    define: { PILOT_CLIENT: JSON.stringify(client) },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: { '@': path.join(app, 'src'), '@nexus/core': core, '@nexus/api': path.join(core, 'api'),
        react: dep('react'), 'react-dom': dep('react-dom') },
    },
    build: { write: false, target: 'esnext', modulePreload: false, cssCodeSplit: false,
      rollupOptions: { input: path.join(here, 'entry.tsx') } },
  })
  const assets = new Map()
  let js = '', style = ''
  for (const file of result.output) {
    if (file.type === 'chunk') {
      if (file.isEntry) js = '/' + file.fileName
      assets.set('/' + file.fileName, { type: 'text/javascript', source: file.code })
    } else if (file.fileName.endsWith('.css')) {
      style += '<link rel="stylesheet" href="/' + file.fileName + '">'
      assets.set('/' + file.fileName, { type: 'text/css', source: file.source })
    }
  }
  if (!js || !style) throw new Error('Unvollständiger Build für ' + name)
  assets.set('/base.css', { type: 'text/css', source: 'body{margin:0;font:16px system-ui;color-scheme:light dark}' })
  assets.set('/', { type: 'text/html; charset=utf-8', source:
    '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="session" content="__SESSION__"><title>Nexus ' + name + ' · Testeingang</title>' +
    '<link rel="stylesheet" href="/base.css">' + style + '</head><body><div id="root">Eingang wird geladen …</div>' +
    '<script type="module" src="' + js + '"></script></body></html>' })
  return assets
}

export async function startLab() {
  const { launchLab } = await moduleAt(path.join(lab, 'server.mjs'))
  const sender = new Map()
  for (const [ext, type] of [['html', 'text/html'], ['css', 'text/css']]) {
    const file = 'sender.' + ext
    sender.set(ext === 'html' ? '/' : '/' + file, { type: type + '; charset=utf-8', source: await readFile(path.join(here, file), 'utf8') })
  }
  const { build } = await moduleAt(path.join(root, 'Nexus Mobile/node_modules/vite/dist/node/index.js'))
  const bundle = await build({
    root: here, configFile: false, publicDir: false, envDir: false, envPrefix: 'NEXUS_SYNTHETIC_LAB_', logLevel: 'error',
    build: { write: false, target: 'esnext', rollupOptions: { input: path.join(here, 'sender.js') } },
  })
  sender.set('/sender.js', { type: 'text/javascript', source: bundle.output.find(file => file.isEntry).code })
  const main = await clientFiles('main')
  const mobile = await clientFiles('mobile')
  return launchLab({ main, mobile, sender })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { urls, close, inbox } = await startLab()
  console.error('Nexus · Nur Testdaten, im privaten Fenster öffnen. Beenden mit Strg+C.')
  console.error('Testauftrag', urls.sender, '\nMain', urls.main, '\nMobile', urls.mobile)
  if (process.argv.includes('--stdio')) {
    const { serveStdio } = await moduleAt(path.join(lab, 'tools.mjs'))
    try { await serveStdio(inbox, process.stdin, process.stdout) }
    finally { close() }
  }
}
