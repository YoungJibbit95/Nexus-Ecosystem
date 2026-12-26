import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCanvasImportPayload } from '../../../../Nexus Main/src/views/canvas/canvasExport.ts'
import { projectCanvasPlanning } from '../../../../packages/nexus-core/src/canvas/planningCompatibility.ts'
import { readBoard } from './boardTransfer.ts'
import { fitNodes } from './boardModel.ts'

const load = canvas => readBoard(JSON.stringify({ app: 'nexus-canvas', version: 1, canvas }), parseCanvasImportPayload)

test('Main and Mobile planning fields survive import with fresh links and checklist ids', () => {
  const { board, warnings } = load({
    nodes: [
      { id: 'a', type: 'checklist', status: 'blocked', effort: 5, priority: 'high', owner: 'Kim', items: [{ id: 'i', text: 'Ready', done: true }] },
      { id: 'b', pm: { status: 'review', milestone: 'Pilot', owner: 'A', estimate: 7 }, content: 'a'.repeat(87000) },
    ],
    connections: [{ fromId: 'a', toId: 'b', label: 'Next' }, { fromId: 'a', toId: 'missing' }],
  })
  const [a, b] = board.nodes
  assert.notEqual(a.id, 'a')
  assert.notEqual(a.items[0].id, 'i')
  assert.equal(a.pm.status, 'blocked')
  assert.equal(a.pm.estimate, 5)
  assert.equal(b.content.length, 87000)
  assert.equal(b.pm.milestone, 'Pilot')
  assert.equal(board.connections[0].toId, b.id)
  assert.equal(board.connections.length, 1)
  assert.equal(warnings.length, 1)
  const exported = projectCanvasPlanning([board], 'main')[0].nodes[1]
  assert.equal(exported.status, 'doing')
  assert.equal(exported.pm.status, 'review')
  assert.equal(exported.effort, 7)
})

test('Ambiguous, oversized and unrelated Canvas files cannot be imported', () => {
  assert.throws(() => load({ nodes: [{ id: 'one' }, { id: 'one' }] }))
  assert.throws(() => load({ nodes: Array(2001).fill({ id: 'one' }) }))
  assert.throws(() => load({ nodes: [] }))
  assert.throws(() => readBoard('{"app":"other","nodes":[{"id":"a"}]}', parseCanvasImportPayload))
})

test('Sparse boards open on a real card and the overview covers both clusters', () => {
  const nodes = [-95000, 95000].map(x => ({ x, y: 120, width: 240, height: 190 }))
  const view = fitNodes(nodes, { w: 320, h: 370 })
  assert.ok(Math.abs((nodes[0].x + 120) * view.zoom + view.panX - 160) < 0.01)
  const map = fitNodes(nodes, { w: 10800, h: 7400 }, 100, true)
  assert.ok(nodes.every(n => n.x * map.zoom + map.panX > 0 && (n.x + n.width) * map.zoom + map.panX < 10800))
})
