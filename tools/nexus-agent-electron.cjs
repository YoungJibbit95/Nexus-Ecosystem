// Launch with Nexus Main's Electron and a trusted renderer build plus a test output directory.
// Uses an isolated profile, local connection directory, real preload, IPC, storage and renderer.
const { app, BrowserWindow, session } = require('electron')
const { resolve, join } = require('node:path')
const { randomUUID } = require('node:crypto')
const runNode = require('node:util').promisify(require('node:child_process').execFile)
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { registerIpcHandlers } = require('../Nexus Main/electron/ipc-handlers.cjs')
const { registerAgentBridge } = require('../Nexus Main/electron/agent-bridge.cjs')
const [renderer, output] = process.argv.slice(2)
if (!renderer || !output) throw Error('Expected built UI and test output path')
const proof = fs.mkdtempSync(join(resolve(output), 'session-'))
const directory = join(proof, '.nexus-agent')
const parent = join(proof, 'projects')
fs.mkdirSync(parent)
app.setPath('userData', proof)
app.disableHardwareAcceleration()
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await pause(75)
  }
  throw Error('Timeout ' + String(check))
}

async function test() {
  const { desktop, parseDesktop } = await import('../.agents/skills/nexus-planning/scripts/desktop.mjs')
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['https://*/*', 'http://*/*'] }, (_, done) => done({ cancel: true }))
  const win = new BrowserWindow({ show: false, width: 1400, height: 900, webPreferences: {
    preload: resolve(__dirname, '../Nexus Main/preload.cjs'), nodeIntegration: false,
    contextIsolation: true, sandbox: true, backgroundThrottling: false,
  } })
  const ui = source => win.webContents.executeJavaScript(source)
  win.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message.slice(0,350)) })
  registerIpcHandlers(() => win, (get, register, grant) => registerAgentBridge(get, register, grant, {
    app, directory, dialog: { showOpenDialog: async () => ({ filePaths: [parent] }) },
  }))
  const descriptor = join(directory, 'session.json')
  const call = request => desktop(request, directory)
  const status = () => call(parseDesktop(['status']))
  const name = 'Nexus Demo'
  const files = join(parent, name, 'Nexus Files')
  const project = join(files, 'Projekt', 'Planung')
  await win.loadFile(resolve(renderer, 'index.html'))
  console.log('Isolated Electron', proof)
  try {
    await until(() => ui("!!document.querySelector('[data-agent-toggle]')"))
    assert(!fs.existsSync(descriptor))
    await ui("localStorage.setItem('nx-main-walkthrough-v2','complete')")
    const screenshot = async title => {
      // Pump frames for transitions when the window is hidden on Windows.
      for (let frame = 0; frame < 14; frame++) {
        win.webContents.invalidate()
        await win.webContents.capturePage({ x: 0, y: 0, width: 1, height: 1 })
        await pause(90)
      }
      fs.writeFileSync(join(proof, title + '.png'), (await win.webContents.capturePage()).toPNG())
    }
    await screenshot('home')
    await ui("document.querySelector('[data-agent-toggle]').click()")
    await until(() => fs.existsSync(descriptor))
    assert.equal((await status()).screen, 'home')
    await assert.rejects(call({ action: 'create', name: '../other' }))
    const { workspace } = await call(parseDesktop(['create', '--name', name]))
    await until(() => ui("!!document.querySelector('.nx-workspace-session-home')"))
    const send = (action, data) => call({ action, workspace, ...data })
    assert.equal((await status()).workspace, workspace)
    const client = resolve(__dirname, '../.agents/skills/nexus-planning/scripts/desktop.mjs')
    const { stdout } = await runNode('node', [client, 'status'], {
      cwd: proof, windowsHide: true, env: { ...process.env, HOME: proof, USERPROFILE: proof },
    })
    assert.equal(JSON.parse(stdout).workspace, workspace)
    assert.deepEqual((await send('workspaces')).workspaces, [name])
    await assert.rejects(send('list', { workspace: 'other' }), /Falscher Workspace/)
    const draft = { format: 'nexus-assistant-draft', version: 1, title: 'Projektplan', bundleId: randomUUID(), timeZone: 'UTC',
      notes: [{ key: 'note', title: 'Überblick', markdown: '# Projekt' }],
      tasks: [{ key: 'test', title: 'Tests', noteKey: 'note' }],
      reminders: [{ key: 'review', title: 'Review', datetime: '2035-10-10T09:00:00Z' }],
      events: [{ key: 'release', title: 'Release', start: '2035-10-11T09:00:00Z', end: '2035-10-11T10:00:00Z' }],
      blocks: [{ key: 'focus', taskKey: 'test', start: '2035-10-10T10:00:00Z', end: '2035-10-10T11:00:00Z' }],
      canvases: [{ key: 'board', title: 'Architektur', nodes: [{ key: 'api', title: 'API', type: 'text' }] }],
    }
    const plan = { draft, folder: 'Projekt/Planung' }
    const { review } = await send('preview', plan)
    assert.equal((await send('list')).total, 0)
    await assert.rejects(send('apply', { ...plan, review, folder: 'Anders' }), /Vorschau/)
    const start = performance.now()
    const applied = await send('apply', { ...plan, review, acceptNotices: true })
    console.log('Apply ms', Math.round(performance.now()-start))
    assert.equal(applied.status, 'saved')
    assert.equal((await send('apply', { ...plan, review })).status, 'imported')
    const { items } = await send('list')
    assert.equal(items.length, 6)
    console.log('Files', fs.readdirSync(project))
    assert.equal(fs.readdirSync(project).length, 6)
    const find = section => items.find(i => i.section === section)
    const read = section => send('read', { section, id: find(section).id })
    const task = { ...find('tasks'), fields: { status: 'doing' } }
    const edits = [task].map(({ folderId, ...edit }) => edit)
    const before = performance.now()
    await send('edit', { edits })
    console.log('Edit ms', Math.round(performance.now()-before))
    await assert.rejects(send('edit', { edits }), /Konflikt/)
    assert.equal((await read('tasks')).item.status, 'doing')
    const taskPath = join(project, 'Tests.nxtask')
    assert.equal(JSON.parse(fs.readFileSync(taskPath, 'utf8')).data.status, 'doing')
    const notePath = join(project, 'Überblick.md')
    fs.appendFileSync(notePath, '\nExtern')
    await assert.rejects(send('edit', { edits: [{ ...find('notes'), fields: { content: 'Stale' } }] }), /Extern geändert/)
    assert.doesNotMatch((await read('notes')).item.content, /Stale/)
    assert.equal((await send('sync')).imported, 1)
    assert.match((await read('notes')).item.content, /Extern$/)
    const note = await read('notes')
    await send('edit', { folder: 'Projekt/Dokumentation', edits: [{ section: 'notes', id: note.item.id, revision: note.revision }] })
    assert(!fs.existsSync(notePath))
    assert(fs.existsSync(join(files, 'Projekt', 'Dokumentation', 'Überblick.md')))
    await send('folder', { folder: 'Projekt/Analyse' })
    assert(fs.existsSync(join(files, 'Projekt', 'Analyse')))
    await send('save')
    await pause(1200)
    await send('show', { view: 'files' })
    const clickText = text => ui("Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim()===" + JSON.stringify(text) + ")?.click()")
    await until(() => ui("!!document.querySelector('.nx-files-v7-areas')"))
    await clickText('Projektbaum')
    await until(() => ui("!!document.querySelector('.nx-project')"))
    await ui("document.querySelector('.nx-project button[title=\"Projekt/Planung\"]').click()")
    await until(() => ui("document.querySelector('.nx-project-content')?.innerText.includes('Tests')"))
    await screenshot('tree')
    await ui(`const pathField = document.querySelector('.nx-project form input')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(pathField,'Frontend/Tests')
      pathField.dispatchEvent(new Event('input',{bubbles:true}))`)
    await clickText('Ordner anlegen')
    await until(() => fs.existsSync(join(project, 'Frontend', 'Tests')))
    await until(async () => !(await ui("document.querySelector('[data-sync-documents]').disabled")))
    const currentTask = await read('tasks')
    const done = { section: 'tasks', id: currentTask.item.id, revision: currentTask.revision, fields: { status: 'done' } }
    await send('edit', { edits: [done] })
    assert.equal((await read('blocks')).item.state, 'inactive')
    await send('show', { section: 'notes', id: note.item.id })
    await until(async () => (await status()).view === 'notes')
    await pause(400)
    const latest = await read('notes')
    await send('edit', { edits: [{ section: 'notes', id: note.item.id, revision: latest.revision, fields: { content: '# Live in Nexus\nExtern' } }] })
    await until(() => ui("document.body.innerText.includes('Live in Nexus') || Array.from(document.querySelectorAll('textarea')).some(e=>e.value.includes('Live in Nexus'))"))
    await screenshot('notes')
    await send('home')
    await until(() => ui("!!document.querySelector('.nx-workspace-home [data-agent-toggle]')").catch(() => false))
    assert.equal((await status()).screen, 'home')
    assert.equal((await call({ action: 'open', name })).workspace, workspace)
    await until(() => ui("!!document.querySelector('.nx-workspace-session-home')"))
    assert.equal((await read('tasks')).item.status, 'done')
    assert.match((await read('notes')).item.content, /Extern$/)
    const external = JSON.parse(fs.readFileSync(taskPath, 'utf8'))
    external.data.status = 'bad'
    fs.writeFileSync(taskPath, JSON.stringify(external))
    await assert.rejects(send('sync'), /status/)
    assert.equal((await read('tasks')).item.status, 'done')
    external.data.status = 'doing'
    fs.writeFileSync(taskPath, JSON.stringify(external))
    assert.equal((await send('sync')).imported, 1)
    assert.equal((await read('tasks')).item.status, 'doing')
    await send('show', { view: 'files' })
    await until(() => ui("!!document.querySelector('.nx-files-v7-areas [data-agent-toggle]')"))
    await ui("document.querySelector('[data-agent-toggle]').click()")
    await until(() => !fs.existsSync(descriptor))
    await ui("document.querySelector('[data-agent-toggle]').click()")
    await until(() => fs.existsSync(descriptor))
    assert.equal((await status()).workspace, workspace)
    await assert.rejects(send('workspaces'), /Stammordner/)
    await assert.rejects(send('home'), /Wechsel/)
    await assert.rejects(call({ action: 'create', name: 'Unwanted' }))
    if (process.env.NEXUS_AGENT_BENCH === '1') {
      const start = performance.now()
      for (let page = 0; page < 11; page++) {
        const batch = { folder: 'Benchmark/Teil ' + page, draft: {
          format: 'nexus-assistant-draft', version: 1, title: 'Messung', bundleId: randomUUID(), timeZone: 'UTC',
          notes: Array.from({ length: 30 }, (_, i) => ({ key: 'note-' + i, title: 'Notiz ' + i, markdown: 'Entwicklung und Tests. '.repeat(20) })),
          tasks: Array.from({ length: 60 }, (_, i) => ({ key: 'task-' + i, title: 'Aufgabe ' + i })),
        } }
        const { review } = await send('preview', batch)
        await send('apply', { ...batch, review })
      }
      assert.equal((await send('list')).total, 996)
      const samples = { seed: Math.round(performance.now()-start), list: [], read: [], edit: [] }
      for (let i = 0; i < 7; i++) {
        const tick = performance.now()
        await send('list', { section: 'tasks', query: 'Aufgabe' })
        const listed = performance.now()
        const entry = await read('tasks')
        const loaded = performance.now()
        await send('edit', { edits: [{ section: 'tasks', id: entry.item.id, revision: entry.revision, fields: { desc: 'Schritt ' + i } }] })
        samples.list.push(Math.round(listed - tick))
        samples.read.push(Math.round(loaded - listed))
        samples.edit.push(Math.round(performance.now() - loaded))
      }
      console.log('Measurements in ms for 996 records over the live client', JSON.stringify(samples))
    }
    await ui("document.querySelector('[data-agent-toggle]').click()")
    await until(() => !fs.existsSync(descriptor))
    assert(!fs.existsSync(descriptor))
    await assert.rejects(status())
    console.log('PASS Electron integration')
  } catch (error) {
    console.error(await ui('document.body.innerText.slice(0,500)').catch(() => 'No UI'))
    throw error
  }
}
app.whenReady().then(test).then(() => app.exit(0), e => { console.error(e); app.exit(1) })
setTimeout(() => { console.error('Integration timeout'); app.exit(2) }, 80000).unref()
