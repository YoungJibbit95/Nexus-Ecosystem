import assert from 'node:assert/strict'
import test from 'node:test'
import { displayPolicy, sameSignals } from './displayPolicy.ts'
import { installRuntimeLagProbe } from './runtimeLagProbe.ts'

const media = { reduceMotion: false, reduceTransparency: false }
const normal = { ...media, lowPower: false, hot: false }
const options = { limitedHardware: false, minimal: false, reduceMotion: false, pressure: 'low' }
const full = { economy: false, reduceMotion: false, effects: 'full' }

test('thermal and energy changes recover without persisting user preferences', () => {
  const hardware = { ...options, limitedHardware: true }
  assert.equal(displayPolicy(null, media, hardware).effects, 'economy')
  assert.deepEqual(displayPolicy(normal, media, hardware), full)
  assert.deepEqual(displayPolicy({ ...normal, lowPower: true }, media, hardware),
    { economy: true, reduceMotion: false, effects: 'economy' })
  assert.deepEqual(displayPolicy({ ...normal, hot: true }, media, hardware),
    { economy: true, reduceMotion: true, effects: 'economy' })
  assert.deepEqual(displayPolicy(normal, media, hardware), full)
  assert.equal(sameSignals(null, normal), false)
  assert.equal(sameSignals(normal, { ...normal }), true)
  for (const key of Object.keys(normal)) assert.equal(sameSignals(normal, { ...normal, [key]: true }), false)
})

test('native, media and local accessibility preferences work independently', () => {
  for (const [device, browser, prefs] of [
    [{ ...normal, reduceMotion: true }, media, options],
    [normal, { ...media, reduceMotion: true }, options],
    [normal, media, { ...options, reduceMotion: true }],
  ]) assert.deepEqual(displayPolicy(device, browser, prefs), { ...full, reduceMotion: true })
  assert.equal(displayPolicy(normal, { ...media, reduceTransparency: true }, options).effects, 'opaque')
  assert.deepEqual(displayPolicy({ ...normal, lowPower: true, reduceTransparency: true }, media, options),
    { economy: true, reduceMotion: false, effects: 'opaque' })
  assert.equal(displayPolicy(null, media, { ...options, minimal: true }).reduceMotion, true)
})

test('pressure limits effects before disabling transitions', () => {
  assert.deepEqual(displayPolicy(normal, media, { ...options, pressure: 'elevated' }),
    { economy: true, reduceMotion: false, effects: 'economy' })
  assert.deepEqual(displayPolicy(normal, media, { ...options, pressure: 'critical' }),
    { economy: true, reduceMotion: true, effects: 'economy' })
})

test('rapid input requires one frame and suspended frames never count as lag', t => {
  const frames = new Map(), events = []
  let index = 0
  globalThis.document = Object.assign(new EventTarget(), { hidden: false })
  globalThis.window = Object.assign(new EventTarget(), {
    requestAnimationFrame(fn) { frames.set(++index, fn); return index },
    cancelAnimationFrame(id) { frames.delete(id) },
  })
  t.after(() => { delete globalThis.window; delete globalThis.document })
  const stop = installRuntimeLagProbe({ interactionThresholdMs: 0, onEvent: e => events.push(e) })
  const input = () => window.dispatchEvent(new Event('pointerdown'))
  input()
  window.dispatchEvent(new Event('click'))
  window.dispatchEvent(new Event('keydown'))
  assert.equal(frames.size, 1)
  frames.get(1)()
  frames.delete(1)
  assert.deepEqual(events.map(event => event.interaction), ['pointerdown'])
  input()
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  input()
  assert.equal(frames.size, 0)
  document.hidden = false
  input()
  assert.equal(frames.size, 1)
  stop()
  input()
  assert.equal(frames.size, 0)
  assert.equal(events.length, 1)
})
