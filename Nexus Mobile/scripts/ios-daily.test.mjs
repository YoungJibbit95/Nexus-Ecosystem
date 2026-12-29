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
