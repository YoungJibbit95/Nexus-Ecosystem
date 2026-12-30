import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Separate from the native host trust list. Only include the pinned local
// prototype asset on explicit request, without extending script-src.
const expected = 'd4a3362d25069470d0ef8eee93488a9729276b8d626c2dccc243ae820fce5a36'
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
