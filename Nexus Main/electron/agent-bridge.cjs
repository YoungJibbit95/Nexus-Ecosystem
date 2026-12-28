'use strict'
const { createServer } = require('node:net')
const { randomUUID, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const MAX_REQUEST = 1024 * 1024
const root = () => path.join(os.homedir(), '.nexus-agent')
const allowed = new Set(['status', 'workspaces', 'create', 'open', 'list', 'read', 'preview', 'apply', 'edit', 'folder', 'sync', 'save', 'home', 'show'])
const safeName = name => typeof name === 'string' && name.trim() === name && name.length > 0 && name.length <= 80 &&
  !/[\\/:*?"<>|\x00-\x1f]/.test(name) && !/^[.]|[ .]$|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)

function workspacePath(parent, name, create) {
  if (!parent || !safeName(name) || fs.realpathSync.native(parent) !== parent) throw Error('Ungültiger Workspace-Name oder fehlende Freigabe.')
  const dir = path.join(parent, name)
  if (create) fs.mkdirSync(dir)
  if (!fs.lstatSync(dir).isDirectory() || fs.realpathSync.native(dir) !== dir) throw Error('Verknüpfungen sind nicht zulässig.')
  if (!create && !['state/runtime.json', 'Nexus Workspace/state/runtime.json'].some(file => {
    const target = path.join(dir, file)
    return fs.existsSync(target) && fs.realpathSync.native(target) === target && fs.lstatSync(target).isFile()
  })) throw Error('Kein Nexus-Workspace mit Runtime in diesem Ordner.')
  return dir
}

// Local pipe only. One request per connection. Never interpret a path, IPC name,
// JavaScript or shell command supplied by the client as an executable action.
async function listen(dispatch, directory = root()) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  if (!fs.lstatSync(directory).isDirectory()) throw Error('Ungültiger Verbindungsordner.')
  if (process.platform !== 'win32') fs.chmodSync(directory, 0o700)
  const id = randomUUID()
  const endpoint = process.platform === 'win32' ? '\\\\.\\pipe\\nexus-' + id : path.join(directory, id + '.sock')
  const token = randomBytes(32).toString('hex')
  const descriptor = path.join(directory, 'session.json')
  const server = createServer(socket => {
    socket.setTimeout(46000, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    const chunks = []
    let size = 0
    const reply = result => { if (!socket.destroyed) socket.end(JSON.stringify(result) + '\n') }
    socket.on('data', chunk => {
      size += chunk.length
      if (size > MAX_REQUEST) return socket.destroy()
      chunks.push(chunk)
      if (!chunk.includes(10)) return
      socket.pause()
      Promise.resolve().then(() => {
        const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (input?.token !== token || input.version !== 1 || !allowed.has(input.request?.action)) throw Error('Ungültiger Auftrag.')
        return dispatch(input.request)
      }).then(reply, e => reply({ ok: false, error: e instanceof SyntaxError ? 'Ungültiges JSON.' : e.message }))
    })
  })
  server.maxConnections = 12
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(endpoint, resolve)
  })
  const temp = path.join(directory, id + '.tmp')
  try {
    fs.writeFileSync(temp, JSON.stringify({ version: 1, endpoint, token }), { flag: 'wx', mode: 0o600 })
    fs.renameSync(temp, descriptor)
  } catch (error) { server.close(); throw error }
  return () => {
    server.close()
    try {
      if (JSON.parse(fs.readFileSync(descriptor, 'utf8')).token === token) fs.unlinkSync(descriptor)
    } catch { /* a newer session owns the endpoint */ }
  }
}

