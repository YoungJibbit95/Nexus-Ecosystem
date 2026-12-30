import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Separate from the native host trust list. Only include the pinned local
// prototype asset on explicit request, without extending script-src.
// Worker -> source Wasm. Keep each complete build pinned independently.
const builds = new Map([
  // Windows developer workspace
  ['dcfb2ca707971f9c2b701873d892b033043fefb3862dee6bc966870e61a4e96f', '65e66d8e088ed0d7b0c8c6b39b49da8c28a3c14d78e2601accc054007b79a8ae'],
  // Windows hosted runner, actions/runs/52741876378
  ['5b7d30bb4d81e9881e9f15257562b7c375a564025bfc5807743c1377ee37bd14', 'b824e29d01c4846193394b41fc727964ad9b364467885b3e39015935bedb181c'],
])
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

export function verifyPreviewBuild(source, wasm) {
  const hash = digest(source)
  if (builds.get(hash) !== digest(wasm)) throw Error('Cerebri preview worker mismatch')
  return hash
}

export function cerebriPreview() {
  if (process.env.NEXUS_CEREBRI_PREVIEW !== '1') return false
  const source = readFileSync(new URL('./.cache/target/preview.mjs', import.meta.url))
  const wasm = readFileSync(new URL('./.cache/target/wasm32-unknown-unknown/release/nexus_cerebri_preview.wasm', import.meta.url))
  const expected = verifyPreviewBuild(source, wasm)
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
