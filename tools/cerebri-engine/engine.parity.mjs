// This suite requires all three builds and runs in the dedicated parity job.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { cerebriPreview, verifyPreviewBuild } from './vite.mjs'

const core = createRequire(new URL('../../packages/nexus-core/package.json', import.meta.url))
const ts = core('tsx/cjs/api').require
const { findTimes } = ts('../../packages/nexus-core/src/planning/cerebri/localPreview.ts', import.meta.url)
const { emptyPlanningDocument } = ts('../../packages/nexus-core/src/planning/domain.ts', import.meta.url)
const bridge = fileURLToPath(new URL('../../../Nexus Cerebri Project/target/debug/cerebri-node-bridge' +
  (process.platform === 'win32' ? '.exe' : ''), import.meta.url))
const binary = readFileSync(new URL('./.cache/target/wasm32-unknown-unknown/release/nexus_cerebri_preview.wasm', import.meta.url))
const wasm = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
const js = await import('./.cache/target/compiled.mjs')
const native = input => JSON.parse(execFileSync(bridge, [input ? '--suggest' : '--describe-integration'], {input, maxBuffer: 16777216}))
function run(engine, input) {
  const bytes = Buffer.from(input)
  const address = engine.nexus_input()
  new Uint8Array(engine.memory.buffer, address, bytes.length).set(bytes)
  const length = engine.nexus_preview(bytes.length)
  return JSON.parse(Buffer.from(engine.memory.buffer, engine.nexus_output(), length).toString())
}

test('only the matching worker and Wasm pair is admitted, and only by opt-in', () => {
  delete process.env.NEXUS_CEREBRI_PREVIEW
  assert.equal(cerebriPreview(), false)
  process.env.NEXUS_CEREBRI_PREVIEW = '1'
  assert.ok(cerebriPreview())
  const source = readFileSync(new URL('./.cache/target/preview.mjs', import.meta.url))
  assert.throws(() => verifyPreviewBuild(source.subarray(1), binary), /worker mismatch/)
  assert.throws(() => verifyPreviewBuild(source, binary.subarray(1)), /worker mismatch/)
})

test('worker and Wasm admission profiles agree with native Rust', () => {
  for (const payload of ['', '{}', 'invalid', '{"operation":"CREATE"}']) {
    assert.deepEqual(run(js, payload), native(payload))
    assert.deepEqual(run(wasm, payload), native(payload))
  }
})

const range = (a,b) => ({ start: new Date(Date.UTC(2099, 0, 3, 0, a)).toISOString(), end: new Date(Date.UTC(2099, 0, 3, 0, b)).toISOString() })
function fixture() {
  const planning = emptyPlanningDocument('secret-workspace')
  const updated = '2020-01-01T10:00:00Z'
  const window = range(540,720)
  planning.availability = { coverage:'complete', updatedAt:updated, horizon:window, windows:[window], timeZone:'UTC', sourceIds:['secret-source'] }
  const task = { id:'secret-task', title:'private', desc:'private', status:'todo', priority:'mid', created:updated, updated }
  return { tasks:[task], planning, timeZone:'UTC', taskId:task.id, window, durationMinutes:30, current:()=>true }
}
const busy = (a,b) => ({ ...range(a,b), id:'secret-event', title:'private', revision:1, timeZone:'UTC', source:{kind:'manual'}, allDay:false })
const signal = () => new AbortController().signal
for (const [name,patch,expected] of [
  ['free', () => {}, 'solution'],
  ['busy and deadline', f => { f.planning.events.push(busy(540,600)); f.tasks[0].deadline=range(600,645).end }, 'solution'],
  ['fully occupied', f => f.planning.events.push(busy(540,720)), 'empty'],
  ['too short', f => { f.durationMinutes=181 }, 'empty'],
  ['search budget', f => {
    f.window=range(0,1440)
    Object.assign(f.planning.availability, { horizon:f.window, windows:[f.window] })
  }, 'solution'],
]) test(name + ' matches both forms of Rust, preserves order and never mutates', async () => {
  const f=fixture()
  patch(f)
  const before=JSON.stringify(f)
  let request
  const result=await findTimes(f,signal(),async input => { request=input; return run(js,input) })
  assert.ok(request)
  assert.doesNotMatch(request,/secret|private/)
  const envelope=JSON.parse(request).request
  assert.equal(envelope.operation,'FIND_SLOT')
  assert.equal(envelope.scope.max_mutations,0)
  assert.deepEqual(envelope.planning_capability.mutations,[])
  const truth=native(request)
  assert.deepEqual(run(wasm,request),truth)
  assert.deepEqual(run(js,request),truth)
  assert.equal(JSON.stringify(f),before)
  assert.equal(result.status,expected,JSON.stringify([result.status,truth.result.outcome,result.message]))
  if (result.status==='solution') {
    assert.deepEqual(result.slots,truth.result.candidates.map(item=>item.proposed.placements[0].range))
    assert.equal(result.bestFound,name==='search budget')
    assert.ok(result.isCurrent())
    f.planning.revision++
    assert.equal(result.isCurrent(),false)
  }
})

test('incomplete coverage, cancellation, stale data and malformed responses cannot yield times', async () => {
  for (const change of [f=>f.planning.revision++, f=>f.tasks[0].blocked=true,
    f=>f.planning.events.push(busy(550,580)), f=>f.planning.generation='other']) {
    const f=fixture()
    const result=await findTimes(f,signal(),async input => { change(f); return run(js,input) })
    assert.equal(result.status,'cancelled')
  }
  const f=fixture()
  let calls=0
  const unused=async()=>{calls++}
  assert.equal((await findTimes(f,AbortSignal.abort(),unused)).status,'cancelled')
  assert.equal((await findTimes(f,signal(),async()=>({}))).status,'error')
  assert.equal((await findTimes(f,signal(),async input=>{
    const response=run(js,input)
    response.request_id='other'
    return response
  })).status,'error')
  f.planning.availability.coverage='unknown'
  assert.equal((await findTimes(f,signal(),unused)).status,'error')
  assert.equal(calls,0)
})
