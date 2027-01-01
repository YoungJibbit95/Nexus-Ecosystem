// Run from the repository root with node tools/browser-smoke/cloudTransferRegression.mjs.
// C04 / #583. Real account, project resumption and transfer dialog. Synthetic
// native bridge, local stores and journal. Each run gets an isolated browser context.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const { chromium, webkit } = createRequire(new URL('../cerebri-engine/package.json', import.meta.url))('playwright')
const origin = 'http://127.0.0.1:48239'
const workspace = { id: 'b7572130-55f8-4724-9211-40358b405357', name: 'Wissensarchitektur für den Jahresabschluss und internationale Abstimmung' }

const fixture = `
  import React from 'react'
  import { createRoot } from 'react-dom/client'
  import './index.css'
  import { startCloudBeta } from '@nexus/core/cloud/CloudBeta'
  import { CloudAccount } from '@nexus/core/cloud/CloudAccountPanel'
  import { localScope } from '@nexus/core/cloud/betaAccount'
  import { ProjectLinks } from '@nexus/core/cloud/projectLinks'
  import { beginSyncStatus } from '@nexus/core/cloud/syncStatus'
  import { startWorkspaceSync } from '@nexus/core/cloud/workspaceSync'
  import { emptyReminderLedger } from '@nexus/core/reminders/reminderDomain'

  const { client, workspace, rows } = window.fixture
  const mobile = client === 'mobile'
  const auth = { account:'test', username:'QA', role:'developer', expiresAt:Date.now()+3600000 }
  const native = {
    current:async()=>auth, refresh:async()=>auth, profile:async()=>({ beta:true, daily:true }),
    workspaces:async()=>({items:[workspace]}),
    open:async()=>({ session:'fixture', device:crypto.randomUUID() }),
  }
  const links = new ProjectLinks(localStorage)
  const project = { id:'local', name:'Lokales Projekt' }
  const scope = await localScope(client, auth.account, workspace.id)
  links.reserve(project.id, scope)
  links.pause(project.id, scope, false)
  // Keep the first read and the fifth page in flight until the test releases them.
  // Four full pages form one completed but partial pass through the real replica.
  function startImport(channel) {
    const gate = window.importGate = { pulls:[], writes:0, storageUnavailable:false }
    const slice = state => {
      const listeners = new Set()
      return { getState:()=>state, setState:patch=>{ Object.assign(state,patch); listeners.forEach(fn=>fn()) },
        subscribe:fn=>{ listeners.add(fn); return ()=>listeners.delete(fn) } }
    }
    const app = slice({ notes:[], tasks:[], reminders:[], codes:[], folders:[], openNoteIds:[], activeNoteId:null })
    const plan = slice({ events:[], blocks:[], availability:null, revision:0 })
    const planning = { getSnapshot:plan.getState, subscribe:plan.subscribe, restorePlanning:plan.setState,
      getError:()=>gate.storageUnavailable ? Error('storage') : null, commandOwner:{ drain:async()=>{} } }
    const local = { canvas:slice({canvases:[]}), collections:slice({workspaces:[]}),
      reminders:{ captureLocalLedger:async()=>emptyReminderLedger(), replaceLocalLedger:async()=>{} } }
    gate.ids = () => [...app.getState().notes, ...app.getState().tasks, ...local.canvas.getState().canvases].map(row=>row.id).sort()
    if (channel.remote !== workspace.id) throw Error('Wrong remote workspace')
    return startWorkspaceSync(client, {user:{id:auth.account}, expiresAt:auth.expiresAt}, scope, app, channel, planning, local)
  }

  if (rows) {
    workspace.changeCount = rows.length
    native.push = async () => { window.importGate.writes++; throw Error('Unexpected upload') }
    native.pull = async ({cursor,limit}) => {
      const gate = window.importGate
      const start = cursor === '0' ? 0 : Number(cursor.split(':')[1])
      gate.pulls.push(start)
      if (gate.pulls.length === 1 || gate.pulls.length === 5) {
        await new Promise((resolve,reject) => {
          gate.release = stop => {
            delete gate.release
            if (stop) {
              gate.storageUnavailable = true
              reject(Error('offline'))
            } else resolve()
          }
        })
      }
      const end = Math.min(start+limit,rows.length)
      return { status:200, body:{ok:true,item:{ changes:rows.slice(start,end), highWater:rows.length,
        hasMore:end<rows.length, cursor:end ? workspace.id+':'+end+':'+rows.length : '0' }} }
    }
  }

  const start = rows ? startImport : () => {
    window.retries = 0
    const status = beginSyncStatus(Symbol(), () => {
      window.retries++
      status.phase('working')
      return true
    })
    window.uploads = 0
    window.addEventListener('nexus-cloud-retry-upload', () => { window.uploads++ })
    status.complete({ pending:1, waiting:0, conflicts:[], more:true, sequence:28, highWater:42,
      quotaFull:true, quota:{kind:'note', reason:'workspace_bytes', limit:268435456, added:900} })
    return status.end
  }
  createRoot(document.getElementById('root')).render(<CloudAccount/>)
  startCloudBeta(native, client, async()=>({ start, notes:()=>[] }), {
    links, project, mobile, auto:true,
    applyTheme:mobile ? undefined : node => {
      node.style.cssText='color-scheme:dark;--nxb-surface:#101219;--nxb-ink:#f3f6fc;--nxb-accent:#7eeaff'
      return ()=>{}
    },
  })
`

