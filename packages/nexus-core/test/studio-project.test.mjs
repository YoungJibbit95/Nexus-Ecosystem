import assert from 'node:assert/strict'
import test from 'node:test'
import { bindAgentStudio, openAgentStudio } from '../src/devtools/studioBridge.ts'
import { readProject, projectVisuals, visualFileName, parseStudioFile } from '../src/devtools/studioProject.ts'

const project = {
  tasks: [
    { id:'t1', title:'Planung', status:'doing', linkedNoteId:'n', deadline:'2027-01-03', desc:'secret' },
    { id:'t2', title:'Bericht', status:'todo', dependsOnTaskIds:['t1'] },
    { id:'t3', title:'Einrichtung', status:'done', deadline:'2026-01-01' },
  ],
  notes: [{ id:'n', title:'Notiz', content:'secret' }],
  reminders: [{ id:'r', title:'Anrufen', datetime:'2027-01-02T18:00:00Z', done:false, linkedTaskId:'t1' }],
  codes: [
    { id:'1', name:'source.ts', content:'secret', updated:'2027-01-05' },
    { id:'2', name:'Skizze.nexus-visual.json', content:'{}', updated:'2027-01-04' },
  ],
}

test('studio snapshots only metadata from authorized areas and files with the studio suffix', () => {
  const snapshot = readProject(project, new Set(['tasks']))
  assert.deepEqual(snapshot.notes, [])
  assert.deepEqual(snapshot.codes, [])
  assert.deepEqual(snapshot.reminders, [])
  const { graph, chart, timeline, prototype } = projectVisuals(snapshot, 'Demo')
  assert.deepEqual(graph.nodes.map(n => n.label), ['Planung','Bericht'])
  assert.deepEqual(chart.items.map(i => i.value), [1,1,1])
  assert.deepEqual(timeline.items.map(i => i.label), ['Planung'])
  assert.equal(prototype.screens[0].blocks.find(b => b.kind === 'metric').detail, '2')
  const complete = readProject(project, new Set(['tasks','reminders','notes','code']))
  assert.deepEqual(complete.codes.map(c => c.id), ['2'])
  assert.ok(!JSON.stringify(complete).includes('secret'))
  const views = projectVisuals(complete, 'Demo')
  assert.equal(views.graph.edges.length, 3)
  assert.deepEqual(views.timeline.items.map(i => i.label), ['Anrufen','Planung'])
  for (const spec of Object.values(views)) assert.deepEqual(parseStudioFile(JSON.stringify(spec)), spec)
})

test('studio bounds large projects, handles empty workspaces, rejects malformed or executable files', () => {
  const { graph, chart, timeline, prototype } = projectVisuals(readProject(project,new Set()), 'Demo')
  assert.equal(graph, null)
  assert.equal(chart, null)
  assert.equal(timeline, null)
  assert.equal(prototype.kind, 'prototype')
  const tasks = Array.from({length:500}, (_, i) => ({
    id:String(i), dependsOnTaskIds:[String(i-1)], title:'🚀'.repeat(150), deadline:'2027-01-02', status:'todo',
  }))
  const large = projectVisuals({...project, tasks}, 'Sample')
  assert.equal(large.graph.nodes.length, 12)
  assert.equal(large.timeline.items.length, 20)
  assert.equal(large.chart.items[0].value, 500)
  assert.equal(parseStudioFile('broken'), null)
  assert.equal(parseStudioFile(' '.repeat(65000)), null)
  assert.equal(parseStudioFile(JSON.stringify({...prototype, script:'alert(1)'})), null)
  const filename = visualFileName({...prototype,title:'../..\\A:B*?<>|"'},'12345678-9')
  assert.doesNotMatch(filename, /[\\/:*?"<>|]/)
  assert.match(filename,/12345678\.nexus-visual\.json$/)
})

test('project graph uses persisted relations and current statuses, independent of model links', () => {
  const agent = {
    kind:'graph', title:'Vorher',
    nodes:[{id:'one',label:'Anrufen',detail:'Offen'},{id:'two',label:'Fremdes Objekt'}],
    edges:[{from:'one',to:'two'}],
  }
  const done = {...project, reminders:project.reminders.map(r => ({...r,done:true}))}
  const {graph} = projectVisuals(done,'Demo',agent)
  assert.equal(graph.nodes.find(n => n.label === 'Anrufen').detail, 'Erinnerung · Erledigt')
  assert.equal(graph.nodes.find(n => n.label === 'Planung').detail, 'Aufgabe · In Arbeit')
  assert.ok(!graph.nodes.some(n => n.label === 'Fremdes Objekt'))
  assert.equal(graph.edges.length, 3)
  assert.equal(agent.nodes[0].detail,'Offen')
  const noLinks = projectVisuals(readProject(done,new Set(['reminders'])), 'Demo',agent)
  assert.equal(noLinks.graph.nodes.length, 1)
  assert.deepEqual(noLinks.graph.edges, [])
  const duplicate = projectVisuals({...done, tasks:[...done.tasks,done.tasks[0]]}, 'Demo',agent)
  assert.deepEqual(duplicate.graph.edges, [])
})

test('graph gives related workspace entries priority in a large project and the local counter is declarative', () => {
  const other = Array.from({length:20},(_,i) => ({
    id:'other'+i, title:'Aufgabe '+i, status:'todo', linkedNoteId:'n',
  }))
  const {graph,prototype} = projectVisuals({...project,tasks:[...other,...project.tasks]},'Demo',{
    kind:'graph', title:'Früher', nodes:[{id:'one',label:'Anrufen'}], edges:[],
  })
  assert.ok(graph.nodes.some(n => n.label === 'Anrufen'))
  const metric = prototype.screens[0].blocks.find(b => b.kind === 'metric')
  assert.equal(metric.counter, 'remaining')
  assert.deepEqual(parseStudioFile(JSON.stringify(prototype)), prototype)
  metric.counter = 'eval'
  assert.equal(parseStudioFile(JSON.stringify(prototype)), null)
})

test('studio bridge can start on a local map while retaining the submitted draft', () => {
  const snapshot = projectVisuals(project,'Demo').graph
  const stop = bindAgentStudio((spec, start) => spec === snapshot && start === 'project')
  assert.equal(openAgentStudio(snapshot, 'project'), true)
  stop()
})

test('studio bridge never queues a request for the next workspace', () => {
  const seen = []
  assert.equal(openAgentStudio(), false)
  const first = bindAgentStudio(() => { seen.push('first'); return true })
  assert.equal(openAgentStudio(), true)
  const second = bindAgentStudio(() => { seen.push('second'); return true })
  first()
  assert.equal(openAgentStudio(), true)
  second()
  assert.equal(openAgentStudio(), false)
  assert.deepEqual(seen, ['first','second'])
})
