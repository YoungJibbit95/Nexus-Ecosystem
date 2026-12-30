import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const source = '8458196e788d852909f94091c3f524fa2e89bbde'
const git = (...args) => execFileSync('git', ['-C', '../../../Nexus Cerebri Project', ...args], {encoding:'utf8'}).trim()
const inputs = ['--', 'Cargo.toml', '.cargo', 'crates']
if (git('rev-parse', 'HEAD') !== source || git('-c', 'core.safecrlf=false', 'diff', '--name-only', 'HEAD', ...inputs)
    || git('ls-files', '--others', '--exclude-standard', ...inputs)) {
  throw Error('Expected unmodified Cerebri sources at ' + source)
}
execFileSync('cargo', ['+1.97.0','build','--locked','--target-dir','.cache/target','--release','--target','wasm32-unknown-unknown'], {stdio:'inherit'})
const wasm = '.cache/target/wasm32-unknown-unknown/release/nexus_cerebri_preview.wasm'
if (WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(wasm))).length) throw Error('Unexpected host import')
// Static translation keeps the existing script-src policy on the renderer and worker.
execFileSync(process.execPath, ['node_modules/binaryen/bin/wasm2js', wasm, '--all-features', '-O2', '-o', '.cache/target/compiled.mjs'], {stdio:'inherit'})
const worker = ['.cache/target/compiled.mjs','worker.mjs'].map(file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).join('\n')
writeFileSync('.cache/target/preview.mjs', worker)
console.log('Preview worker SHA-256', createHash('sha256').update(worker).digest('hex'))
