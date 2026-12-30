import { createRequire } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const client = path.join(root, 'Nexus Main')
const require = createRequire(path.join(client, 'package.json'))
const { createServer, loadConfigFromFile } = await import(pathToFileURL(require.resolve('vite')))
const { default: react } = await import(pathToFileURL(require.resolve('@vitejs/plugin-react')))
const entry = '/@fs/' + path.join(root, 'tools/browser-smoke/taskInteractionHarness.tsx').replaceAll('\\', '/')
// Share the app's aliases (including remotion/no-react) without starting its dev server.
const app = await loadConfigFromFile({ command: 'serve', mode: 'development' }, path.join(client, 'vite.config.ts'))
if (!app?.config.resolve?.alias) throw new Error('Nexus Main Vite aliases unavailable')
const server = await createServer({
  root: client, configFile: false, appType: 'custom', logLevel: 'error',
  cacheDir: path.join(client, 'node_modules/.vite-task-interaction'),
  plugins: [react(), { name: 'task-interaction-page', configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/__task_interaction')) return next()
      res.setHeader('Content-Type', 'text/html')
      res.end(await server.transformIndexHtml(req.url, `<!doctype html><style>html,body,#root{height:100%;margin:0}body{background:#172033;color:white}</style><div id="root"></div><script type="module" src="${entry}"></script>`))
    })
  } }],
  resolve: app.config.resolve,
  server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [root] } },
  optimizeDeps: { include: ['react', 'react-dom', 'react-dom/client', 'zustand/traditional', 'zustand/middleware', 'use-sync-external-store/shim/with-selector', 'react-dnd', 'react-dnd-html5-backend', 'framer-motion', 'react-markdown', 'remark-gfm', 'lucide-react', 'fast-deep-equal', 'style-to-js'] },
})
const profile = await mkdtemp(path.join(os.tmpdir(), 'nexus-task-interaction-'))
try {
  await server.listen()
  const env = { ...process.env, NEXUS_TASK_INTERACTION_PROFILE: profile, NEXUS_TASK_INTERACTION_URL: `http://127.0.0.1:${server.httpServer.address().port}/__task_interaction` }
  delete env.ELECTRON_RUN_AS_NODE
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [require.resolve('electron/cli.js'), path.join(root, 'tools/browser-smoke/taskInteractionElectron.cjs')], { env, stdio: 'inherit', windowsHide: true })
    child.on('error', reject)
    child.on('exit', resolve)
  })
  if (code !== 0) throw new Error(`Task interaction browser smoke exited ${code}`)
} finally {
  await server.close()
  if (path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('nexus-task-interaction-')) throw new Error('Invalid test profile cleanup path')
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
