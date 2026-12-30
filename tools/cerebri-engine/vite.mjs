import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Separate from the native host trust list. Only include the pinned local
// prototype asset on explicit request, without extending script-src.
const expected = 'dcfb2ca707971f9c2b701873d892b033043fefb3862dee6bc966870e61a4e96f'
export function cerebriPreview() {
  if (process.env.NEXUS_CEREBRI_PREVIEW !== '1') return false
  const source = readFileSync(new URL('./.cache/target/preview.mjs', import.meta.url))
  if (createHash('sha256').update(source).digest('hex') !== expected) throw Error('Cerebri preview worker mismatch')
  const fileName = 'cerebri-' + expected.slice(0, 16) + '.js'
  return {
    name: 'cerebri-local-preview',
    config() { return { define: { __NEXUS_PREVIEW_WORKER__: JSON.stringify(fileName) } } },
    configureServer(server) {
      server.middlewares.use('/' + fileName, (_request, response) => {
        response.setHeader('Content-Type', 'text/javascript')
        response.end(source)
      })
    },
    generateBundle() { this.emitFile({ type: 'asset', fileName, source }) },
  }
}
