import { createDiskProcessor, type DiskRequest } from '../app/workspaceDiskEncoding'

const processSnapshot = createDiskProcessor()
self.onmessage = ({ data }: MessageEvent<DiskRequest>) => self.postMessage(processSnapshot(data))
