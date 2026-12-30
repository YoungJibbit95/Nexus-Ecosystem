import test from 'node:test'
import assert from 'node:assert/strict'
import { parseVisual } from '../src/devtools/visualSpec.ts'

const graph = {kind:'graph',title:'Organisation',nodes:[{id:'one',label:'Plan'},{id:'two',label:'Code'}],edges:[{from:'one',to:'two'}]}
const prototype = {kind:'prototype',title:'Planung',screens:[
  {id:'today',title:'Heute',blocks:[{kind:'metric',label:'Offen',detail:'4'},{kind:'button',label:'Neu',target:'create'}]},
  {id:'create',title:'Erfassen',blocks:[{kind:'input',label:'Titel'},{kind:'toggle',label:'Erinnerung'},{kind:'card',label:'Zurück',target:'today'}]},
]}
const chart = {kind:'chart',title:'Aufwand',items:[{label:'QA',value:-1.5},{label:'Test',value:0}]}
const timeline = {kind:'timeline',title:'Nächste Schritte',items:[{date:'Januar',label:'Prototyp',status:'active'}]}

test('visuals accept bounded data and detach every nested control from the caller',()=>{
  for (const spec of [graph,prototype,chart,timeline]) {
    const snapshot = parseVisual(spec)
    assert.deepEqual(snapshot,spec)
    assert.notEqual(snapshot,spec)
    assert.deepEqual(parseVisual(JSON.stringify(spec)),spec)
  }
  const parsed = parseVisual(prototype)
  parsed.screens[0].blocks[0].detail='7'
  assert.equal(prototype.screens[0].blocks[0].detail,'4')
  assert.deepEqual(parseVisual({...graph,edges:[]}).edges,[])
})

test('chart and timeline enforce supported values, limits and exact fields',()=>{
  for (const value of [Infinity,-Infinity,NaN,null,'5',Number.MAX_SAFE_INTEGER+1])
    assert.equal(parseVisual({...chart,items:[{label:'X',value}]}),null)
  for (const v of [
    { ...timeline, items:[{date:'März',label:'Test',status:'invalid'}] },
    { ...timeline, items:[{date:'März',label:'Test',href:'about:blank'}] },
    { ...chart, edges:[] }, { ...chart, title:' ' }, { ...chart, subtitle:'x'.repeat(281) },
    { ...chart, title:'x'.repeat(101) }, { ...chart, unit:'x'.repeat(25) },
    { ...chart, items:Array(21).fill(chart.items[0]) }, { ...chart, items:[] },
    { ...chart, items:Array(4) }, { ...chart, title:'X\u202eY' }
  ]) assert.equal(parseVisual(v),null)
})

test('only known graph nodes and unique identifiers may be referenced',()=>{
  for (const v of [
    { ...graph,nodes:[graph.nodes[0],graph.nodes[0]] },
    { ...graph,nodes:Array.from({length:13},(_,i)=>({id:String(i),label:'X'})) },
    { ...graph,edges:Array(25).fill(graph.edges[0]) },
    { ...graph,edges:[{from:'one',to:'missing'}] },
    { ...graph,edges:[{from:'one',to:'one'}] },
    { ...graph,nodes:[{id:'url:example',label:'test'}],edges:[] },
  ]) assert.equal(parseVisual(v),null)
})

test('a prototype cannot request external navigation, code, props or unbounded controls',()=>{
  const withBlock = block => ({ ...prototype,screens:[{id:'a',title:'Start',blocks:[block]}] })
  for (const block of [
    {kind:'input',label:'X',target:'a'}, {kind:'iframe',label:'X'},
    {kind:'button',label:'X',target:'https://example.invalid'},
    {kind:'button',label:'X',target:'unknown'},
    ...['props','style','onClick','src','html','value'].map(k=>({kind:'card',label:'X',[k]:'sample'})),
  ]) assert.equal(parseVisual(withBlock(block)),null)
  assert.equal(parseVisual({...prototype,screens:[prototype.screens[0],prototype.screens[0]]}),null)
  const controls=Array(17).fill({kind:'text',label:'X'})
  assert.equal(parseVisual({...prototype,screens:[{id:'a',title:'Start',blocks:controls}]}),null)
  const screen=i=>({id:String(i),title:'Title',blocks:[{kind:'text',label:'X'}]})
  assert.equal(parseVisual({...prototype,screens:Array.from({length:9},(_,i)=>screen(i))}),null)
  const large=Array.from({length:8},(_,i)=>({...screen(i),blocks:Array(16).fill({kind:'text',label:'X',detail:'x'.repeat(250)})}))
  assert.equal(parseVisual({...prototype,screens:large}),null)
})

test('malformed, inherited and accessor input fails closed without invoking getters',()=>{
  let called=false
  const accessor={...chart,get title(){called=true;return 'spoofed'}}
  const cycle={...chart}
  cycle.items=[cycle]
  for(const sample of [null,undefined,'bad json',cycle,accessor,Object.create(chart),{...chart,['__proto__']:{}},
    { ...chart, toJSON:()=>{ called=true; return chart } }]) assert.equal(parseVisual(sample),null)
  assert.equal(called,false)
})
