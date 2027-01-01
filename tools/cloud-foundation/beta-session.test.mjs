import { ProjectLinks } from '../../packages/nexus-core/src/cloud/projectLinks.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { BetaSession, savedLoginIssue } from '../../packages/nexus-core/src/cloud/betaSession.ts'
import { connectionRequest, identity, localScope, wholeWorkspaceRequest } from '../../packages/nexus-core/src/cloud/betaAccount.ts'

const space = { id: crypto.randomUUID(), name: 'Synthetische Inhalte' }
const auth = (role = 'developer', account = 'test-A') => ({ account, username: 'test', role, expiresAt: Date.now() + 600000 })
function fixture(initial = auth(), cache = new Map(), client = 'mobile', options) {
  const calls = []
  const storage = { getItem: key => cache.get(key) ?? null, setItem: (key, value) => cache.set(key, value), removeItem: key => cache.delete(key) }
  const done = Promise.withResolvers()
  const native = {
    profile: async () => ({ beta: true }),
    current: async () => initial,
    login: async () => initial,
    refresh: async () => initial,
    workspaces: async () => ({ items: [space] }),
    open: async ({workspace}) => {
      native.expectedRemote=workspace
      return { session:'fixture', device:null }
    },
    pair: async ({consent}) => { assert.equal(consent,true); calls.push('pair'); return {device:crypto.randomUUID()} },
    close: async () => { calls.push('close') },
    signOut: async () => { calls.push('logout') },
  }
  const session = new BetaSession(native, client, async ({ id }) => {
    calls.push(id)
    return {
      notes: () => [],
      start(channel) {
        assert.equal(channel.workspace, id)
        assert.equal(channel.remote, native.expectedRemote ?? space.id)
        assert.equal(channel.account, initial.account)
        calls.push('start')
        return () => { calls.push('stop') }
      },
      async save() { calls.push('save'); return true },
    }
  }, () => calls.push('lock'), done.resolve, storage, options && { ...options, links: new ProjectLinks(storage) })
  return { session, calls, native, done: done.promise, cache }
}

for (const client of ['main','mobile']) for (const role of ['developer','admin','owner']) {
  test(client+' · '+role+' authenticated workspace only, native revocation ends sync', async () => {
    const x = fixture(auth(role), new Map(), client)
    assert.equal((await x.session.begin(true)).role,role)
    assert.deepEqual((await x.session.list()).items,[space])
    const link = await x.session.connect(space,true)
    assert.deepEqual(x.calls,['pair',await localScope(client,'test-A',space.id),'start'])
    x.native.refresh = async () => { throw new Error('forbidden') }
    await assert.rejects(x.session.refresh(),/forbidden/)
    await x.done
    assert.deepEqual(x.calls.slice(-5),['stop','close','lock','save','logout'])
    assert.equal(link.signal.aborted,true)
    assert.deepEqual([...x.cache.values()],['1'])
  })
}

test('normal, Free, Pro and expired accounts do not open the editor',async () => {
  for (const role of ['user','free','pro','']) {
    const x = fixture(auth(role))
    await assert.rejects(x.session.begin(true),/forbidden/)
    assert.equal(x.calls.length,0)
  }
  assert.throws(() => identity({...auth(),expiresAt:Date.now()-1}),/unauthorized/)
})

test('login fails closed when the native profile is disabled',async () => {
  const x = fixture()
  x.native.profile = async () => ({beta:false})
  x.native.login = () => assert.fail('Unexpected login')
  await assert.rejects(x.session.begin(true),/forbidden/)
})

test('same remote workspace in two accounts or clients cannot select the same offline store',async () => {
  const a = fixture()
  await a.session.begin(true)
  await a.session.connect(space,true)
  const b = fixture(auth('developer','test-B'),a.cache)
  await b.session.begin()
  assert.equal((await b.session.list()).selected,undefined)
  await assert.rejects(b.session.connect(space,false),/unpaired/)
  await b.session.connect(space,true)
  assert.notEqual(a.calls[1],b.calls[1])
  assert.notEqual(a.calls[1],await localScope('main','test-A',space.id))
})

