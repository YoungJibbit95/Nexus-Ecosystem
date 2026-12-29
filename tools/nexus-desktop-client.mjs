// Standalone client for a user-enabled Nexus Main session. No repository,
// browser profile, network port or application data path required.
import { readFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { join, dirname, basename, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const actions = ['status', 'workspaces', 'create', 'open', 'home', 'list', 'read', 'folder', 'preview', 'apply', 'edit', 'save', 'sync', 'show']
const options = {
  status: [], workspaces: [], create: ['name'], open: ['name'], home: [], show: ['view', 'section', 'id'],
  list: ['query', 'section', 'offset'], read: ['section', 'id'], folder: ['folder'],
  preview: ['draft', 'target', 'folder'], apply: ['draft', 'target', 'folder', 'review', 'accept-notices'],
  edit: ['input', 'folder'], save: [], sync: [],
}
export function parseDesktop([action, ...args]) {
  if (!actions.includes(action)) throw Error('Aktion wählen · ' + actions.join(', '))
  const params = new Map()
  const scoped = !['status', 'workspaces', 'create', 'open'].includes(action)
  while (args.length) {
    const option = args.shift()
    const name = option.slice(2)
    if (!option.startsWith('--') || params.has(name) ||
        !(options[action].includes(name) || (scoped && name === 'workspace'))) throw Error('Option prüfen · ' + option)
    const value = name === 'accept-notices' ? true : args.shift()
    if (!value || value.startsWith?.('--')) throw Error('Wert fehlt für ' + option)
    params.set(name, value)
  }
  const request = { action, ...Object.fromEntries(params) }
  const required = { create: ['name'], open: ['name'], folder: ['folder'], read: ['section','id'],
    preview: ['draft'], apply: ['draft','review'], edit: ['input'] }
  for (const key of [...(scoped ? ['workspace'] : []), ...(required[action] || [])]) {
    if (!params.has(key)) throw Error('Option fehlt · --' + key)
  }
  if (params.has('offset')) {
    request.offset = Number(request.offset)
    if (!Number.isSafeInteger(request.offset) || request.offset < 0) throw Error('Offset prüfen.')
  }
  if (params.has('accept-notices')) { request.acceptNotices = true; delete request['accept-notices'] }
  const json = file => JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, ''))
  if (request.draft) request.draft = json(request.draft)
  if (request.input) {
    request.edits = json(request.input)
    delete request.input
    if (!Array.isArray(request.edits) || !request.edits.length) throw Error('Liste von Änderungen erwartet.')
  }
  return request
}

export async function desktop(request, directory = join(homedir(), '.nexus-agent')) {
  let session
  try { session = JSON.parse(readFileSync(join(directory, 'session.json'), 'utf8')) }
  catch { throw Error('Nexus Main öffnen und unter Dateien den Agent verbinden oder in der Auswahl einen Agenten-Ordner freigeben.') }
  const { endpoint, token, version } = session
  const prefix = '\\\\.\\pipe\\nexus-'
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
  if (version !== 1 || typeof endpoint !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
      !(process.platform === 'win32' ? endpoint.startsWith(prefix) && uuid.test(endpoint.slice(prefix.length))
        : dirname(endpoint) === directory && endpoint.endsWith('.sock') && uuid.test(basename(endpoint, '.sock')))) {
    throw Error('Nexus-Verbindung ist ungültig. Neu verbinden.')
  }
  const payload = JSON.stringify({ version, token, request }) + '\n'
  if (Buffer.byteLength(payload) > 1024 * 1024) throw Error('Auftrag über 1 MiB. In kleinere Schritte aufteilen.')
  return new Promise((resolve, reject) => {
    const socket = createConnection(endpoint)
    const chunks = []
    let size = 0
    const lost = () => reject(Error('Keine Antwort von Nexus. Vor weiteren Änderungen Verbindung und Speicherstand prüfen.'))
    socket.setTimeout(46000, () => socket.destroy())
    socket.once('error', lost)
    socket.once('close', lost)
    socket.once('connect', () => socket.write(payload))
    socket.on('data', chunk => {
      size += chunk.length
      if (size > 24 * 1024 * 1024) return socket.destroy()
      chunks.push(chunk)
      if (!chunk.includes(10)) return
      try {
        const response = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!response.ok) reject(Error(response.error || 'Nexus hat den Auftrag abgelehnt.'))
        else resolve(response)
      } catch { lost() }
      socket.destroy()
    })
  })
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const result = await desktop(parseDesktop(process.argv.slice(2)))
    console.log(JSON.stringify(result))
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: error.message }))
    process.exitCode = 1
  }
}
