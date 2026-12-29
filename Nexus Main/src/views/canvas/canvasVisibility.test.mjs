import assert from 'node:assert/strict'
import test from 'node:test'
import { createCanvasVisibility } from './canvasVisibility.ts'

test('panning and zooming preserve exact culling, link endpoints and drawing order', () => {
  const nodes = Array.from({ length: 1805 }, (_, i) => ({
    id: String(i), x: 353 * (i % 43) - 7300, y: 170 * Math.floor(i / 43) - 4100,
    width: i === 1 ? 18000 : 310, height: i === 1 ? 12000 : 145,
  }))
  const links = nodes.slice(1).map(({ id }, i) => ({ id, fromId: String(i), toId: id }))
  for (const focus of [null, new Set(['0', '1', '2', '928', '929'])]) {
    const query = createCanvasVisibility(nodes, links, focus)
    for (let i = 0; i < 80; i++) {
      const left = -7300 + i * 143, top = Math.floor(Math.sin(i / 8) * 4100)
      const right = left + 240 + 480 * (i % 15), bottom = top + 900
      const result = query({ left, right, top, bottom })
      const expected = nodes.filter(n => (!focus || focus.has(n.id)) &&
        n.x <= right && n.x + n.width >= left && n.y <= bottom && n.y + n.height >= top)
      assert.deepEqual(result.visibleNodes, expected)
      const ids = new Set(expected.map(n => n.id))
      assert.deepEqual([...result.visibleNodeById.keys()], [...ids])
      assert.deepEqual(result.visibleConnections, links.filter(l => ids.has(l.fromId) && ids.has(l.toId)))
    }
  }
})

test('no allocation of a new scene for motion within unchanged membership', () => {
  const query = createCanvasVisibility([{ id: 'a', x: -40, y: 0, width: 40, height: 50 }], [], null)
  const bounds = { top: 50, bottom: 60, left: 0, right: 100 }
  const scene = query(bounds)
  assert.equal(scene.visibleNodes.length, 1)
  assert.equal(query({ ...bounds, left: -1 }), scene)
  assert.equal(query({ ...bounds, left: 0.1 }).visibleNodes.length, 0)
})
