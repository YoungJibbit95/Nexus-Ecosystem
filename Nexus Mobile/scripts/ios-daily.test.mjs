import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { projectForDevice } from './ios-daily.mjs'

const source = readFileSync(new URL('../ios/App/App.xcodeproj/project.pbxproj', import.meta.url), 'utf8')
test('daily iPhone target has a separate identity and no inherited developer team', () => {
  const product = projectForDevice(source)
  assert.equal(product.match(/PRODUCT_BUNDLE_IDENTIFIER = com\.youngjibbit95\.nexus\.clouddaily;/g)?.length, 2)
  assert.equal(product.match(/CURRENT_PROJECT_VERSION = 6;/g)?.length, 2)
  assert.equal(product.match(/DEVELOPMENT_TEAM = "";/g)?.length, 2)
  assert.equal(product.match(/DEBUG NEXUS_DAILY/g)?.length, 2)
  assert.ok(!source.includes('NEXUS_DAILY'))
})
test('unexpected signing setup or missing Debug configuration stops generation', () => {
  assert.throws(() => projectForDevice(source.replace('DEVELOPMENT_TEAM =', 'REMOVED =')))
  assert.throws(() => projectForDevice(source.replace('CONDITIONS = DEBUG;', 'CONDITIONS = OTHER;')))
})
test('private app discovery does not embed an account-specific plugin id', () => {
  const ui = ['CloudBeta', 'CloudGuide', 'CloudActivity'].map(component =>
    readFileSync(new URL('../../packages/nexus-core/src/cloud/' + component + '.tsx', import.meta.url), 'utf8')
  ).join('\n')
  assert.ok(ui.includes('href="https://chatgpt.com/plugins"'))
  assert.ok(!ui.includes('plugin_asdk_app_'))
})
test('#592 Daily supplies German workspace actions even when WKWebView uses English', () => {
  const ui = name => readFileSync(new URL('../../packages/nexus-core/src/cloud/' + name + '.tsx', import.meta.url), 'utf8')
  for (const screen of [ui('CloudBeta'), ui('CloudHub'), readFileSync(new URL('../src/app/WorkspacePicker.tsx', import.meta.url), 'utf8')]) {
    assert.match(screen, /<WorkspaceSwitchDialog\b/)
    assert.doesNotMatch(screen, /window\.confirm\([^\n]*(?:Workspace wechseln|Workspace-Auswahl|zur Auswahl von|lokalen Projekten)/)
  }
  const dialog = ui('WorkspaceSwitchDialog')
  assert.match(dialog, /<dialog\b[^>]*lang="de"/)
  assert.match(dialog, />Abbrechen<\/button>/)
  assert.match(dialog, /Workspace wechseln['"}]*<\/button>/)
  assert.doesNotMatch(dialog, /window\.confirm\(/)
})

test('the Daily target includes the bounded reader and both personal plan fetches cancel their transports', () => {
  const script = readFileSync(new URL('./ios-daily.mjs', import.meta.url), 'utf8')
  assert.ok(script.includes("'App/PersonalPlanBody.swift'"))
  assert.equal(projectForDevice(source).match(/PersonalPlanBody\.swift in Sources/g)?.length, 2)
  const reader = readFileSync(new URL('../ios/App/App/PersonalPlanBody.swift', import.meta.url), 'utf8')
  assert.match(reader, /defer \{ bytes\.task\.cancel\(\) \}/)
  for (const [file, limit] of [['PersonalPlanAuth', 262144], ['PersonalPlanPlugin', 4000000]]) {
    const code = readFileSync(new URL('../ios/App/App/' + file + '.swift', import.meta.url), 'utf8')
    assert.doesNotMatch(code, /\.data\(for:/)
    const fetch = code.slice(code.lastIndexOf('.bytes(for:')).replaceAll('_', '')
    assert.match(code, /\.invalidateAndCancel\(\)/)
    assert.ok(fetch.includes('PersonalPlanBody.read(bytes, limit: ' + limit + ')'))
  }
})
