import test from 'node:test'
import assert from 'node:assert/strict'
import { canvasDetail, canvasSummary, zoomTarget } from './canvasZoom.ts'
import { cardDimensions, fitCards, freeCardPosition } from './cardSizing.ts'
import { applyCanvasAutoLayout } from './canvasAutoLayout.ts'

const node = { id: 'a', type: 'note', title: 'Plan', content: '', x: 0, y: 0, width: 360, height: 280 }

test('zoom keeps the pointer fixed and stays in the camera range', () => {
  const start = { panX: -84, panY: 210, zoom: 1.33 }
  for (const [target, expected] of [[.06,.15], [.55,.55], [4,3]]) {
    const next = zoomTarget(start, 501, 390, target)
    assert.equal(next.zoom, expected)
    for (const [key, pixel] of [['panX',501], ['panY',390]]) {
      assert.ok(Math.abs((pixel - start[key]) / start.zoom - (pixel - next[key]) / next.zoom) < 1e-8)
    }
  }
})

test('three zoom states resist trackpad jitter and allow jumps across both thresholds', () => {
  assert.equal(canvasDetail(.4, 'title'), 'title')
  assert.equal(canvasDetail(.4, 'summary'), 'summary')
  assert.equal(canvasDetail(.76, 'detail'), 'detail')
  assert.equal(canvasDetail(.76, 'summary'), 'summary')
  assert.equal(canvasDetail(.15, 'detail'), 'title')
  assert.equal(canvasDetail(1, 'title'), 'detail')
  assert.equal(canvasSummary('### Ziele\n```nexus-checklist\nLayout | false\nTests | true\n```'), 'Ziele Layout Tests')
})

test('sizing accounts for rendered Magic, linked tasks, long content and neighbours', () => {
  const magic = { content: '```nexus-metrics\nAnteil | 72 %\n```' }
  assert.ok(cardDimensions(node, {note: magic}).width > cardDimensions(node).width)
  const task = { ...node, type: 'task' }
  assert.ok(cardDimensions(task, { task: { subtasks: [{ title: 'A' }] } }).height > cardDimensions(task).height)
  const note = { content: 'n'.repeat(10000) }
  assert.equal(cardDimensions(node, {note}).height, 440)
  const right = { ...node, id: 'b', x: 390 }
  const below = { ...node, id: 'c', y: 340 }
  const [result] = fitCards([node, right, below], n => n === node ? {note} : undefined)
  assert.equal(result.width, 374)
  assert.equal(result.height, 324)
  assert.equal(node.height, 280)
})

test('layouts leave room for mixed card dimensions, including multiple mindmap rings', () => {
  const nodes = Array.from({length: 32}, (_, i) => ({ ...node, id: String(i), width: 232 + i % 4 * 72, height: 126 + i % 5 * 80 }))
  for (const mode of ['board', 'timeline', 'mindmap']) {
    const result = nodes.map(n => ({...n}))
    applyCanvasAutoLayout({mode, nodes, moveNode: (id, x, y) => Object.assign(result[Number(id)], {x, y})})
    for (const [i, a] of result.entries()) for (const b of result.slice(i + 1)) {
      assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
        `${mode} overlaps ${a.id} with ${b.id}`)
    }
  }
})

test('insertion finds a free gap and resizing leaves manually sized neighbours intact', () => {
  const card = { ...node, width: 254, height: 184 }
  const position = freeCardPosition(card, [node])
  assert.deepEqual(position, {x: 0, y: -208})
  const below = Object.freeze({ ...node, id: 'b', y: 210, autoSize: false })
  const [fitted, manual] = fitCards([node, below], n => n === node ? { note: {content:'a'.repeat(800)} } : undefined)
  assert.equal(fitted.height, 194)
  assert.equal(manual, below)
})