test('cold start requires the device to remain paired before resuming automatically',async () => {
  const x = fixture()
  await x.session.begin()
  await x.session.connect(space,true)
  const next = fixture(auth(),x.cache)
  await next.session.begin()
  assert.equal((await next.session.list()).selected.id,space.id)
  await assert.rejects(next.session.connect(space,false),/unpaired/)
  assert.deepEqual(next.calls,['close'])
  next.native.open = async () => ({session:'existing',device:crypto.randomUUID()})
  await next.session.connect(space,false)
  assert.equal(next.calls.includes('pair'),false)
  assert.equal(next.calls.at(-1),'start')
})

test('unauthorized account replacement and a late native open cannot start a second workspace',async () => {
  const x = fixture()
  await x.session.begin(true)
  x.native.refresh = async () => auth('admin','test-B')
  await assert.rejects(x.session.connect(space,true),/unauthorized/)
  assert.deepEqual(x.calls,['lock','logout'])
  const y = fixture()
  await y.session.begin(true)
  y.native.open = async () => {
    await y.session.exit('logout')
    return {session:'late',device:null}
  }
  await assert.rejects(y.session.connect(space,true),/expired/)
  assert.deepEqual(y.calls,['lock','logout','close'])
})

test('ChatGPT approval projects explicit notes, enforces limits and grants no implicit access', () => {
  const notes = Array.from({length:33},(_,i) => ({id:'n'+i,title:'Fixture'}))
  const ids = notes.map(x => x.id)
  assert.deepEqual(connectionRequest(['drafts:write'],ids,notes),{scopes:['drafts:write'],noteIds:[]})
  assert.deepEqual(connectionRequest(['notes:create'],['n0'],notes),{scopes:['notes:create'],noteIds:[]})
  assert.deepEqual(connectionRequest(['notes:read','notes:write'],['n1','n1'],notes).noteIds,['n1'])
  assert.equal(connectionRequest(['notes:read'],ids.slice(0,32),notes).noteIds.length,32)
  assert.throws(()=>connectionRequest(['notes:read'],ids,notes),/selection/)
  assert.throws(()=>connectionRequest(['notes:read'],['deleted'],notes),/selection/)
  assert.throws(()=>connectionRequest(['notes:write'],['n0'],notes),/permissions/)
  assert.throws(()=>connectionRequest(['admin'],[],notes),/permissions/)
})

test('full workspace sharing is explicit and never inferred from an empty selection',()=>{
  const {scopes,workspaceWide,noteIds}=wholeWorkspaceRequest()
  assert.equal(workspaceWide,true)
  assert.deepEqual(noteIds,[])
  assert.deepEqual(new Set(scopes),new Set(['notes:read','notes:write','planning:propose','notes:create']))
  assert.throws(()=>connectionRequest(scopes,[],[]),/selection/)
  assert.equal(connectionRequest(scopes,['ok'],[{id:'ok',title:'test'}]).workspaceWide,undefined)
})

const local = { id: 'local', name: space.name }
function projectFixture(cache = new Map(), initial = auth(), options = { project:local }) {
  const x = fixture(initial,cache,'main',{ auto:false, dismiss: () => x.calls.push('dismiss'), ...options })
  x.native.workspaces = async () => ({items:[]})
  x.native.createWorkspace = async ({account,name,id}) => {
    assert.equal(account,initial.account)
    assert.equal(name,space.name)
    x.calls.push('create')
    return {id,name}
  }
  return x
}

test('existing local project stays local until a new destination is explicitly created', async () => {
  const x = projectFixture()
  await x.session.begin()
  await assert.rejects(x.session.connect(space,true),/unpaired/)
  assert.deepEqual(x.calls,[])
  const created = await x.session.createProject(local.name)
  await assert.rejects(x.session.createProject(local.name),/scope/)
  await assert.rejects(x.session.connect(created,false),/unpaired/)
  await x.session.connect(created,true)
  const scope = await localScope('main','test-A',created.id)
  assert.deepEqual(x.calls,['create','pair',scope,'start'])
  const stored = JSON.stringify([...x.cache])
  for (const secret of ['test-A',created.id,space.name]) assert.ok(!stored.includes(secret))
  await x.session.exit('pause')
  assert.deepEqual(x.calls.slice(-4),['stop','close','save','dismiss'])
  const next = projectFixture(x.cache)
  await next.session.begin()
  await assert.rejects(next.session.connect(created,false),/unpaired/)
  await next.session.connect(created,true)
  assert.equal(next.calls.at(-1),'start')
})

