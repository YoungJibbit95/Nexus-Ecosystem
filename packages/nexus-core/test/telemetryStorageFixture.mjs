import assert from 'node:assert/strict'

// A serialized object store. Requests run before commit, and aborted transactions
// discard their writes. Tests can inject an abort after a successful write request.
export function storage(t, { version = 0 } = {}) {
  const rows = new Map()
  const profile = new Map()
  const fixture = { rows, profile, opens: 0, abortWrite: false, abortWrites: 0, version, createdStores: [] }
  const stores = { scopes: rows, profile }
  const schema = new Set(version ? Object.keys(stores) : [])
  const db = {
    createObjectStore(name) {
      assert.ok(!schema.has(name))
      schema.add(name)
      fixture.createdStores.push(name)
      return { createIndex() {} }
    },
    transaction(_, mode) {
      const tx = {}
      let stopped = false
      let writes
      const tasks = []
      const request = read => {
        const req = {}
        tasks.push(() => { req.result = read(); req.onsuccess?.() })
        return req
      }
      tx.abort = () => { stopped = true }
      tx.objectStore = name => ({
        openCursor: scope => request(() => writes[name].has(scope) ? {
          value: structuredClone(writes[name].get(scope)),
          update: value => writes[name].set(scope, structuredClone(value)),
          delete: () => writes[name].delete(scope),
        } : null),
        count: () => request(() => writes[name].size),
        delete: scope => writes[name].delete(scope),
        add: (value, scope) => {
          assert.ok(!writes[name].has(scope))
          writes[name].set(scope, structuredClone(value))
        },
        index: index => ({
          openKeyCursor: () => request(() => {
            const [oldest] = [...writes[name]].sort((a, b) => a[1][index] - b[1][index])
            return oldest ? { key: oldest[1][index], primaryKey: oldest[0] } : null
          }),
        }),
      })
      queueMicrotask(() => {
        writes = { scopes: new Map(rows), profile: new Map(profile) }
        while (tasks.length && !stopped) tasks.shift()()
        if (mode === 'readwrite' && fixture.abortWrite) { fixture.abortWrite = false; stopped = true }
        if (mode === 'readwrite' && fixture.abortWrites > 0) { fixture.abortWrites--; stopped = true }
        if (stopped) return tx.onabort()
        if (mode === 'readwrite') {
          for (const [name, store] of Object.entries(stores)) {
            store.clear()
            for (const [id, value] of writes[name]) store.set(id, value)
          }
        }
        tx.oncomplete()
      })
      return tx
    },
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {
    open(_name, requestedVersion) {
      fixture.opens++
      const req = { result: db }
      queueMicrotask(() => {
        if (requestedVersion < fixture.version) {
          req.error = new DOMException('Older schema', 'VersionError')
          req.onerror()
          return
        }
        if (requestedVersion > fixture.version) {
          req.onupgradeneeded?.({ oldVersion: fixture.version })
          fixture.version = requestedVersion
        }
        req.onsuccess()
      })
      return req
    },
  } })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'indexedDB', descriptor)
    else delete globalThis.indexedDB
  })
  return fixture
}
