const test = require('node:test')
const assert = require('node:assert/strict')
const {mainCloudMode} = require('./main-cloud-mode.cjs')
const args = ['--nexus-main-cloud']
test('standard, unrelated and dev packages never unlock Cloud through arguments', () => {
  for (const [packaged, name, flag] of [[false,'nexus',true],[true,'nexus',undefined],[true,'other',true],[true,'nexus','true']])
    assert.deepEqual(mainCloudMode(packaged,{name,nexusPrivateCloud:flag},args),{hub:false,workspace:false})
})
test('private Main has mutually exclusive local and cloud windows', () => {
  const manifest={name:'nexus',nexusPrivateCloud:true}
  assert.deepEqual(mainCloudMode(true,manifest,[]),{hub:true,workspace:false})
  assert.deepEqual(mainCloudMode(true,manifest,args),{hub:false,workspace:true})
})
