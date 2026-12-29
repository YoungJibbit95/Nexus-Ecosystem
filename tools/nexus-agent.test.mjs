import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rmdir, writeFile, readFile } from 'node:fs/promises'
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
