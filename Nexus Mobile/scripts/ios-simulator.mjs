import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const mobile = fileURLToPath(new URL('../', import.meta.url))
const core = join(mobile, '..', 'packages', 'nexus-core')
const xcodeHelp = 'Xcode 26 oder neuer öffnen, Ersteinrichtung abschließen und unter Settings → Locations als Command Line Tools auswählen.'
const deviceHelp = 'In Xcode unter Settings → Components eine iOS-Laufzeit installieren und unter Window → Devices and Simulators ein iPhone anlegen.'

function command(program, args, { cwd = mobile, capture = false, hint = '', timeout, env } = {}) {
  const result = spawnSync(program, args, {
    cwd, ...(env ? {env:{...process.env,...env}} : {}), encoding: 'utf8', timeout, stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  })
  if (result.error || result.status !== 0) {
    const reason = result.error?.message || result.signal || 'Exit ' + result.status
    throw new Error([program, args[0], '(' + reason + ')', hint].join(' ').trim())
  }
  return result.stdout?.trim()
}

export function choosePhone(devices) {
  const phones = []
  for (const [runtime, entries] of Object.entries(devices || {})) {
    const version = runtime.match(/\.iOS-(\d+(?:-\d+)*)$/)?.[1].replaceAll('-', '.')
    if (!version || parseInt(version, 10) < 15) continue
    for (const device of entries) {
      const model = device.deviceTypeIdentifier?.split('.').pop() || device.name
      if (!device.udid || device.isAvailable === false || !/^iPhone\b/.test(model)) continue
      const generation = Number(model.match(/^iPhone[- ](\d+)/)?.[1] || 0)
      phones.push({ ...device, version, model, generation })
    }
  }
  const compare = new Intl.Collator('en', { numeric: true }).compare
  const [phone] = phones.sort((a, b) => compare(b.version, a.version) ||
    Number(b.state === 'Booted') - Number(a.state === 'Booted') ||
    b.generation - a.generation || compare(b.model, a.model) || compare(a.udid, b.udid))
  if (!phone) throw new Error('Kein verfügbarer iPhone-Simulator ab iOS 15. ' + deviceHelp)
  return phone
}

export function needsInstall(dir, binaries, stat = path => statSync(path, { throwIfNoEntry: false })) {
  const modified = file => stat(join(dir, file))?.mtimeMs
  const manifest = modified('package.json'), lock = modified('package-lock.json')
  if (manifest == null || lock == null) throw new Error('Paket oder Lockdatei fehlt in ' + dir + '. Das vollständige Nexus-Ecosystem wird benötigt.')
  const installed = modified('node_modules/.package-lock.json')
  return installed == null || installed < Math.max(manifest, lock) ||
    binaries.some(bin => modified('node_modules/.bin/' + bin) == null)
}

