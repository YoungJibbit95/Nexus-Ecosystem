// Appended to the standalone wasm2js module. Each request owns one worker.
function readPreview(length) {
  const size = nexus_preview(length)
  if (size <= 0 || size > 16 * 1024 * 1024) throw Error('Invalid response length')
  const output = new Uint8Array(memory.buffer, nexus_output(), size)
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(output))
}

globalThis.onmessage = ({ data }) => {
  if (typeof data !== 'string' || !data.length || data.length > 262144) throw Error('Invalid request')
  const bytes = new TextEncoder().encode(data)
  if (bytes.length > 262144) throw Error('Request too large')
  const address = nexus_input()
  new Uint8Array(memory.buffer, address, bytes.length).set(bytes)
  globalThis.postMessage(readPreview(bytes.length))
  globalThis.close()
}
globalThis.postMessage(readPreview(0))
