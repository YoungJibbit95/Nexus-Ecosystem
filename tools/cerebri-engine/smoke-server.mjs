import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { cerebriPreview } from './vite.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))

export async function start(mobile, fixture, name = 'agenda') {
  process.env.NEXUS_CEREBRI_PREVIEW = '1'
  const entry = `/__cerebri_${name}.js`
  const wrapper = name === 'agenda' ? (mobile ? 'nx-organizer' : 'nx-agenda-workspace') : ''
  const client = path.join(root, mobile ? 'Nexus Mobile' : 'Nexus Main')
  const require = createRequire(path.join(client, 'package.json'))
  const { createServer } = await import(pathToFileURL(require.resolve('vite')))
  const { default: react } = await import(pathToFileURL(require.resolve('@vitejs/plugin-react')))
  const server = await createServer({
    root: client, configFile: false, envDir: false, publicDir: false, appType: 'custom', logLevel: 'error',
    cacheDir: path.join(client, `node_modules/.vite-cerebri-${name}`),
    plugins: [react(), cerebriPreview(), {
      name: `${name}-smoke`,
      resolveId(id) { if (id === entry) return entry },
      load(id) { if (id === entry) return fixture(mobile) },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url?.split('?')[0] !== '/') return next()
          res.setHeader('content-type', 'text/html; charset=utf-8')
          res.setHeader('content-security-policy', "script-src 'self'; worker-src 'self'; connect-src 'self'")
          res.end(`<!doctype html><html lang="de"><meta name="viewport" content="width=device-width, initial-scale=1">
            <style>body{margin:0;background:#172033;color:white;font:14px system-ui}#root.nx-agenda-workspace{max-width:490px}</style>
            <div id="root" class="${wrapper}"></div>
            <script type="module" src="${entry}"></script></html>`)
        })
      },
    }],
    resolve: { dedupe: ['react', 'react-dom'], alias: {
      '@nexus/core': path.join(root, 'packages/nexus-core/src'),
      '@nexus/api': path.join(root, 'packages/nexus-core/src/api'),
    } },
    optimizeDeps: { entries: [], include: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [root] } },
  })
  return server
}
