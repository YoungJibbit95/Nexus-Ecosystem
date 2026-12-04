import test from 'node:test'
import assert from 'node:assert/strict'
import { RenderCoordinator } from '../src/render/renderCoordinator.ts'

test('idle intervals preserve the render budget and a delayed requested frame raises pressure', t => {
  let now = 100
  t.mock.method(performance, 'now', () => now)
  let frame
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame')
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true, value: callback => { frame = callback; return 0 },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'requestAnimationFrame', previous)
    else delete globalThis.requestAnimationFrame
  })
  const coordinator = new RenderCoordinator({ platform: 'desktop' })
  const panel = coordinator.registerSurface({
    id: 'panel', surfaceClass: 'panel-surface', effectClass: 'backdrop',
    interactionState: 'idle', visibilityState: 'visible', budgetPriority: 'normal',
  })
  frame()
  const initial = coordinator.getDiagnostics()
  now += 60_000
  panel.update({ interactionState: 'hovered' })
  now += 12
  frame()
  const responsive = coordinator.getDiagnostics()
  assert.equal(responsive.lagPressure, 0)
  assert.equal(responsive.effectiveDynamicBudget, initial.effectiveDynamicBudget)
  assert.equal(responsive.surfaces[0].interactionState, 'hovered')

  panel.update({ interactionState: 'active' })
  now += 100
  frame()
  assert.ok(coordinator.getDiagnostics().lagPressure > 0)
  assert.equal(initial.surfaces[0].interactionState, 'idle')
})
