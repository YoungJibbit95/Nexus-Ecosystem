import { ProjectLinks } from '../../packages/nexus-core/src/cloud/projectLinks.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { BetaSession } from '../../packages/nexus-core/src/cloud/betaSession.ts'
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
    open: async () => ({ session:'fixture', device:null }),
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
        assert.equal(channel.remote, space.id)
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
  x.native.createWorkspace = async ({account,name}) => {
    assert.equal(account,initial.account)
    assert.equal(name,space.name)
    x.calls.push('create')
    return space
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
  const scope = await localScope('main','test-A',space.id)
  assert.deepEqual(x.calls,['create','pair',scope,'start'])
  const stored = JSON.stringify([...x.cache])
  for (const secret of ['test-A',space.id,space.name]) assert.ok(!stored.includes(secret))
  await x.session.exit('pause')
  assert.deepEqual(x.calls.slice(-4),['stop','close','save','dismiss'])
  const next = projectFixture(x.cache)
  await next.session.begin()
  await assert.rejects(next.session.connect(space,false),/unpaired/)
  await next.session.connect(space,true)
  assert.equal(next.calls.at(-1),'start')
})

test('verified paired device resumes the same project, account and project changes fail closed', async () => {
  const x = projectFixture()
  await x.session.begin()
  await x.session.connect(await x.session.createProject(space.name),true)
  const next = projectFixture(x.cache)
  next.native.workspaces = async () => ({items:[space]})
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
    await assert.rejects(other.session.connect(space,true),/unpaired/)
    assert.deepEqual(other.calls,[])
  }
  await next.session.exit('revoked')
  assert.equal(next.session.main.links.get(local.id).paused,true)
  assert.ok(!next.calls.includes('lock'))
})

test('cloud selection routes linked entries to the original instead of a second replica', async () => {
  const x = projectFixture()
  await x.session.begin()
  await x.session.createProject(space.name)
  const selected = []
  const chooser = projectFixture(x.cache,auth(),{ openLocal: id => selected.push(id) })
  await chooser.session.begin()
  await assert.rejects(chooser.session.connect(space,true),/unpaired/)
  assert.equal(await chooser.session.openOriginal(space),true)
  assert.deepEqual(selected,['local'])
  assert.deepEqual(chooser.calls,['dismiss'])
})

test('iOS local workspace keeps its store on pause and the picker returns to that original',async()=>{
  const cache=new Map()
  const user={...auth('admin'),agentPlanTier:'admin'}
  const x=fixture(user,cache,'mobile',{mobile:true,project:local,dismiss:()=>x.calls.push('dismiss')})
  x.native.workspaces=async()=>({items:[]})
  x.native.createWorkspace=async()=>space
  assert.equal((await x.session.begin()).agentPlanTier,'admin')
  await assert.rejects(x.session.connect(space,true),/unpaired/)
  await x.session.connect(await x.session.createProject(space.name),true)
  assert.equal(x.session.main.links.get('local').paused,false)
  await x.session.exit('pause')
  assert.deepEqual(x.calls.slice(-4),['stop','close','save','dismiss'])
  assert.equal(x.session.main.links.get('local').paused,true)
  const selected=[]
  const picker=fixture(user,cache,'mobile',{mobile:true,openLocal:id=>selected.push(id),dismiss:()=>{}})
  await picker.session.begin()
  await assert.rejects(picker.session.connect(space,true),/unpaired/)
  assert.equal(await picker.session.openOriginal(space),true)
  assert.deepEqual(selected,['local'])
})

test('same-name remote never merges, damaged or unwritable association blocks sync', async () => {
  const x = projectFixture()
  await x.session.begin()
  x.native.workspaces = async () => ({items:[space]})
  await assert.rejects(x.session.createProject(space.name),/scope/)
  assert.ok(!x.calls.includes('start'))
  const damaged = new ProjectLinks({getItem: () => '[{}]'})
  assert.throws(() => damaged.get('local'),/storage/)
  const full = new ProjectLinks({getItem: () => null, setItem: () => { throw Error('full') }})
  assert.throws(() => full.reserve('local',crypto.randomUUID()),/full/)
})
