import test from 'node:test'
import assert from 'node:assert/strict'
import { RenderCoordinator } from '../src/render/renderCoordinator.ts'

test('duplicate resize reports do not request frames or restart stability windows', t => {
  let time = 10, pending
  t.mock.method(performance, 'now', () => time)
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame')
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true, value: cb => { assert.equal(pending, undefined); pending = cb; return 0 },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'requestAnimationFrame', previous)
    else delete globalThis.requestAnimationFrame
  })
  const flush = () => { const cb = pending; pending = undefined; cb() }
  const coordinator = new RenderCoordinator({ platform: 'desktop' })
  const surface = coordinator.registerSurface({
    id: 'one', surfaceClass: 'panel-surface', effectClass: 'backdrop',
    interactionState: 'idle', visibilityState: 'visible', budgetPriority: 'normal', areaHint: 2000,
  })
  flush()
  const initial = surface.getDecision()
  for (let i = 0; i < 80; i++) surface.update({ areaHint: 2000 })
  surface.update({ areaHint: 0 })
  assert.equal(pending, undefined)
  assert.equal(surface.getDecision(), initial)
  time += 250
  surface.update({ areaHint: 2000 })
  if (initial.reason === 'promote-stability-wait') {
    flush()
    assert.notEqual(surface.getDecision().reason, initial.reason)
  }
  surface.update({ interactionState: 'hovered' })
  surface.update({ areaHint: 3000 })
  flush()
  const before = coordinator.getDiagnostics()
  assert.equal(before.surfaces[0].interactionState, 'hovered')
  surface.update({ interactionState: 'idle' })
  flush()
  time += 220
  surface.update({ areaHint: 3000 })
  flush()
  assert.equal(coordinator.getDiagnostics().surfaces[0].interactionState, 'idle')
  assert.equal(before.surfaces[0].interactionState, 'hovered')
  surface.update({ visibilityState: 'hidden' })
  flush()
  assert.equal(coordinator.getDiagnostics().visibleSurfaces, 0)
  surface.unregister()
  flush()
  assert.equal(coordinator.getDiagnostics().registeredSurfaces, 0)
})