function registerAgentBridge(getWindow, register, grant, { dialog, app, directory }) {
  let current
  let enabling = false
  let pending
  const getStatus = () => ({ connected: Boolean(current), parent: current?.parent, busy: Boolean(pending) })
  function stop() {
    const session = current
    current = undefined
    session?.close()
    pending?.finish({ ok: false, error: 'Sitzung beendet. Speicherstand prüfen.' })
  }
  async function dispatch(session, request) {
    if (!current || current !== session || getWindow()?.webContents !== session.sender) throw Error('Sitzung beendet.')
    if (pending) throw Error('Nexus bearbeitet bereits einen Auftrag.')
    if (session.loading) throw Error('Workspace wird geladen. Bitte erneut versuchen.')
    const { action, name } = request
    if (action === 'home' && (!session.parent || session.home)) throw Error('Kein Wechsel über diese Freigabe möglich.')
    if (action === 'workspaces') {
      if (!session.parent || fs.realpathSync.native(session.parent) !== session.parent) throw Error('Kein Stammordner freigegeben.')
      const entries = await fs.promises.readdir(session.parent, { withFileTypes: true })
      if (current !== session) throw Error('Sitzung beendet.')
      return { ok: true, workspaces: entries.filter(e => e.isDirectory() && safeName(e.name)).filter(e => {
        try { workspacePath(session.parent, e.name, false); return true } catch { return false }
      }).map(e => e.name) }
    }
    const message = { ...request }
    delete message.directory
    if (action === 'open' || action === 'create') {
      if (!session.home) throw Error('Zuerst zur Workspace-Auswahl wechseln.')
      const directory = workspacePath(session.parent, name, action === 'create')
      grant(directory)
      message.directory = directory
    }
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        if (pending?.id === id) stop()
      }, 45000)
      pending = { id, finish(result) {
        clearTimeout(timeout)
        pending = undefined
        if (result?.ok && (action === 'create' || action === 'open')) session.home = false
        if (result?.ok && action === 'home') { session.home = true; session.returning = true; session.loading = true }
        resolve(result)
      } }
      try { session.sender.send('agent:request', { id, request: message }) }
      catch (error) { clearTimeout(timeout); pending = undefined; reject(error) }
    })
  }
  register('agent:status', getWindow, () => {
    if (current && !current.returning) current.loading = false
    return getStatus()
  })
  register('agent:stop', getWindow, () => { stop(); return getStatus() })
  register('agent:start', getWindow, async (event, home) => {
    if (enabling || current) throw Error('Bereits verbunden.')
    enabling = true
    try {
      const win = getWindow()
      const session = { sender: event.sender, home: home === true }
      if (session.home) {
        const result = await dialog.showOpenDialog(win, { title: 'Ordner für Agenten-Workspaces freigeben', properties: ['openDirectory', 'createDirectory'] })
        if (result.canceled || !result.filePaths.length) return getStatus()
        session.parent = fs.realpathSync.native(result.filePaths[0])
        if (path.parse(session.parent).root === session.parent) throw Error('Bitte einen eigenen Projektordner auswählen.')
      }
      session.close = await listen(request => dispatch(session, request), directory)
      if (win !== getWindow() || session.sender.isDestroyed() || event.senderFrame !== session.sender.mainFrame) {
        session.close()
        throw Error('Fenster wurde gewechselt.')
      }
      current = session
      const revoke = () => { if (current === session) stop() }
      session.sender.once('destroyed', revoke)
      session.sender.once('render-process-gone', revoke)
      const navigate = (event, url, inPlace, mainFrame) => {
        if (!(event.isMainFrame ?? mainFrame) || (event.isSameDocument ?? inPlace)) return
        if (session.returning && (event.url ?? url) === session.sender.getURL()) { session.returning = false; return }
        revoke()
      }
      session.sender.on('did-start-navigation', navigate)
      const close = session.close
      session.close = () => {
        session.sender.removeListener('did-start-navigation', navigate)
        session.sender.removeListener('destroyed', revoke)
        session.sender.removeListener('render-process-gone', revoke)
        close()
      }
      return getStatus()
    } finally { enabling = false }
  })
  register('agent:reply', getWindow, (event, id, result) => {
    if (current?.sender === event.sender && pending?.id === id) pending.finish(result)
  })
  app.once('before-quit', stop)
}
module.exports = { registerAgentBridge, listen, workspacePath, safeName }