export function runSimulator(args, {
  platform = process.platform, node = process.versions.node,
  run = command, installNeeded = needsInstall, exists = existsSync, log = console.log,
} = {}) {
  const cloud = args.includes('--cloud-acceptance')
  const beta = args.includes('--cloud-beta')
  if (cloud && beta) throw new Error('Nur ein Cloud-Profil pro Build verwenden.')
  if (args.some(arg => !['--headless', '--cloud-acceptance', '--cloud-beta'].includes(arg))) throw new Error('Aufruf: npm run ios:simulator [-- --headless --cloud-beta]')
  if (platform !== 'darwin') throw new Error('Der iPhone-Simulator benötigt macOS mit Xcode. Diesen Befehl auf dem Mac ausführen.')
  if (node.split('.')[0] !== '24') throw new Error('Node.js 24 wird benötigt. Aktuell läuft ' + node + '.')
  const xcode = run('xcodebuild', ['-version'], { capture: true, hint: xcodeHelp })
  if (!(Number(xcode.match(/Xcode (\d+)/)?.[1]) >= 26)) throw new Error(xcodeHelp)
  const pods = run('pod', ['--version'], { capture: true, hint: 'CocoaPods installieren, z. B. mit brew install cocoapods.' })
  log(xcode.split('\n')[0] + ' · CocoaPods ' + pods + ' · Node ' + node)

  const list = run('xcrun', ['simctl', 'list', 'devices', 'available', '--json'], { capture: true, hint: deviceHelp })
  const phone = choosePhone(JSON.parse(list).devices)
  log('Ziel: ' + phone.name + ' · iOS ' + phone.version + ' · ' + phone.udid)
  for (const [cwd, bins] of [[core, ['tsx']], [mobile, ['vite', 'tsc', 'cap']]]) {
    if (installNeeded(cwd, bins)) {
      log('Installiere Abhängigkeiten in ' + cwd)
      run('npm', ['ci', '--include=dev'], { cwd })
    }
  }
  if (beta) {
    const env = { NEXUS_MOBILE_BUILD:'cloud-beta', NEXUS_MOBILE_WEBVIEW_DEBUGGING:'false' }
    run('npm', ['run', 'build:cloud-beta'], {env})
    run('npx', ['--no-install', 'cap', 'sync', 'ios'], {env})
  } else if (cloud) {
    run('npm', ['run', 'build', '--', '--mode', 'cloud-acceptance'])
    run('npx', ['--no-install', 'cap', 'sync', 'ios'])
  } else {
    run('npm', ['run', 'cap:build:ios'])
  }

  // Reuse Xcode's incremental cache for this checkout, outside the working tree.
  const key = createHash('sha256').update(beta ? mobile + ':cloudbeta' : cloud ? mobile + ':cloudtest' : mobile).digest('hex').slice(0, 12)
  const derived = join(tmpdir(), 'nexus-mobile-' + key, 'DerivedData')
  const app = join(derived, 'Build', 'Products', 'Debug-iphonesimulator', 'App.app')
  run('xcodebuild', [
    '-quiet', '-workspace', 'ios/App/App.xcworkspace', '-scheme', 'App',
    '-configuration', 'Debug', '-sdk', 'iphonesimulator', '-destination', 'platform=iOS Simulator,id=' + phone.udid,
    '-derivedDataPath', derived, 'CODE_SIGNING_ALLOWED=NO',
    ...(beta ? ['NEXUS_TEST_SUFFIX=.cloudbeta', 'SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) DEBUG NEXUS_CLOUD_BETA'] : []),
    ...(cloud ? ['NEXUS_TEST_SUFFIX=.cloudtest', 'SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) DEBUG NEXUS_CLOUD_ACCEPTANCE'] : []),
    'build',
  ], { hint: 'Bei Buildfehlern ios/App/App.xcworkspace in Xcode öffnen.' })
  const plist = join(app, 'Info.plist')
  if (!exists(plist)) throw new Error('Simulator-Build fehlt unter ' + app)
  const bundle = run('plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plist], { capture: true })
  if (!bundle) throw new Error('Keine Bundle-ID in ' + plist)
  if (beta && bundle !== 'com.youngjibbit95.nexus.cloudbeta') {
    throw new Error('Falsche Bundle-ID für die interne Beta. Installation abgebrochen.')
  }
  if (cloud && bundle !== 'com.youngjibbit95.nexus.cloudtest') {
    throw new Error('Falsche Bundle-ID für die Cloud-Abnahme. Installation abgebrochen.')
  }
  const sim = (action, ...params) => {
    log('simctl ' + action + ' · ' + phone.name)
    return run('xcrun', ['simctl', action, ...params], {
      timeout: args.includes('--headless') ? 600_000 : 240_000,
      hint: 'simctl ' + action + ' fehlgeschlagen. Simulator in Xcode prüfen und erneut versuchen.',
    })
  }
  // bootstatus -b also starts a powered-off device. Never reset the simulator or uninstall the app.
  sim('bootstatus', phone.udid, '-b')
  if (!args.includes('--headless')) run('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', phone.udid])
  sim('install', phone.udid, app)
  sim('launch', '--terminate-running-process', phone.udid, bundle)
  log('Nexus auf ' + phone.name + ' gestartet.')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { runSimulator(process.argv.slice(2)) }
  catch (error) { console.error('Nexus iOS · ' + error.message); process.exitCode = 1 }
}
