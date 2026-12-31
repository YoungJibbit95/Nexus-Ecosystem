import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvasExportArtifacts, parseCanvasImportPayload } from './canvasExport.ts'

const node = (id, patch = {}) => ({id, title:'Karte',type:'text',x:0,y:0,width:240,height:120,content:'',...patch})
const roundtrip = (nodes,connections=[]) => parseCanvasImportPayload(JSON.parse(
  createCanvasExportArtifacts({id:'c',name:'Board',nodes,connections}, {panX:0,panY:0,zoom:1}).jsonContent))

test('Main restores its own long text, dimensions, tags and linked cards without clipping', () => {
  for (const length of [90003,120000]) {
    const content='x'.repeat(length-3)+'🧭!'
    const a=node('a',{title:'N'.repeat(240),content,autoSize:false,nodeScale:2.5,width:1600,height:1400,
      effort:10000,tags:Array(40).fill('a'.repeat(80))})
    const result=roundtrip([a,node('b')],[{id:'e',fromId:'a',toId:'b'}])
    assert.equal(result.ok,true)
    const [left,right]=result.canvas.nodes
    for (const key of Object.keys(a)) if (key!=='id') assert.deepEqual(left[key],a[key])
    assert.notEqual(left.id,a.id)
    assert.equal(result.canvas.connections[0].fromId,left.id)
    assert.equal(result.canvas.connections[0].toId,right.id)
  }
})
test('over-limit exports fail before any partial canvas can be accepted', () => {
  const nodes=Array.from({length:2001},(_,i)=>node('n'+i))
  const edges=nodes.slice(1).map((n,i)=>({id:'e'+i,fromId:nodes[i].id,toId:n.id}))
  for (const [result,reason] of [
    [roundtrip(nodes,edges),/2\.000/],
    [roundtrip([node('a',{content:'ü'.repeat(120001)})]),/120\.000/],
    [roundtrip([node('a',{items:Array(241).fill({text:'x'})})]),/240/],
    [roundtrip([node('a'),node('a')]),/ID/],
    [parseCanvasImportPayload({nodes:[node('a')],connections:Array(5001).fill({})}),/5\.000/]
  ]) {
    assert.equal(result.ok,false)
    assert.match(result.message,reason)
    assert.equal('canvas' in result,false)
  }
  const boundary=roundtrip(nodes.slice(0,-1),edges.slice(0,-1))
  assert.equal(boundary.canvas.nodes.length,2000)
  assert.equal(boundary.canvas.connections.length,1999)
})

test('Main restores Mobile planning fields and preserves the richer status through a second export', () => {
  const pm = { status:'review', priority:'high', owner:'QA', tags:['one'], estimate:42, progress:80,
    milestone:'Ship', blockedReason:'Review', dueDate:'2027-01-02' }
  const first = roundtrip([node('a', { type:'project', pm })])
  const restored = first.canvas.nodes[0]
  assert.deepEqual(restored.pm,pm)
  assert.equal(restored.status,'doing')
  assert.equal(restored.owner,'QA')
  assert.equal(restored.effort,42)
  assert.deepEqual(roundtrip([restored]).canvas.nodes[0].pm,pm)
})
test('malformed planning and checklist fields never produce a partial restoration', () => {
  for (const patch of [{pm:{status:'retired'}},{pm:{owner:'v'.repeat(121)}},{pm:{progress:-1}},
    {pm:{unsupported:true}},{items:{}},{tags:1},{content:{toString:0}}]) {
    const result = parseCanvasImportPayload({nodes:[node('a'),node('b',patch)]})
    assert.equal(result.ok,false)
    assert.equal('canvas' in result,false)
  }
})
