import { localScope, type Client, type Workspace } from './betaAccount.ts'

type Port = Pick<Storage,'getItem'|'setItem'|'removeItem'>
const zero = '00000000-0000-0000-0000-000000000000'
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

// An interrupted create can be repeated after a restart. No account, title,
// remote ID or path is stored. The durable association still requires reserve().
export async function projectIntent(storage:Port, client:Client, account:string, local:string) {
  const owner = JSON.stringify(['create-project-v1',account,local])
  const key = 'nx-cloud-create-v1:' + await localScope(client,owner,zero)
  const fingerprint = (name:string) => localScope(client,JSON.stringify([owner,name]),zero)
  function read() {
    try {
      const raw = storage.getItem(key)
      if (raw === null) return
      const {salt,tag} = JSON.parse(raw)
      if (typeof salt==='string' && uuid.test(salt) && typeof tag==='string' && uuid.test(tag)) {
        return {salt,tag,raw}
      }
    } catch { /* Fail closed if a pending association cannot be read. */ }
    throw Error('storage-read')
  }
  const destination = ({salt,tag}:{salt:string,tag:string}) =>
    localScope(client,JSON.stringify([owner,tag]),salt)
  return {
    async pending(items:Workspace[]) {
      const row = read()
      if (!row) return
      const id = await destination(row)
      const found = items.find(w=>w.id===id)
      if (found && await fingerprint(found.name)!==row.tag) throw Error('conflict')
      return {id,name:found?.name}
    },
    async begin(name:string, items:Workspace[]) {
      const tag = await fingerprint(name)
      const saved = read()
      if (saved && saved.tag!==tag) throw Error('setup-name')
      if (!saved) {
        try {
          storage.setItem(key,JSON.stringify({salt:crypto.randomUUID(),tag}))
        } catch { throw Error('storage') }
      }
      const row = read()
      if (!row || row.tag!==tag) throw Error('storage')
      const id = await destination(row)
      if (read()?.raw!==row.raw) throw Error('conflict')
      const found = items.find(w=>w.id===id)
      if (found && (!saved || found.name!==name)) throw Error('scope')
      return {
        id,
        verify(){ if (read()?.raw!==row.raw) throw Error('conflict') },
        finish(){
          try { if (read()?.raw===row.raw) storage.removeItem(key) }
          catch { /* A committed link always takes precedence. */ }
        },
      }
    },
  }
}
