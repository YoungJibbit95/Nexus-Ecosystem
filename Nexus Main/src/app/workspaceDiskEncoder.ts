import { createDiskProcessor, diskRequest, type DiskRequest, type DiskResponse, type DiskState } from './workspaceDiskEncoding'

function openWorker() {
  return new Worker(new URL('../workers/workspaceDiskWorker.ts', import.meta.url), { type: 'module' })
}

// The disk session serializes writes, so exactly one reply is outstanding.
function send(worker: Worker, request: DiskRequest) {
  return new Promise<DiskResponse>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Workspace worker timed out')), 30_000)
    worker.onmessage = ({ data }: MessageEvent<DiskResponse>) => { clearTimeout(timer); resolve(data) }
    worker.onerror = worker.onmessageerror = () => { clearTimeout(timer); reject(new Error('Workspace worker failed')) }
    try { worker.postMessage(request) }
    catch (error) { clearTimeout(timer); reject(error) }
  }).finally(() => {
    worker.onmessage = worker.onerror = worker.onmessageerror = null
  })
}

export function createWorkspaceDiskEncoder(open = openWorker) {
  let worker: Worker | undefined
  let fallback: ReturnType<typeof createDiskProcessor> | undefined
  let previous: DiskState | undefined
  let committed = false

  function dispose() {
    worker?.terminate()
    worker = undefined
    fallback = undefined
    previous = undefined
    committed = false
  }

  async function encode(state: DiskState) {
    const request = diskRequest(state, previous, committed)
    committed = false
    let response: DiskResponse
    if (fallback) response = fallback(request)
    else {
      try {
        worker ??= open()
        response = await send(worker, request)
      } catch {
        // A transport failure loses the worker's delta base. Restart with
        // a complete, validated snapshot and retain revision checks at write.
        dispose()
        fallback = createDiskProcessor()
        response = fallback(diskRequest(state))
      }
    }
    if ('error' in response) throw new Error(response.error)
    previous = state
    return response.content
  }

  return { encode, commit: () => { committed = true }, dispose }
}
