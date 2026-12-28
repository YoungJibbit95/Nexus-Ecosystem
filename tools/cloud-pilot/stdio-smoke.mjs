import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { webkit } = require(process.env.NEXUS_PILOT_PLAYWRIGHT || 'playwright')
const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')
const client = new Client({name:'nexus-user-journey',version:'1.0.0'})
const transport = new StdioClientTransport({
  command: process.execPath, args:[fileURLToPath(new URL('./start.mjs', import.meta.url)),'--stdio'],
  stderr:'pipe', env:{RAYON_NUM_THREADS:'3',UV_THREADPOOL_SIZE:'32'}
})
let logs='', browser
transport.stderr.on('data',chunk=>{logs+=chunk.toString()})
try {
  await client.connect(transport, {timeout:80000})
  const tools=await client.listTools()
  assert.deepEqual(tools.tools.map(t=>t.name),['propose_note','propose_reminder','delivery_status'])
  const addresses=logs.match(/http:\/\/127\.0\.0\.1:\d+/g)
  assert.equal(addresses.length,3)
  const call=async(name,args)=>{
    const r=await client.callTool({name,arguments:args})
    assert.equal(r.isError,false)
    return JSON.parse(r.content[0].text)
  }
  const msg={key:'sdk-reminder-001',title:'Kundenangebot',msg:'Kalkulation prüfen',datetime:'2027-01-08T09:00:00+01:00',target:'both'}
  const {id}=await call('propose_reminder',msg)
  assert.equal((await call('propose_reminder',msg)).replayed,true)
  const {id:note}=await call('propose_note',{key:'sdk-note-0001',title:'Briefing',content:'Zwei Varianten entwerfen',target:'main'})
  const status=async id=>(await call('delivery_status',{id})).deliveries
  assert.deepEqual(await status(id),{main:'pending',mobile:'pending'})
  console.log('Official SDK connected. Discovery, creation, duplicate and pending OK.')
  browser=await webkit.launch({executablePath:process.env.NEXUS_PILOT_BROWSER || undefined, headless:true})
  const ctx=await browser.newContext({locale:'de-DE',timezoneId:'Europe/Berlin'})
  await ctx.route('**/*',r=>addresses.includes(new URL(r.request().url()).origin)?r.continue():r.abort())
  for(const [clientIndex,name] of [[2,'mobile'],[1,'main']]){
    const p=await ctx.newPage()
    p.setDefaultTimeout(7500)
    await p.goto(addresses[clientIndex])
    await p.locator('[data-delivery-id]').first().waitFor()
    assert.equal(await p.locator('[data-delivery-id]').count(),name==='mobile'?1:2)
    for (const delivery of (name==='mobile'?[id]:[id,note])) {
      await p.locator('[data-delivery-id="'+delivery+'"]').click()
      await p.locator('[data-inbox-action=save]').click()
      await p.locator('[data-inbox-action=confirm-save]').click()
      await p.locator('[data-inbox-detail]').waitFor({state:'detached'})
      assert.equal((await status(delivery))[name],'saved')
    }
    await p.reload()
    await p.locator('[data-inbox-action=local]').click()
    await p.locator('[data-inbox-local=reminder]').waitFor()
    assert.equal(await p.locator('[data-inbox-local]').count(),name==='mobile'?1:2)
  }
  assert.deepEqual(await status(id),{mobile:'saved',main:'saved'})
  assert.deepEqual(await status(note),{main:'saved'})
  console.log('Real stdio → in-process API → Main/Mobile → WebKit confirmation → MCP status + reload OK.')
} catch(e) {console.error(logs.slice(-500));throw e}
finally { await browser?.close(); await client.close() }
