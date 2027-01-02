// Generate only the native debug target. The regular Xcode project stays untouched.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const bundle = 'com.youngjibbit95.nexus.clouddaily'

function replaceExactly(text, pattern, replacement, expected) {
  if (text.match(pattern)?.length !== expected) throw Error('Unerwartete Xcode-Projektstruktur. Bitte den iOS-Build prüfen.')
  return text.replace(pattern, replacement)
}

export function projectForDevice(source) {
  let project = replaceExactly(source, /DEVELOPMENT_TEAM = [A-Z0-9]{10};/g, 'DEVELOPMENT_TEAM = "";', 2)
  project = replaceExactly(project, /CURRENT_PROJECT_VERSION = \d+;/g, 'CURRENT_PROJECT_VERSION = 6;', 2)
  project = replaceExactly(project, /PRODUCT_BUNDLE_IDENTIFIER = [^;\n]+;/g, 'PRODUCT_BUNDLE_IDENTIFIER = ' + bundle + ';', 2)
  return replaceExactly(project, /SWIFT_ACTIVE_COMPILATION_CONDITIONS = DEBUG;/g,
    'SWIFT_ACTIVE_COMPILATION_CONDITIONS = "$(inherited) DEBUG NEXUS_DAILY";', 2)
}

export function prepare(mobile) {
  const from = join(mobile, 'ios', 'App')
  const files = new Map()
  function add(name) {
    const file = join(from, name)
    const stat = lstatSync(file)
    if (stat.isDirectory()) {
      for (const part of readdirSync(file).sort()) {
        if (part !== '.DS_Store') add(join(name, part))
      }
    } else if (stat.isFile()) files.set(name, readFileSync(file))
    else throw Error('Unerwarteter Dateityp im iOS-Projekt')
  }
  const pbx = 'App.xcodeproj/project.pbxproj'
  const plist = 'App/Info.plist'
  for (const name of [pbx, plist, 'Podfile', 'Podfile.lock', 'App.xcworkspace/contents.xcworkspacedata',
    'App/AppDelegate.swift', 'App/SceneDelegate.swift', 'App/NexusApplePlugin.swift',
    'App/PersonalPlanAuth.swift', 'App/PersonalPlanBody.swift', 'App/PersonalPlanPlugin.swift',
    'App/Base.lproj', 'App/Assets.xcassets']) add(name)
  files.set(pbx, Buffer.from(projectForDevice(files.get(pbx).toString())))
  files.set(plist, Buffer.from(replaceExactly(files.get(plist).toString(),
    /<key>CFBundleDisplayName<\/key>\s*<string>Nexus<\/string>/g,
    '<key>CFBundleDisplayName</key>\n\t<string>Nexus Daily</string>', 1)))
  const hash = createHash('sha256')
  for (const [file, bytes] of files) hash.update(file).update('\0').update(createHash('sha256').update(bytes).digest())
  const name = '.nexus-iphone-' + hash.digest('hex').slice(0, 16)
  const out = join(mobile, name)
  if (existsSync(out)) {
    for (const folder of [out, join(out, 'App'), join(out, 'App', 'App'), join(out, 'App', 'App.xcodeproj')]) {
      if (!lstatSync(folder).isDirectory()) throw Error('Ungültiger lokaler Buildordner')
    }
    if (readFileSync(join(out, '.target'), 'utf8') !== name) throw Error('Unvollständiges lokales Xcode-Projekt')
    // Xcode and CocoaPods maintain the generated project and personal signing team.
    const project = readFileSync(join(out, 'App', pbx), 'utf8')
    if (!project.includes(bundle) || !project.includes('NEXUS_DAILY')) throw Error('Abweichendes lokales Xcode-Profil')
    for (const [file, bytes] of files) {
      if (!file.startsWith('App/') || !file.endsWith('.swift')) continue
      if (!bytes.equals(readFileSync(join(out, 'App', file)))) throw Error('Lokale Swift-Änderung im generierten Projekt: ' + file)
    }
  } else {
    mkdirSync(out, { mode: 0o700 })
    for (const [file, bytes] of files) {
      const dest = join(out, 'App', file)
      mkdirSync(dirname(dest), { recursive: true })
      writeFileSync(dest, bytes, { flag: 'wx' })
    }
    writeFileSync(join(out, '.target'), name, { flag: 'wx' })
  }
  return relative(mobile, out)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(prepare(resolve(dirname(fileURLToPath(import.meta.url)), '..')))
}
