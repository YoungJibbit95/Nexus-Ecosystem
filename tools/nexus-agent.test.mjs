import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rmdir, rm, writeFile, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createConnection } from 'node:net'
import { once } from 'node:events'
import { parseDesktop, desktop } from './nexus-desktop-client.mjs'
import { listen, safeName, workspacePath } from '../Nexus Main/electron/agent-bridge.cjs'
import { cleanSegment, ensureFolder, folderPaths, encodeDocument, decodeDocument, patchItem } from '../packages/nexus-core/src/workspace/documents.ts'

const output = resolve(import.meta.dirname, '../../.workspace-maintenance', new Date().toISOString().slice(0, 10), 'nexus-live')
await mkdir(output, { recursive: true })
const dir = await mkdtemp(join(output, 'protocol-'))
const now = '2026-12-13T10:00:00Z'

test('Desktop client rejects missing targets and unintended options', () => {
  for (const args of [['edit'], ['open','--name','A','--name','B'], ['read','--workspace','w'], ['list','--workspace','w','--offset','-1'], ['save','--workspace','w','--accept-notices'], ['status','--exec','foo']]) {
    assert.throws(() => parseDesktop(args))
  }
  assert.deepEqual(parseDesktop(['list','--workspace','w','--offset','50']), { action: 'list', workspace: 'w', offset: 50 })
})

test('A missing local grant recommends only the scope needed by the action', async () => {
  const absent = join(dir, 'absent')
  for (const action of ['status', 'read', 'list', 'edit', 'open', 'workspaces', 'create', 'home']) {
    const folder = ['open', 'workspaces', 'create', 'home'].includes(action)
    await assert.rejects(desktop({ action }, absent), error => {
      assert.equal(error.reason, 'local_session_missing')
      assert.equal(error.scope, folder ? 'folder' : 'workspace')
      assert.match(error.message, folder ? /Agenten-Ordner freigeben/ : /Dateien → Agent verbinden/)
      assert.doesNotMatch(error.message, folder ? /Dateien/ : /Agenten-Ordner/)
      return true
    })
  }
})

test('Malformed and unreadable local descriptors never expose their contents', async () => {
  const directory = await mkdtemp(join(output, 'descriptor-'))
  const file = join(directory, 'session.json')
  try {
    for (const text of ['{"private-fixture"', 'null', '{"token":"private-fixture","version":1}']) {
      await writeFile(file, text)
      await assert.rejects(desktop({ action: 'status' }, directory), error => {
        assert.equal(error.reason, 'local_session_invalid')
        assert.doesNotMatch(error.message, /private-fixture|session\.json/)
        return true
      })
    }
  } finally {
    await rm(file, { force: true })
    await rmdir(directory)
  }
  const unreadable = await mkdtemp(join(output, 'unreadable-'))
  await mkdir(join(unreadable, 'session.json'))
  try {
    await assert.rejects(desktop({ action: 'status' }, unreadable), { reason: 'local_session_unreadable' })
  } finally {
    await rmdir(join(unreadable, 'session.json'))
    await rmdir(unreadable)
  }
})

test('Status reflects grant and revocation, keeping unreachable sessions distinct', async () => {
  const directory = await mkdtemp(join(process.platform === 'win32' ? output : '/tmp', 'nx-status-'))
  const file = join(directory, 'session.json')
  const status = () => desktop({ action: 'status' }, directory)
  try {
    await assert.rejects(status(), { reason: 'local_session_missing' })
    const reply = { ok: true, screen: 'workspace', workspace: 'local-test', name: 'Test' }
    const stop = await listen(async () => reply, directory)
    let descriptor
    try {
      descriptor = await readFile(file)
      assert.deepEqual(await status(), reply)
    } finally { stop() }
    await assert.rejects(status(), { reason: 'local_session_missing' })
    await writeFile(file, descriptor, { mode: 0o600 })
    await assert.rejects(status(), { reason: 'local_session_unreachable' })
  } finally {
    await rm(file, { force: true })
    await rmdir(directory)
  }
})

test('A lost reply after connection does not suggest a new grant or retry a write', async () => {
  const directory = await mkdtemp(join(process.platform === 'win32' ? output : '/tmp', 'nx-reply-'))
  let count = 0
  const stop = await listen(async () => { count++; return undefined }, directory)
  try {
    await assert.rejects(desktop({ action: 'edit' }, directory), error => {
      assert.equal(error.reason, 'local_response_missing')
      assert.equal(error.scope, undefined)
      assert.match(error.message, /Speicherstand prüfen/)
      return true
    })
    assert.equal(count, 1)
  } finally { stop(); await rmdir(directory) }
})