test('verified paired device resumes the same project, account and project changes fail closed', async () => {
  const x = projectFixture()
  await x.session.begin()
  const created = await x.session.createProject(space.name)
  await x.session.connect(created,true)
  const next = projectFixture(x.cache)
  next.native.expectedRemote = created.id
  next.native.workspaces = async () => ({items:[created]})
  next.native.open = async () => ({session:'fixture',device:crypto.randomUUID()})
  await next.session.begin()
  await next.session.connect((await next.session.list()).selected,false)
  assert.equal(next.calls.at(-1),'start')
  assert.ok(!next.calls.includes('pair'))
  for (const other of [projectFixture(x.cache,auth('owner','test-B')),
    projectFixture(x.cache,auth(),{project:{id:crypto.randomUUID(),name:space.name}})]) {
    other.native.workspaces = next.native.workspaces
    await other.session.begin()
    assert.equal((await other.session.list()).selected,undefined)
    await assert.rejects(other.session.connect(created,true),/unpaired/)
    assert.deepEqual(other.calls,[])
  }
  await next.session.exit('revoked')
  assert.equal(next.session.main.links.get(local.id).paused,true)
  assert.ok(!next.calls.includes('lock'))
})

test('cloud selection routes linked entries to the original instead of a second replica', async () => {
  const x = projectFixture()
  await x.session.begin()
  const created=await x.session.createProject(space.name)
  const selected = []
  const chooser = projectFixture(x.cache,auth(),{ openLocal: id => selected.push(id) })
  await chooser.session.begin()
  await assert.rejects(chooser.session.connect(created,true),/unpaired/)
  assert.equal(await chooser.session.openOriginal(created),true)
  assert.deepEqual(selected,['local'])
  assert.deepEqual(chooser.calls,['dismiss'])
})

test('iOS local workspace keeps its store on pause and the picker returns to that original',async()=>{
  const cache=new Map()
  const user={...auth('admin'),agentPlanTier:'admin'}
  const x=fixture(user,cache,'mobile',{mobile:true,project:local,dismiss:()=>x.calls.push('dismiss')})
  x.native.workspaces=async()=>({items:[]})
  x.native.createWorkspace=async({id,name})=>({id,name})
  assert.equal((await x.session.begin()).agentPlanTier,'admin')
  await assert.rejects(x.session.connect(space,true),/unpaired/)
  const created=await x.session.createProject(space.name)
  await x.session.connect(created,true)
  assert.equal(x.session.main.links.get('local').paused,false)
  await x.session.exit('pause')
  assert.deepEqual(x.calls.slice(-4),['stop','close','save','dismiss'])
  assert.equal(x.session.main.links.get('local').paused,true)
  const selected=[]
  const picker=fixture(user,cache,'mobile',{mobile:true,openLocal:id=>selected.push(id),dismiss:()=>{}})
  await picker.session.begin()
  await assert.rejects(picker.session.connect(created,true),/unpaired/)
  assert.equal(await picker.session.openOriginal(created),true)
  assert.deepEqual(selected,['local'])
})

test('same-name remote never merges, damaged or unwritable association blocks sync', async () => {
  const x = projectFixture()
  await x.session.begin()
  x.native.workspaces = async () => ({items:[space]})
  x.native.createWorkspace = async () => space // backend substituted another workspace with the same name
  await assert.rejects(x.session.createProject(space.name),/scope/)
  assert.ok(!x.calls.includes('start'))
  const damaged = new ProjectLinks({getItem: () => '[{}]'})
  assert.throws(() => damaged.get('local'),/storage/)
  const full = new ProjectLinks({getItem: () => null, setItem: () => { throw Error('full') }})
  assert.throws(() => full.reserve('local',crypto.randomUUID()),/full/)
})

