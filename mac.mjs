// Local macOS handoff. No release uploads, provisioning changes or distribution secrets.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const root = import.meta.dirname
const action = process.argv[2] ?? '--help'
const help = [
  'node mac.mjs main     – Main bauen und mit eigenem RC-Profil öffnen',
  'node mac.mjs mobile   – Mobile bauen, iOS synchronisieren und Xcode öffnen',
  'node mac.mjs dmg      – lokales, unsigniertes Test-DMG für diesen Mac',
  'node mac.mjs archive  – iOS-Archiv mit der lokalen Xcode-Konfiguration',
  'Details zur Geräteabnahme in MACBOOK.md',
].join('\n')

function run(cwd, command, ...args) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: false })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(command + ' abgebrochen (' + (result.signal ?? result.status) + ')')
}

function install(folder, binary, scripts = true) {
  const cwd = join(root, folder)
  const marker = join(cwd, 'node_modules', '.nexus-mac-install')
  const digest = createHash('sha256').update([process.version, process.platform, process.arch, scripts].join('/'))
  for (const file of ['package.json', 'package-lock.json']) digest.update(readFileSync(join(cwd, file)))
  const key = digest.digest('hex')
  const bin = join(cwd, 'node_modules', '.bin', binary)
  if (existsSync(marker) && existsSync(bin) && readFileSync(marker, 'utf8') === key) return cwd
  console.log('Installiere ' + folder)
  run(cwd, 'npm', 'ci', '--include=dev', '--no-audit', '--no-fund', ...(scripts ? [] : ['--ignore-scripts']))
  if (!existsSync(bin)) throw new Error('Lokales Werkzeug fehlt nach npm ci – ' + binary)
  writeFileSync(marker, key, { flag: 'wx' })
  return cwd
}

function output() {
  return mkdtempSync(join(homedir(), 'Nexus-RC-'))
}

function dmg() {
  install('tools/release-packager', 'electron-builder', false)
  const temp = mkdtempSync(join(realpathSync(tmpdir()), 'nexus-mac-'))
  const payload = join(temp, 'payload')
  const project = join(temp, 'project')
  const destination = join(output(), 'Main-Test-DMG')
  const target = ['--target', 'mac', '--arch', process.arch]
  const pack = (step, ...args) => run(root, process.execPath, 'tools/installer-payload.mjs', step, '--app', 'Nexus Main', ...args)
  pack('prepare', '--output', payload)
  pack('validate', '--payload', payload)
  pack('package', '--payload', payload, '--project', project, ...target)
  pack('collect', '--directory', join(project, 'release'), '--output', destination, ...target)
  pack('validate-distribution', '--directory', destination, ...target)
  console.log('Nur zur lokalen Prüfung. Unsigniertes Test-DMG in ' + destination)
  run(root, 'open', destination)
}

function start() {
  if (action === '--help') return console.log(help)
  if (process.argv.length !== 3 || !['main', 'mobile', 'dmg', 'archive'].includes(action)) throw new Error(help)
  if (process.platform !== 'darwin') throw new Error('Auf dem Mac ausführen. Siehe MACBOOK.md.')
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 12)) throw new Error('Bitte Node.js 24 verwenden.')
  if (action === 'dmg' && process.env.NEXUS_SIGNING_REQUIRED) throw new Error('Für signierte Releases den geschützten Release-Workflow verwenden.')
  const ios = action === 'mobile' || action === 'archive'
  run(root, 'npm', '--version')
  if (ios) {
    run(root, 'xcodebuild', '-version')
    run(root, 'pod', '--version')
  }
  install('packages/nexus-core', 'tsx')
  if (!ios) {
    const main = install('Nexus Main', 'electron')
    run(main, 'npm', 'run', 'build')
    if (action === 'dmg') return dmg()
    const profile = join(homedir(), 'Library', 'Application Support', 'Nexus-Main-RC-309cff782c8d')
    return run(main, 'npm', 'start', '--', '--user-data-dir=' + profile)
  }
  const mobile = install('Nexus Mobile', 'cap')
  run(mobile, 'npm', 'run', 'cap:build:ios')
  const workspace = join(mobile, 'ios', 'App', 'App.xcworkspace')
  if (action === 'mobile') return run(root, 'open', workspace)
  const archive = join(output(), 'Nexus-Mobile.xcarchive')
  run(mobile, 'xcodebuild', '-workspace', workspace, '-scheme', 'App', '-configuration', 'Release',
    '-destination', 'generic/platform=iOS', '-archivePath', archive, 'archive')
  console.log('Lokales Archiv in ' + archive)
  run(root, 'open', archive)
}

try {
  start()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