test('Only safe immediate child directories containing existing runtimes can be opened', async () => {
  for (const name of ['', '.', '..', 'a/b', '\\path', 'aux.txt', 'LPT1', 'hidden.', 'C:folder', '.foo']) assert.equal(safeName(name), false)
  const target = workspacePath(dir, 'Übersicht', true)
  assert.throws(() => workspacePath(dir, 'Übersicht', false))
  assert.throws(() => workspacePath(dir, 'Übersicht', true))
  await mkdir(join(target, 'state'))
  await writeFile(join(target, 'state/runtime.json'), '{}')
  assert.equal(workspacePath(dir, 'Übersicht', false), target)
})

test('Local session limits actions, validates credentials and revokes discovery', async t => {
  // Unix socket names include the directory and must fit sockaddr_un.
  // Keep the private descriptor beside a short, uniquely owned test socket.
  const dir = await mkdtemp(join(process.platform === 'win32' ? output : '/tmp', 'nx-ipc-'))
  t.after(() => rmdir(dir))
  let count = 0
  const stop = await listen(async request => { count++; return { ok: true, request } }, dir)
  try {
    assert.deepEqual((await desktop({ action: 'status' }, dir)).request, { action: 'status' })
    await assert.rejects(desktop({ action: 'other' }, dir), /Ungültig/)
    await assert.rejects(desktop({ action: 'list', query: 'x'.repeat(1024 * 1024) }, dir), /1 MiB/)
    const { endpoint } = JSON.parse(await readFile(join(dir, 'session.json'), 'utf8'))
    const socket = createConnection(endpoint)
    socket.write(JSON.stringify({ version: 1, token: 'invalid', request: { action: 'status' } }) + '\n')
    assert.equal(JSON.parse((await once(socket, 'data'))[0].toString()).ok, false)
    socket.destroy()
    assert.equal(count, 1)
  } finally { stop() }
  await assert.rejects(desktop({ action: 'status' }, dir))
})

test('Stable nested folder identities, duplicate names, reserved names and cycles', () => {
  const folders = []
  const id = ensureFolder(folders, 'Atlas/Planung', now)
  assert.equal(ensureFolder(folders, 'atlas/Planung', now), id)
  assert.equal(folderPaths(folders).get(id), 'Atlas/Planung')
  assert.equal(cleanSegment('A: B'), 'A- B')
  assert.throws(() => ensureFolder([], 'A/../B', now))
  assert.throws(() => ensureFolder([], 'A//B', now))
  assert.throws(() => ensureFolder([], 'A/con', now))
  assert.throws(() => folderPaths([{ id: 'loop', parentId: 'loop', name: 'loop' }]))
})

test('Typed JSON preserves relations and rejects invalid identities, fields and time ranges', () => {
  const task = { id: 't', title: 'Release', status: 'todo', priority: 'mid', dependsOnTaskIds: ['a'] }
  const raw = encodeDocument('tasks', task)
  assert.deepEqual(JSON.parse(raw).context.dependsOnTaskIds, ['a'])
  const fields = decodeDocument('tasks', 't', raw, task)
  assert.equal(patchItem('tasks', task, { ...fields, status: 'doing' }, now).status, 'doing')
  assert.throws(() => decodeDocument('tasks', 'other', raw))
  assert.throws(() => decodeDocument('tasks', 't', raw.replace('"a"', '"b"'), task))
  assert.throws(() => decodeDocument('tasks', 't', raw.replace('"version": 1', '"version": 9')))
  assert.throws(() => patchItem('tasks', task, { id: 'x' }, now))
  assert.throws(() => patchItem('tasks', task, { status: 'x' }, now))
  assert.throws(() => patchItem('tasks', task, { deadline: '2027-02-29', deadlineTimeZone: 'UTC' }, now))
  assert.throws(() => patchItem('events', { id: 'e' }, { start: now, end: now, timeZone: 'UTC' }, now))
  assert.throws(() => patchItem('canvases', { id: 'c', nodes: [] }, { connections: [{ fromId: 'missing', toId: 'x' }] }, now))
  assert.equal(encodeDocument('notes', { id: 'n', content: '# Hallo\n' }), '# Hallo\n')
})