for (const client of ['main','mobile']) test(client+' · picker remembers only a current, account-local choice without resuming sync', async () => {
  const cache = new Map()
  const options = { mobile: client==='mobile', dismiss() {} }
  const first = fixture(auth(),cache,client,options)
  await first.session.begin()
  await first.session.connect(space,true)
  await first.session.exit('workspace')
  assert.deepEqual([...cache.values()],[await localScope(client,'test-A',space.id)])
  const other = {id:crypto.randomUUID(),name:space.name}
  const next = fixture(auth(),cache,client,options)
  next.native.workspaces = async () => ({items:[other,space]})
  await next.session.begin()
  const result = await next.session.list()
  assert.equal(result.lastChoice,space)
  assert.equal(result.selected,undefined)
  await assert.rejects(() => next.session.connect(space,false),/unpaired/)
  assert.deepEqual(next.calls,[])
  next.native.workspaces = async () => ({items:[other]})
  assert.equal((await next.session.list()).lastChoice,undefined)
  const changed = fixture(auth('developer','test-B'),cache,client,options)
  await changed.session.begin()
  assert.equal((await changed.session.list()).lastChoice,undefined)
  await next.session.exit('logout')
  assert.deepEqual([...cache.values()],['1'])
})

for (const client of ['main','mobile']) for (const fail of ['before','after','network']) {
  test(client+' · resume an interrupted project exactly once · '+fail, async () => {
    const cache=new Map(), remote=new Map(), writes=[]
    let interrupted=true
    const store=cache.set.bind(cache)
    cache.set=(k,v)=>{
      if (interrupted && ((fail==='before' && k.startsWith('nx-cloud-create')) ||
          (fail==='after' && k==='nx-main-cloud-projects-v1'))) throw Error('QuotaExceededError')
      return store(k,v)
    }
    const start=async (user=auth(),project=local)=>{
      const x=fixture(user,cache,client,{mobile:client==='mobile',project,dismiss(){}})
      x.native.workspaces=async()=>({items:[...remote.values()]})
      x.native.createWorkspace=async({id,name})=>{
        assert.match(id,/^[a-f0-9-]{36}$/)
        writes.push(id)
        remote.set(id,{id,name})
        if(interrupted && fail==='network')throw Error('offline')
        return remote.get(id)
      }
      await x.session.begin()
      return x
    }
    const a=await start()
    await assert.rejects(a.session.createProject(space.name),/storage|setup-incomplete|offline/)
    assert.equal(remote.size,fail==='before'?0:1)
    assert.equal(a.calls.length,0)
    assert.equal(a.session.main.links.get(local.id),undefined)
    assert.equal((await (await start(auth('owner','test-B'))).session.list()).pending,undefined)
    assert.equal((await (await start(auth(),{...local,id:crypto.randomUUID()})).session.list()).pending,undefined)
    const b=await start()
    if(fail!=='before'){
      const state=await b.session.list()
      assert.equal(state.pending.id,writes[0])
      assert.equal(state.pending.name,space.name)
      assert.equal(state.selected,undefined)
      await assert.rejects(b.session.createProject('anderes Projekt'),/setup-name/)
      await assert.rejects(b.session.connect(remote.get(writes[0]),true),/unpaired/)
      for (const secret of ['test-A',writes[0],space.name]) assert.ok(!JSON.stringify([...cache]).includes(secret))
    }
    interrupted=false
    const created=await b.session.createProject(space.name)
    assert.equal(new Set(writes).size,1)
    assert.equal(remote.size,1)
    assert.equal((await b.session.list()).pending,undefined)
    assert.equal(b.session.main.links.get(local.id).paused,true)
    await b.session.connect(created,true)
    assert.equal(b.calls.at(-1),'start')
  })
}

test('opening Mobile without a saved session is neutral and never initiates login', async () => {
  for (const empty of [null, undefined, {}]) {
    const { session, native } = fixture()
    native.current = async () => empty
    native.login = async () => assert.fail('Unexpected interactive login')
    assert.equal(await session.begin(), null)
  }
  const { session, native } = fixture()
  native.current = async () => ({ account: 'partial' })
  await assert.rejects(session.begin(), /unauthorized/)
  native.login = async () => ({})
  await assert.rejects(session.begin(true), /unauthorized/)
})

