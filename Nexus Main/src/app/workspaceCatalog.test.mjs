import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findWorkspaceDirectory, localWorkspace, readWorkspaceCatalog, saveWorkspaceEntry } from './workspaceCatalog.ts'
import { selectWorkspaceScope, workspaceStorageKey } from './workspaceScope.ts'

const first = '4a043ae1-085a-4835-9215-596c0ccb74bf'
const second = 'deaafad4-8190-409e-8533-552f3138e950'
const fakeStorage = () => {
  const values = new Map()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('the startup catalog stores metadata and resumes one entry per workspace', () => {
  const storage = fakeStorage()
  const directory = 'F:\\Projects\\Nexus'
  const entry = { id: first, name: 'Ordner', directory, openedAt: '2026-12-01', pendingImport: true }
  saveWorkspaceEntry(storage, localWorkspace)
  assert.deepEqual(readWorkspaceCatalog(storage), [])
  saveWorkspaceEntry(storage, entry)
  saveWorkspaceEntry(storage, { id: second, name: 'Leer', openedAt: '2026-12-02' })
  assert.equal(findWorkspaceDirectory(readWorkspaceCatalog(storage), 'f:/projects/nexus/').id, first)
  saveWorkspaceEntry(storage, { ...entry, openedAt: '2026-12-04', pendingImport: undefined })
  const entries = readWorkspaceCatalog(storage)
  assert.deepEqual(entries.map(item => item.id), [first, second])
  assert.equal(entries[0].pendingImport, undefined)
})

test('store keys keep legacy data accessible and cannot switch mid-session', () => {
  assert.equal(workspaceStorageKey('nx-app-v3'), 'nx-app-v3')
  selectWorkspaceScope({ id: first, name: 'Getrennt' })
  assert.equal(workspaceStorageKey('nx-app-v3'), 'nx-app-v3:workspace:' + first)
  assert.throws(() => selectWorkspaceScope({ id: second, name: 'Anderer Workspace' }), /Neustart/)
})
