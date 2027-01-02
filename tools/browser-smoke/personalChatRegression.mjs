// Run from the repository root with node tools/browser-smoke/personalChatRegression.mjs.
// Exercise the real chat and settings. The bridge and all HTTP responses are synthetic.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const fixture = `
  import React from 'react'
  import { createRoot } from 'react-dom/client'
  import { PersonalChat } from '@nexus/core/cloud/PersonalChat'
  const profile = { id:'alpha', name:'QA', email:'qa@example.invalid', signedIn:true, planEnabled:true }
  const status = { value:{ active:profile.id, profiles:[profile] } }
  const models = { value:[{ name:'QA model', slug:'qa' }] }
  const settings = location.search === '?settings'
  const qa = window.qa = {
    calls:[], status:settings ? { error:'PLAN_SCOPE' } : status, models,
    refresh(next=status, choices=models) {
      qa.status=next
      qa.models=choices
      window.dispatchEvent(new CustomEvent('nexus-personal-plan-changed', { detail:'elsewhere' }))
    },
    signedOut: { value:{ active:profile.id, profiles:[{...profile, signedIn:false}] } },
    noPlan: { value:{ active:profile.id, profiles:[{...profile, planEnabled:false}] } },
    wrong: { value:{ active:'other', profiles:[profile] } },
    invalid: { value:{ active:profile.id, profiles:[{...profile, planEnabled:'false'}] } },
    failed: { ...status, error:'PLAN_NETWORK' }
  }
  window.api={ planChat:async op => {
    qa.calls.push(op)
    if (op==='send') return { error:location.search==='?scope' ? 'PLAN_SCOPE' : 'PLAN_SIGN_IN' }
    if (op==='status' && qa.status==='wait') return new Promise(resolve => { qa.finishStatus=()=>resolve(status) })
    if (op==='models' && qa.models==='wait') return new Promise(resolve => { qa.finish=()=>resolve(models) })
    if (op==='models' && qa.models==='throw') throw Error('network')
    return qa[op] || { error:'PLAN_NETWORK' }
  }}
  createRoot(document.getElementById('root')).render(
    <PersonalChat settings={settings} onProfile={profile=>{ qa.active=profile?.id }}/>
  )
`

async function verify(page, start) {
  const box = page.getByRole('textbox', { name:'Nachricht an ChatGPT' })
  const send = page.getByRole('button', { name:'Senden', exact:true })
  const login = page.getByRole('button', { name:'Continue with ChatGPT' })
  const settled = async () => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    await page.getByRole('status').waitFor({ state:'hidden' })
  }
  const blocked = async () => {
    await settled()
    assert.equal(await send.count(), 0)
    assert.equal(await page.evaluate(() => !!qa.active), false)
  }
  for (const mode of ['signin','scope']) {
    await start('?' + mode)
    await box.fill('QA')
    await send.click()
    await login.waitFor()
    await blocked()
    if (mode === 'scope') {
      for (const state of ['signedOut','noPlan','wrong','invalid','failed']) {
        await page.evaluate(key => qa.refresh(qa[key]), state)
        await blocked()
      }
      assert.equal(await page.evaluate(() => qa.calls.filter(op=>op==='models').length), 1)
      // A late success must not supersede a newer refusal, even for the same profile.
      await page.evaluate(() => qa.refresh('wait'))
      await page.waitForFunction(() => !!qa.finishStatus)
      await page.evaluate(() => qa.refresh(qa.noPlan))
      await page.evaluate(() => qa.finishStatus())
      await blocked()
      await page.evaluate(() => qa.refresh(undefined, 'wait'))
      await page.waitForFunction(() => !!qa.finish)
      await page.evaluate(() => qa.refresh(undefined, {error:'PLAN_NETWORK'}))
      await page.getByRole('alert').waitFor()
      await page.evaluate(() => qa.finish())
      await blocked()
      const failedModels = [
        {value:[]}, {value:[{name:'bad',slug:' '}]}, 'throw', {error:'PLAN_NETWORK'},
        {value:[{name:'QA model',slug:'qa'}], error:'PLAN_NETWORK'},
      ]
      for (const result of failedModels) {
        await page.evaluate(value => qa.refresh(undefined, value), result)
        await page.getByRole('alert').waitFor()
        await blocked()
      }
      await page.evaluate(() => { qa.models={value:[{name:'QA model',slug:'qa'}]} })
      await page.getByRole('button', {name:'Konto prüfen'}).click()
    } else await page.evaluate(() => qa.refresh())
    await box.waitFor()
    assert.equal(await login.count(), 0)
    assert.equal(await page.evaluate(() => qa.active), 'alpha')
    await box.fill('New draft')
    assert.ok(await send.isEnabled())
    assert.equal(await page.evaluate(() => qa.calls.filter(op=>op==='send').length), 1)
  }
  await start('?settings')
  await login.waitFor()
  await page.evaluate(() => qa.refresh())
  await page.getByRole('button', {name:'Nutzung verwalten',exact:true}).waitFor()
  assert.equal(await login.count(), 0)
  assert.deepEqual(await page.evaluate(() => qa.calls), ['status','status'])
}

const client = fileURLToPath(new URL('../../Nexus Main/', import.meta.url))
const require = createRequire(path.join(client, 'package.json'))
const { build } = await import(pathToFileURL(require.resolve('vite')))
const entry = path.resolve(client, 'src/main.tsx')
const result = await build({
  root:client, configFile:false, publicDir:false, envDir:false, logLevel:'error',
  plugins:[{ name:'chat-fixture', enforce:'pre', load(id) { if (path.resolve(id)===entry) return fixture } }],
  resolve:{ alias:{
    '@nexus/core':path.resolve(client,'../packages/nexus-core/src'),
    react:path.resolve(client,'node_modules/react'), 'react-dom':path.resolve(client,'node_modules/react-dom'),
  } },
  define:{ 'process.env.NODE_ENV':'"production"' },
  build:{ write:false, lib:{ entry, name:'ChatQA', formats:['iife'] } },
})
const { output } = Array.isArray(result) ? result[0] : result
const { chromium, webkit } = createRequire(new URL('../cerebri-engine/package.json', import.meta.url))('playwright')
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => route.request().resourceType()==='document'
      ? route.fulfill({ contentType:'text/html', body:'<!doctype html><div id="root"></div>' })
      : route.abort())
    await verify(page, async query => {
      await page.goto('http://127.0.0.1:48239/' + query)
      await page.addScriptTag({ content:output.find(file=>file.type==='chunk').code })
    })
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'Personal chat session refresh and settings passed')
  } finally { await browser.close() }
}