test('temporary vault or network errors allow retry without re-enrollment', async () => {
  for (const code of ['offline', 'keychain', 'storage-read', 'unavailable', 'unknown-detail']) {
    const { session, native } = fixture()
    native.current = async () => { throw new Error(code) }
    native.login = async () => assert.fail('Did not request login')
    await assert.rejects(session.begin(), error => {
      const issue = savedLoginIssue(error)
      assert.equal(issue.retry, true)
      if (code === 'unknown-detail') {
        assert.match(issue.hint, /gespeicherte Anmeldung/)
        assert.doesNotMatch(issue.hint, /unknown-detail/)
      }
      return true
    })
    native.current = async () => auth()
    assert.equal((await session.begin()).account, 'test-A')
  }
})

test('#593 returning from consent shares one identity check and never caches failures', async () => {
  const account=auth()
  const {session,native}=fixture(account)
  await session.begin()
  const grantCheck=Promise.withResolvers()
  let calls=0
  native.refresh=()=>{ calls++; return grantCheck.promise }
  const returning=Promise.allSettled([session.refresh(),session.refresh(),session.refresh()])
  grantCheck.reject(new Error('offline'))
  assert.deepEqual((await returning).map(r=>r.reason.message),['offline','offline','offline'])
  assert.equal(calls,1)
  native.refresh=async()=>{ calls++; return account }
  assert.equal((await session.refresh()).account,account.account)
  assert.equal(calls,2)
})

test('#593 a shared check cannot restore a session after a workspace switch', async () => {
  const account=auth()
  const {session,native}=fixture(account)
  await session.begin()
  const pending=Promise.withResolvers()
  native.refresh=()=>pending.promise
  const returning=Promise.allSettled([session.refresh(),session.refresh()])
  await session.exit('switch')
  pending.resolve(account)
  assert.deepEqual((await returning).map(r=>r.reason.message),['unauthorized','unauthorized'])
})

test('expired saved login asks for a fresh login, not a new ChatGPT grant', () => {
  for (const code of ['expired','unauthorized']) {
    const issue = savedLoginIssue({ code })
    assert.equal(issue.retry, false)
    assert.match(issue.hint, /erneut an/)
  }
  assert.equal(savedLoginIssue({code:'forbidden'}).retry, false)
})

for (const client of ['main','mobile']) test(client+' · throttle workspace reads only until the advertised retry time', async t => {
  t.mock.timers.enable({ apis:['Date'], now:1700000000000 })
  const { session, native } = fixture(auth(), new Map(), client)
  await session.begin()
  let calls = 0
  native.workspaces = async () => {
    calls++
    if (calls === 1) throw Object.assign(Error('rate_limited'), client === 'mobile'
      ? { data:{retryAfterSeconds:8} } : { retryAfterSeconds:8 })
    if (calls === 2) throw Error('full')
    return { items:[space] }
  }
  await assert.rejects(session.list(), /rate_limited/)
  t.mock.timers.tick(1001)
  await assert.rejects(session.list(), {message:'rate_limited', retryAfterSeconds:7})
  t.mock.timers.tick(6998)
  await assert.rejects(session.list(), {message:'rate_limited', retryAfterSeconds:1})
  assert.equal(calls,1)
  t.mock.timers.tick(1)
  await assert.rejects(session.list(), /full/)
  assert.deepEqual((await session.list()).items, [space])
  assert.equal(calls,3)
})

test('project recovery respects the list cooldown before checking the previous destination', async t => {
  t.mock.timers.enable({ apis:['Date'], now:1700000000000 })
  const { session, native } = projectFixture()
  await session.begin()
  let reads = 0
  const writes = []
  native.workspaces = async () => {
    reads++
    if (reads === 2) throw Object.assign(Error('rate_limited'), { retryAfterSeconds:8 })
    return { items:writes.length ? [writes[0]] : [] }
  }
  native.createWorkspace = async ({id,name}) => {
    writes.push({id,name})
    if (writes.length === 1) throw Error('offline')
    return {id,name}
  }
  await assert.rejects(session.createProject(local.name), /offline/)
  await assert.rejects(session.list(), /rate_limited/)
  t.mock.timers.tick(7999)
  await assert.rejects(session.createProject(local.name), { message:'rate_limited', retryAfterSeconds:1 })
  assert.equal(reads,2)
  assert.equal(writes.length,1)
  t.mock.timers.tick(1)
  const recovered = await session.createProject(local.name)
  assert.equal(reads,3)
  assert.deepEqual(recovered,writes[0])
  assert.deepEqual(writes,[recovered,recovered])
})
