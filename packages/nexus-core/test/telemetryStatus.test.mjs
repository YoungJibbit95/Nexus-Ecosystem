import test from 'node:test'
import assert from 'node:assert/strict'
import { showTelemetryStatus } from '../src/api/control/client/telemetry-status.ts'

function element() {
  return {
    style: {}, isConnected: false, children: [],
    setAttribute() {},
    append(...children) {
      this.children.push(...children)
      for (const child of children) child.isConnected = true
    },
    remove() { this.isConnected = false },
  }
}

for (const appKeyOnly of [true, false]) {
  test('paused publisher displays expiry and requires explicit recovery, app key: ' + appKeyOnly, async t => {
    const body = element()
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { body, createElement: element } })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, 'document', previous)
      else delete globalThis.document
    })
    let subscribed
    let attempts = 0
    let pause = { status: 403, replayUntil: Date.now() + 1000, expiredEvents: 2 }
    const delivery = {
      observe(listener) {
        subscribed = listener
        return () => { subscribed = null }
      },
      async authenticationPause() { return pause },
      async resumeAfterAuthentication() {
        attempts++
        pause = null
        subscribed()
        return null
      },
    }
    const dispose = showTelemetryStatus(delivery, appKeyOnly)
    await Promise.resolve()
    const [panel] = body.children
    const [message, retry] = panel.children
    assert.match(message.textContent, /403/)
    assert.match(message.textContent, /Frist für einen Wiederholungsversuch/)
    if (appKeyOnly) {
      assert.match(message.textContent, /Freigabe des App-Schlüssels/)
    } else {
      assert.match(message.textContent, /Nach einer neuen Anmeldung bleiben sie in der alten Warteschlange/)
    }
    assert.match(message.textContent, /verworfene Ereignisse: 2/)
    assert.equal(attempts, 0)
    assert.equal(retry.hidden, !appKeyOnly)
    subscribed('Der lokale Speicher ist voll.')
    await Promise.resolve()
    assert.match(message.textContent, /Speicher ist voll/)
    await retry.onclick()
    assert.equal(attempts, Number(appKeyOnly))
    dispose()
    assert.equal(subscribed, null)
    assert.equal(panel.isConnected, false)
  })
}
