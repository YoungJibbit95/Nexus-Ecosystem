// Real shared chat, local planner and worker. The only transport is an in-memory fake.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { start } from './smoke-server.mjs'
const { chromium } = createRequire(import.meta.url)(process.env.NEXUS_CEREBRI_PLAYWRIGHT || 'playwright')

function fixture(mobile) {
  return `
    import React from 'react'
    import { createRoot } from 'react-dom/client'
    import { HubChat } from '@nexus/core/cloud/HubChat'
    import { AgentDesk } from '@nexus/core/cloud/AgentDesk'
    import { TerminalAgent } from '@nexus/core/cloud/TerminalAgent'
    import { publishDesk } from '@nexus/core/cloud/deskAccess'
    import { chatPlanning } from '@nexus/core/cloud/cerebriChat'
    import { beginSyncStatus, scopedSyncStatus, onSyncStatus } from '@nexus/core/cloud/syncStatus'
    import { emptyPlanningDocument } from '@nexus/core/planning/domain'
    import '@nexus/core/cloud/cloudHub.css'
    import '@nexus/core/cloud/chatFlow.css'

    const client = '${mobile ? 'mobile' : 'main'}'
    const owner=Symbol(), report=beginSyncStatus(owner)
    report.complete({pending:0,waiting:0,more:false,conflicts:[]})
    const updated='2020-01-02T10:00:00Z'
    const tasks=[{id:'secret-task',title:'Private task',desc:'Private notes',durationMinutes:30,
      priority:'mid',status:'todo',created:updated,updated}]
    const planning=emptyPlanningDocument('secret-document')
    const range={start:'2099-01-02T08:00:00Z',end:'2099-01-02T13:00:00Z'}
    planning.availability={timeZone:'UTC',horizon:range,windows:[range],coverage:'complete',sourceIds:['secret-source'],updatedAt:updated}
    planning.events.push({id:'secret-event',title:'Private appointment',revision:1,source:{kind:'manual'},timeZone:'UTC',
      allDay:false,start:range.start,end:'2099-01-02T09:00:00Z'})
    const initial=JSON.stringify({tasks,planning})
    window.unchanged=()=>initial===JSON.stringify({tasks,planning})
    const channel={workspace:'scope',remote:'remote',account:'account',device:'device',client}
    const source=chatPlanning('scope',channel,{
      tasks:()=>tasks,document:()=>planning,capture:()=>structuredClone({tasks,planning}),
      sync:()=>scopedSyncStatus(owner),blocked:()=>false,subscribe:onSyncStatus,
    })
    const auth={account:'account',role:'developer',expiresAt:Date.now()+180000}
    const workspace={id:'remote',name:'Test',agentEligible:true,planTier:'pro'}
    const agent={name:'ChatGPT',id:'grant',status:'connected',agentEligible:true,workspaceWide:true,
      scopes:['notes:read'],expiresAt:new Date(auth.expiresAt).toISOString()}
    const linked={device:'device',signal:new AbortController().signal,workspace,auth,
      runtime:{chatPlanning:source,agentBrief(){throw Error('Never attach the workspace brief')}}}
    const mail={autoReply:true,messages:[],events:[]}
    window.sent=[]
    const native={
      workspaces:async()=>({items:[workspace]}),
      devices:async()=>({items:[{id:'device',client,expiresAt:agent.expiresAt}]}),
      connections:async req=>{
        if (!req.conversation) {
          if (window.hold) await new Promise(resolve=>{window.resume=resolve})
          return {items:window.revoked?[]:[agent]}
        }
        if (req.conversation==='send') {
          window.sent.push(req)
          mail.messages.push({id:req.messageId,at:Date.now(),text:req.text,autoStatus:req.autoReply?'answered':undefined})
        }
        return {mail:structuredClone(mail)}
      },
    }
    const session={client,native,isLinked:value=>value===linked,refresh:async()=>auth}
    const props={linked,workspace,agent,session,drafts:new Map(),focused:true,daily:false,check(){},review(){},expand(){}}
    const wrapper=(className,child)=>React.createElement('div',{className,'data-chat':true},child)
    const root=createRoot(document.getElementById('root'))
    if (location.search.includes('terminal')) {
      if (location.search.includes('limited')) agent.workspaceWide=false
      publishDesk({session,linked,agents:[agent],chat:{workspace,daily:false,refresh(){},drafts:props.drafts}})
      root.render(wrapper('nx-terminal-agent',React.createElement(TerminalAgent,{onBack(){}})))
    } else {
      root.render(wrapper('nx-hub',wrapper('nh-content',wrapper('nh-grid',
        wrapper('nh-agent',React.createElement(AgentDesk,{access:{linked,session,agent}},
          React.createElement(HubChat,props)))))))
    }
  `
}

