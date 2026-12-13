import assert from 'node:assert/strict'
import test from 'node:test'
import { backgroundLayers } from './backgroundLayers.ts'
import { glassBufferSize } from './glassBufferSize.ts'

test('stationary backgrounds stay on the shell and motion never transforms its contents', () => {
  const paint = { backgroundImage: 'linear-gradient(red, blue)', backgroundColor: '#111' }
  for (const mode of ['aurora', 'prism', 'solid', 'mesh', 'noise']) {
    assert.deepEqual(backgroundLayers(paint, { mode, animated: false, animationSpeed: 3 }), { base: paint })
  }
  for (const [mode, seconds, scale] of [['aurora', 12, 2], ['prism', 15, 1.8], ['animated-gradient', 9, 2]]) {
    const { base, moving } = backgroundLayers(paint, { mode, animated: mode !== 'animated-gradient', animationSpeed: 3 })
    assert.deepEqual(base, { backgroundColor: '#111' })
    assert.equal(moving.backgroundImage, paint.backgroundImage)
    assert.ok(moving.animation.includes(` ${seconds}s `))
    assert.equal(moving['--nx-art-scale'], scale)
    const end = parseFloat(moving['--nx-art-travel']) / 100
    assert.ok(Math.abs(end + scale - 1) < 1e-8)
  }
})

test('static glass buffers respect the pixel limit on large, tiny and high-DPI surfaces', () => {
  assert.deepEqual(glassBufferSize(0, 100, 2, true), { width: 0, height: 0 })
  assert.deepEqual(glassBufferSize(340, 170, 1, true), { width: 340, height: 170 })
  for (const [w, h] of [[3840, 2160], [8200, 4600], [320, 420], [2100, 160], [1, 12000]]) {
    for (const prod of [true, false]) {
      const { width, height } = glassBufferSize(w, h, 3, prod)
      assert.ok(width >= 1 && height >= 1)
      assert.ok(width * height <= (prod ? 280000 : 380000))
      assert.ok(Math.abs(width / w - height / h) <= 1 / w + 1 / h)
    }
  }
})