async function bundle(mobile) {
  const client = path.join(root, mobile ? 'Nexus Mobile' : 'Nexus Main')
  const require = createRequire(path.join(client, 'package.json'))
  const { build } = await import(pathToFileURL(require.resolve('vite')))
  const { default: react } = await import(pathToFileURL(require.resolve('@vitejs/plugin-react')))
  const entry = path.resolve(client, 'src/main.tsx')
  const output = await build({
    root: client, configFile: false, publicDir: false, envDir: false, logLevel: 'error',
    mode: 'cloud-beta',
    plugins: [react(), {
      name: 'cloud-transfer-fixture', enforce: 'pre',
      load(id) { if (path.resolve(id) === entry) return fixture },
    }],
    resolve: { alias: {
      '@nexus/core': path.join(root, 'packages/nexus-core/src'),
      '@nexus/api': path.join(root, 'packages/nexus-core/src/api'),
      'remotion/no-react': path.join(client, 'node_modules/remotion/dist/esm/no-react.mjs'),
      react: path.join(client, 'node_modules/react'),
      'react-dom': path.join(client, 'node_modules/react-dom'),
    } },
    build: { write: false, minify: false },
  })
  return new Map(output.output.map(file => ['/' + file.fileName, file.type === 'chunk' ? file.code : file.source]))
}

// C01 / #554. Both clients read the same synthetic journal through the native
// adapter, Web Locks and IndexedDB. A fresh browser context isolates each run.
const stamp = '2027-01-01T10:00:00Z'
const journal = Array.from({length:202}, (_,i) => {
  const kind = i < 200 ? 'note' : i === 200 ? 'task' : 'canvas'
  const id = kind + '-' + i
  const fields = kind === 'note' ? { title:id, content:'Test', tags:[] }
    : kind === 'task' ? { title:id, desc:'Test', status:'doing', priority:'high', tags:[], subtasks:[] }
    : { name:id, nodes:[], connections:[] }
  return { kind, id, seq:i+1, version:1, op:'put', value:{...fields, created:stamp, updated:stamp} }
})

async function verifyImport(page, dialog, rows) {
  const headline = dialog.locator('.nxb-transfer-headline')
  const counters = dialog.locator('.nxb-cloud-metrics dd')
  const totals = dialog.locator('.nxb-cloud-stamp dd')
  const groups = dialog.locator('.nxb-transfer-groups')
  const check = async (label, total, counts) => {
    await headline.getByRole('heading', { name:label, exact:true }).waitFor()
    assert.deepEqual(await totals.allInnerTexts(), [total,'Nicht bestätigt'])
    assert.deepEqual(await counters.allInnerTexts(), counts)
    assert.ok((await dialog.locator('.nxb-workspace-id summary').innerText()).includes(workspace.id.slice(-8)))
    if (label !== 'Auf dem neuesten Stand' && label !== 'Dieser Cloud-Workspace ist leer') {
      assert.doesNotMatch(await dialog.innerText(), /ist leer|war die Cloud leer|Auf dem neuesten Stand/)
      assert.equal(await groups.count(), 0)
    }
  }
  await page.waitForFunction(() => !!window.importGate?.release)
  await check('Cloud-Stand wird geprüft', 'Unbekannt', ['–','–','–','–'])
  assert.match(await headline.innerText(), rows.length ? /erste Abruf steht noch aus/ : /prüft den aktuellen Stand/)
  const summary = dialog.locator('.nxb-workspace-id summary')
  await summary.press('Enter')
  assert.equal(await dialog.locator('.nxb-workspace-id code').innerText(), workspace.id)
  await summary.press('Enter')
  await page.evaluate(() => window.importGate.release(false))
  if (!rows.length) {
    await check('Dieser Cloud-Workspace ist leer', '0', ['0','0','0','0'])
    assert.equal(await groups.count(), 0)
  } else {
    await page.waitForFunction(() => !!window.importGate.release)
    const partial = async label => {
      await check(label, '200', ['200','0','0','0'])
      assert.match(await dialog.innerText(), /200 von 202 Änderungen verarbeitet/)
      assert.equal(await page.evaluate(() => window.importGate.ids().length), 200)
    }
    await partial('Cloud-Inhalte werden geladen')
    await page.evaluate(() => window.importGate.release(true))
    await partial('Abgleich pausiert')
    assert.match(await headline.innerText(), /Lokales Speichern fehlgeschlagen/)
    await page.evaluate(() => { window.importGate.storageUnavailable = false })
    await dialog.getByRole('button', { name:'Jetzt abgleichen' }).press('Enter')
    await check('Auf dem neuesten Stand', '202', ['202','0','0','0'])
    await groups.locator('summary').press('Enter')
    assert.deepEqual(await groups.locator('dt').allInnerTexts(), ['Notizen','Aufgaben','Canvases'])
    assert.deepEqual(await groups.locator('dd').allInnerTexts(), ['200','1','1'])
    assert.deepEqual(await page.evaluate(() => window.importGate.pulls.slice(0,6)), [0,50,100,150,200,200])
  }
  assert.deepEqual(await page.evaluate(() => window.importGate.ids()), rows.map(row=>row.id).sort())
  assert.equal(await page.evaluate(() => window.importGate.writes), 0)
  console.log('C01 import', rows.length, 'PASS')
}