async function check(browser,mobile) {
  const server=await start(mobile,fixture,'chat')
  const context=await browser.newContext({viewport:{width:mobile?390:1440,height:850},serviceWorkers:'block'})
  try {
    await server.listen()
    const origin='http://127.0.0.1:'+server.httpServer.address().port
    const errors=[]
    await context.route('**/*',route=>{
      if (new URL(route.request().url()).origin===origin) return route.continue()
      errors.push('Unexpected request outside fixture')
      return route.abort()
    })
    const page=await context.newPage()
    page.on('pageerror',error=>errors.push(error.message))
    page.setDefaultTimeout(10000)
    const button=name=>page.getByRole('button',{name,exact:true})
    for (const mode of ['plugin','direct','revoked','switch','terminal-plugin','terminal-direct','terminal-switch','terminal-limited']) {
      const terminal=mode.startsWith('terminal')
      await page.goto(origin+'/?'+mode)
      const chatTab=page.getByRole('group',{name:'Chatmodus'}).getByRole('button',{name:terminal?'Chat & Zeiten':'Plugin',exact:true})
      if (mode==='terminal-limited') {
        await button('Aufträge').waitFor()
        assert.equal(await chatTab.count(),0)
        assert.equal(await page.evaluate(()=>window.sent.length),0)
        continue
      }
      await chatTab.click()
      const direct=mode.endsWith('direct')
      if (direct) {
        await button('Direkt').click()
        await button('Aktivieren').click()
      }
      const composer=page.getByLabel('Anweisung an ChatGPT')
      await composer.fill('Unrelated message')
      await button('Zeit mit Cerebri finden').click()
      await page.getByLabel('Aufgabe für die Zeitsuche').selectOption('secret-task')
      await button('Vorschläge suchen').click()
      await button('Als Chat-Entwurf übernehmen').click()
      const text=await page.locator('.nh-time-draft p').innerText()
      assert.match(text,/09:00:00/)
      assert.doesNotMatch(text,/08:00|secret|Private|Unrelated/)
      assert.equal(text.split('\n').length,6)
      assert.equal(await page.evaluate(()=>window.sent.length),0)
      if (terminal) assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
      if (mode==='revoked') await page.evaluate(()=>{window.revoked=true})
      if (mode.endsWith('switch')) await page.evaluate(()=>{window.hold=true})
      await button(direct?'Direkt an ChatGPT senden':'Für ChatGPT im Plugin bereitstellen').click()
      if (mode.endsWith('switch')) {
        await page.waitForFunction(()=>!!window.resume)
        await button('Aufträge').click()
        await page.evaluate(()=>window.resume())
        await chatTab.click()
        await composer.waitFor()
      }
      await page.locator('.nh-time-draft').waitFor({state:'detached'})
      const sent=await page.evaluate(()=>window.sent)
      assert.equal(sent.length,mode==='revoked'||mode.endsWith('switch')?0:1)
      if (sent.length) {
        assert.equal(sent[0].text,text)
        assert.equal(!!sent[0].autoReply,direct)
      }
      assert.equal(await composer.inputValue(),'Unrelated message')
      assert.ok(await page.evaluate(()=>window.unchanged()))
      assert.deepEqual(errors,[])
      console.log(mobile?'Mobile':'Main',mode,'OK')
    }
  } finally { await context.close(); await server.close() }
}
const browser=await chromium.launch()
try { for (const mobile of [false,true]) await check(browser,mobile) }
finally { await browser.close() }
