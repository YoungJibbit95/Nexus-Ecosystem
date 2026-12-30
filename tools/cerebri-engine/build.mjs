import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const source = '8458196e788d852909f94091c3f524fa2e89bbde'
const git = (...args) => execFileSync('git', ['-C', '../../../Nexus Cerebri Project', ...args], {encoding:'utf8'}).trim()
const inputs = ['--', 'Cargo.toml', '.cargo', 'crates']
if (git('rev-parse', 'HEAD') !== source || git('-c', 'core.safecrlf=false', 'diff', '--name-only', 'HEAD', ...inputs)
    || git('ls-files', '--others', '--exclude-standard', ...inputs)) {
  throw Error('Expected unmodified Cerebri sources at ' + source)
}
// Rust includes panic locations in the data section even with symbols stripped.
// Normalize all build roots before hashing the worker or sharing it with a client.
const toolchain = execFileSync('rustc', ['+1.97.0', '--print', 'sysroot'], {encoding:'utf8'}).trim()
const paths = [
  [resolve('../../../Nexus Cerebri Project'), '/cerebri'],
  [process.cwd(), '/preview'],
  [resolve(process.env.CARGO_HOME || resolve(homedir(), '.cargo')), '/cargo'],
  [toolchain, '/rust'],
]
const flags = paths.map(([from,to]) => '--remap-path-prefix=' + from + '=' + to)
execFileSync('cargo', ['+1.97.0','build','--locked','--target-dir','.cache/target','--release','--target','wasm32-unknown-unknown'], {
  stdio:'inherit', env:{...process.env, CARGO_ENCODED_RUSTFLAGS:flags.join('\x1f')},
})
const wasm = '.cache/target/wasm32-unknown-unknown/release/nexus_cerebri_preview.wasm'
const binary = readFileSync(wasm)
if (paths.some(([from]) => binary.includes(from)) || binary.includes(homedir())) throw Error('Unmapped build path')
if (WebAssembly.Module.imports(new WebAssembly.Module(binary)).length) throw Error('Unexpected host import')
console.log('Preview Wasm SHA-256', createHash('sha256').update(binary).digest('hex'))
// Static translation keeps the existing script-src policy on the renderer and worker.
execFileSync(process.execPath, ['node_modules/binaryen/bin/wasm2js', wasm, '--all-features', '-O2', '-o', '.cache/target/compiled.mjs'], {stdio:'inherit'})
const worker = ['.cache/target/compiled.mjs','worker.mjs'].map(file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).join('\n')
writeFileSync('.cache/target/preview.mjs', worker)
console.log('Preview worker SHA-256', createHash('sha256').update(worker).digest('hex'))