const mime = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html; charset=utf-8', '.svg':'image/svg+xml' }
async function verify(page, assets, client, rows) {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const file = url.pathname === '/' ? '/index.html' : url.pathname
    if (url.origin !== origin || !assets.has(file)) return route.abort()
    return route.fulfill({ contentType: mime[path.extname(file)] || 'application/octet-stream', body: assets.get(file) })
  })
  assert.equal(workspace.name.length, 72)
  await page.addInitScript(data => { window.fixture = data }, { workspace, client, rows })
  await page.goto(origin)
  const open = page.getByRole('button', { name:'Abgleich', exact:true })
  await open.press('Enter')
  const dialog = page.getByRole('dialog', { name:workspace.name })
  if (rows) {
    await verifyImport(page, dialog, rows)
    assert.deepEqual(errors, [])
    return
  }
  const retry = dialog.getByRole('button', { name:'Upload erneut versuchen' })
  const sync = dialog.getByRole('button', { name:'Jetzt abgleichen' })
  const details = dialog.locator('details.nxb-workspace-id')
  const summary = details.locator('summary')
  await dialog.getByRole('status').filter({ hasText:'Upload pausiert' }).waitFor()
  await page.waitForFunction(() => !document.querySelector('.nxb-segments button')?.disabled)
  const geometry = await retry.evaluate(action => {
    const el = action.closest('dialog')
    const title = el.querySelector('h2')
    const status = el.querySelector('.nxb-transfer-headline')
    const r = action.getBoundingClientRect()
    return { top:status.getBoundingClientRect().top, bottom:r.bottom, height:r.height,
      lines:title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight),
      scroll:el.scrollTop, overflow:el.scrollWidth-el.clientWidth,
      hit:action.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)) }
  })
  console.log(client, page.viewportSize().width, geometry)
  assert.ok(geometry.lines <= 1.05 && geometry.top >= 0 && geometry.top < geometry.bottom)
  assert.ok(geometry.hit && geometry.height >= 44 && geometry.bottom <= page.viewportSize().height)
  assert.equal(geometry.scroll, 0)
  assert.equal(geometry.overflow, 0)
  assert.ok(await sync.evaluate(el => {
    const rect = el.getBoundingClientRect()
    return rect.bottom <= innerHeight && el.contains(document.elementFromPoint(rect.x+rect.width/2, rect.y+rect.height/2))
  }))
  assert.match(await dialog.locator('.nxb-upload-retry').innerText(), /268.435.456/)
  assert.match(await dialog.locator('.nxb-transfer-progress').first().innerText(), /28 von 42/)

  await summary.press('Enter')
  await details.locator('code').waitFor()
  assert.equal(await details.locator('strong').innerText(), workspace.name)
  assert.equal(await details.locator('code').innerText(), workspace.id)
  assert.equal(await dialog.evaluate(el => el.scrollWidth-el.clientWidth), 0)
  await page.keyboard.press('Enter')
  await details.locator('code').waitFor({state:'hidden'})
  assert.ok(await summary.evaluate(el => document.activeElement === el))
  if (client === 'mobile') await retry.tap()
  else await retry.press('Enter')
  await dialog.getByRole('button', { name:'Upload angefordert', disabled:true }).waitFor()
  assert.deepEqual(await page.evaluate(() => [window.uploads, window.retries]), [1,0])
  await sync.press('Enter')
  await dialog.getByRole('button', { name:'Abgleich läuft', disabled:true }).waitFor()
  assert.equal(await page.evaluate(() => window.retries), 1)
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  assert.ok(await open.evaluate(el => document.activeElement === el))
  assert.deepEqual(errors, [])
}

for (const client of ['main','mobile']) {
  const assets = await bundle(client === 'mobile')
  for (const engine of [chromium,webkit]) {
    const browser = await engine.launch()
    try {
      for (const [width,height,rows] of [[320,568],[375,667],[430,932],[320,568,[]],[375,667,journal]]) {
        const page = await browser.newPage({ viewport:{width,height}, hasTouch:client==='mobile', reducedMotion:'reduce', serviceWorkers:'block' })
        page.setDefaultTimeout(10000)
        await verify(page, assets, client, rows)
        await page.close()
      }
      console.log(engine.name(), client, 'C04 + C01 PASS')
    } finally { await browser.close() }
  }
}
