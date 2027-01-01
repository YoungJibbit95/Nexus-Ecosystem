import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canvasImageInput, editCanvasImage } from '../../packages/nexus-core/src/canvas/canvasImageInput.ts'
import { createReplica } from '../../packages/nexus-core/src/cloud/replica.ts'

const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const link = 'https://example.invalid/private.png'

test('only empty and embedded syncable sources auto-save in the inspector', () => {
  for (const source of ['', image, ...['png', 'jpeg', 'webp'].map(type => 'data:image/' + type + ';base64,QQ==')]) {
    assert.equal(canvasImageInput(source), 'sync')
  }
  assert.equal(canvasImageInput(link), 'local')
  for (const source of ['https://', 'http://example.invalid', 'https://user:pass@example.invalid',
    'https://bad host', 'file:///local.png', 'data:image/svg+xml;base64,QQ==', 'data:image/png;base64,']) {
    assert.equal(canvasImageInput(source), 'invalid')
  }
  assert.equal(canvasImageInput(image, image.length), 'sync')
  const original = image
  const reject = () => assert.fail('must retain the original image until confirmation')
  assert.equal(editCanvasImage(original, link, reject).kind, 'local')
  assert.equal(editCanvasImage(original, 'file:///local.png', reject).kind, 'invalid')
  assert.equal(editCanvasImage('', image, reject, image.length - 1).kind, 'too-long')
  assert.equal(editCanvasImage(original, original, reject), undefined)
  const saved = []
  editCanvasImage(original, '', value => saved.push(value))
  assert.deepEqual(saved, [''])
})

function peer(rows) {
  let disk, time = 10_000
  const state = {notes:[], tasks:[], canvases:[], events:[], reminders:[], openNoteIds:[], activeNoteId:null}
  const store = {getState: () => state, setState: patch => Object.assign(state, patch)}
  const journal = {read: async () => structuredClone(disk), write: async data => { disk = structuredClone(data) }}
  const ok = item => ({status:200, body:{ok:true, item}})
  async function request(r) {
    if (r.method === 'POST') {
      const {id, op, kind, value, baseVersion} = r.body
      const ack = {kind, id, op, version:baseVersion+1, seq:rows.length+1}
      rows.push({...ack, value:structuredClone(value)})
      return ok({...ack, replayed:false})
    }
    const offset = Number(new URLSearchParams(r.path.split('?')[1]).get('cursor'))
    return ok({cursor:String(rows.length), noteBytes:2097152, canvasBytes:1048576, changes:structuredClone(rows.slice(offset)),
      hasMore:false, highWater:rows.length})
  }
  const sync = createReplica(store, journal, request, async () => true, () => true, () => time)
  return {state, sync: () => { time += 60_000; return sync() }}
}

test('C03: a link draft permits text sync, a local-only board recovers without losing edits', async () => {
  const rows = [], a = peer(rows), b = peer(rows)
  const stamp = '2026-03-01T10:00:00Z'
  const card = (type, content) => ({id:type, type, x:1, y:1, width:160, height:80, title:type, content})
  a.state.canvases.push({id:'board', name:'Canvas', created:stamp, updated:stamp,
    nodes:[card('text', 'before'), card('image', '')], connections:[]})
  const cards = () => a.state.canvases[0].nodes
  const read = async (count, text, source) => {
    const result = await b.sync()
    assert.equal(result.uploaded, 0)
    assert.equal(result.downloaded, count)
    assert.deepEqual(b.state.canvases[0].nodes.map(n => n.content), [text, source])
  }
  assert.equal((await a.sync()).uploaded, 1)
  await read(1, 'before', '')

  const edit = value => editCanvasImage(cards()[1].content, value, source => { cards()[1].content = source })
  const draft = edit(link)
  assert.equal(draft.kind, 'local')
  assert.equal(cards()[1].content, '')
  cards()[0].content = 'while drafting'
  assert.equal((await a.sync()).uploaded, 1)
  await read(1, 'while drafting', '')

  // Explicit local opt-in or an older board. Keep the whole board on device until repaired.
  cards()[1].content = draft.value
  cards()[0].content = 'while blocked'
  const blocked = await a.sync()
  assert.deepEqual(blocked.blocked, [{kind:'canvas', reason:'schema', position:1, imagePosition:2}])
  assert.equal(blocked.uploaded, 0)
  assert.equal(cards()[1].content, link)
  await read(0, 'while drafting', '')

  edit(image)
  const repaired = await a.sync()
  assert.deepEqual(repaired.blocked, [])
  assert.equal(repaired.uploaded, 1)
  await read(1, 'while blocked', image)
  assert.deepEqual(rows.map(row => row.op), ['put', 'put', 'put'])
  assert.doesNotMatch(JSON.stringify([rows, blocked, repaired]), /private\.png/)
})
