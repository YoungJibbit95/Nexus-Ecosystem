// Public-checkout contract tests. Real Rust parity runs in engine.parity.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { cerebriPreview } from './vite.mjs'

test('only the explicit preview build can load an engine asset', () => {
  for (const value of [undefined, '', 'false', 'true', '0']) {
    if (value === undefined) delete process.env.NEXUS_CEREBRI_PREVIEW
    else process.env.NEXUS_CEREBRI_PREVIEW = value
    assert.equal(cerebriPreview(), false)
  }
})

// Exercise the checked-in worker transport without a browser, compiler or peer repo.
// A small memory fixture records input bytes and serves controlled protocol replies.
function worker(reply) {
  const calls = [], messages = []
  const bytes = new Uint8Array(262144)
  const context = {
    TextEncoder, TextDecoder, Uint8Array, memory:{ buffer:bytes.buffer },
    nexus_input:() => 0,
    nexus_output:() => 0,
    nexus_preview(length) {
      calls.push(new TextDecoder().decode(bytes.subarray(0, length)))
      const response = length ? reply : '{"execution_supported":false}'
      if (typeof response === 'number') return response
      const encoded = new TextEncoder().encode(response)
      bytes.set(encoded)
      return encoded.length
    },
    postMessage:value => messages.push(structuredClone(value)), close:() => calls.push('closed'),
  }
  runInNewContext(readFileSync(new URL('./worker.mjs', import.meta.url), 'utf8'), context)
  return { calls, messages, submit:data => context.onmessage({ data }) }
}

test('the worker sends the manifest first and transports exactly one UTF-8 request', () => {
  const { calls, messages, submit } = worker('{"status":"rejected","code":"invalid_request"}')
  assert.deepEqual(messages, [{execution_supported:false}])
  submit('{"test":"Zeit für mich"}')
  assert.deepEqual(calls, ['', '{"test":"Zeit für mich"}', 'closed'])
  assert.deepEqual(messages[1], {status:'rejected',code:'invalid_request'})
})

test('invalid input and byte overflow stop before the preview call', () => {
  for (const input of [null, {}, '', 'x'.repeat(262145), 'ü'.repeat(131073)]) {
    const { calls, submit } = worker('{}')
    assert.throws(() => submit(input), /Invalid request|Request too large/)
    assert.deepEqual(calls, [''])
  }
})

test('invalid responses never reach the renderer', () => {
  for (const response of [0, -1, 16 * 1024 * 1024 + 1, '{']) {
    const { messages, submit } = worker(response)
    assert.throws(() => submit('{}'))
    assert.deepEqual(messages, [{execution_supported:false}])
  }
})
