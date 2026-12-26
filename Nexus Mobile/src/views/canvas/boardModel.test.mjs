import test from 'node:test'
import assert from 'node:assert/strict'
import { boardHistory, fitNodes, layoutNodes, pinch, placeNode, refreshWindow } from './boardModel.ts'

test('panning and zooming reuse the visible cards only within the overscan margin', () => {
  const size = { w: 390, h: 844 }
  const view = { panX: 10000, panY: -8000, zoom: 1 }
  assert.equal(refreshWindow(view, { ...view, panX: 10070, panY: -8070 }, size), false)
  assert.equal(refreshWindow(view, { ...view, panX: 10090 }, size), true)
  assert.equal(refreshWindow(view, { ...view, panY: -8090 }, size), true)
  assert.equal(refreshWindow(view, { panX: 10500, panY: -8400, zoom: 1.05 }, size), false)
  assert.equal(refreshWindow(view, { panX: 9000, panY: -7200, zoom: .9 }, size), true)
  assert.equal(refreshWindow(view, { panX: 12000, panY: -9600, zoom: 1.2 }, size), true)
})

function node(i) {
  return {
    id: String(i), x: 10, y: -300, width: 120 + i * 7, height: 110 + i * 9,
    pm: { status: i % 2 ? 'idea' : 'todo', dueDate: i === 4 ? '2026-01-02' : undefined },
  }
}

test('pinching preserves the world point under the moving midpoint, including at the zoom limit', () => {
  const view = { panX: -50, panY: 10, zoom: 2 }
  const next = pinch(view, { x: 20, y: 80 }, { x: 80, y: 80 }, { x: 10, y: 30 }, { x: 190, y: 30 })
  assert.equal(next.zoom, 3)
  assert.equal((100 - next.panX) / next.zoom, (50 - view.panX) / view.zoom)
  assert.equal((30 - next.panY) / next.zoom, (80 - view.panY) / view.zoom)
})

test('fit centers even a distant card on narrow screens', () => {
  const n = { ...node(0), x: 12345, width: 760 }
  const { panX, panY, zoom } = fitNodes([n], { w: 300, h: 202 })
  assert.ok(Math.abs((n.x + n.width / 2) * zoom + panX - 150) < 1e-8)
  assert.ok(Math.abs((n.y + n.height / 2) * zoom + panY - 101) < 1e-8)
  assert.ok(n.x * zoom + panX >= 18)
})

test('automatic layouts do not overlap mixed card sizes, mutate source data or reorder records', () => {
  const nodes = Array.from({ length: 46 }, (_, i) => node(i))
  for (const mode of ['mindmap', 'timeline', 'board']) {
    const next = layoutNodes(nodes, mode, '4')
    assert.deepEqual(next.map(n => n.id), nodes.map(n => n.id))
    for (const [i, n] of next.entries()) {
      for (const b of next.slice(i + 1)) {
        assert.ok(b.x >= n.x + n.width || b.y >= n.y + n.height || n.x >= b.x + b.width || n.y >= b.y + b.height)
      }
    }
    if (mode === 'mindmap') assert.deepEqual(next[4], nodes[4])
    if (mode === 'timeline') assert.equal(next[4].x, 0)
    if (mode === 'board') assert.equal(next[1].x, next[3].x)
  }
  assert.ok(nodes.every(n => n.x === 10 && n.y === -300))
})

test('new cards find a free position without changing surrounding cards', () => {
  const first = node(0), second = { ...node(1), y: -140 }
  const p = placeNode(node(2), [second, first], { x: 35, y: -240 })
  assert.equal(p.y, second.y + second.height + 24)
})

test('history groups typing, rejects external replacements and truncates redo after new work', () => {
  const h = boardHistory()
  const a = { id: 'a', name: '' }, b = { ...a, name: 'b' }, c = { ...b, name: 'bc' }
  h.record(a, b, 'name')
  h.record(b, c, 'name')
  assert.equal(h.step({ ...c }, false), undefined)
  assert.equal(h.step(c, false), a)
  assert.equal(h.step(a, true), c)
  assert.equal(h.step(c, false), a)
  h.record(a, b)
  assert.equal(h.can(b, true), false)
  const restored = { ...b }
  h.record(restored, c)
  assert.equal(h.step(c, false), restored)
  assert.equal(h.can(restored, false), false)
})
