export {}

declare global {
  interface Window {
    api?: {
      agent?: {
        status: () => Promise<{ connected: boolean; parent?: string }>
        start: (home: boolean) => Promise<{ connected: boolean; parent?: string }>
        stop: () => Promise<{ connected: boolean }>
        reply: (id: string, result: unknown) => Promise<void>
        subscribe: (callback: (message: { id: string; request: Record<string, any> }) => void) => () => void
      }
      window: {
        minimize: () => Promise<void> | void
        maximize: () => Promise<void> | void
        close: () => Promise<void> | void
      }
      fs: {
        organizeDocuments?: (target: string, previous?: string, revision?: string) => Promise<{ ok: boolean; error?: string }>
        pickDirectory: (suggestedPath?: string) => Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>
        activateWorkspace: (path: string) => Promise<{ ok: boolean; error?: string }>
        releaseWorkspace: () => Promise<void>
        read: (path: string) => Promise<{ ok: boolean; data?: string; error?: string; code?: string; revision?: string }>
        readDir: (path: string, recursive?: boolean, offset?: number) => Promise<{
          ok: boolean
          nextOffset?: number
          code?: string
          entries?: Array<{
            path: string
            isDirectory: boolean
            size: number
            mtimeMs: number
          }>
          error?: string
        }>
        write: (path: string, content: string, exclusive?: boolean) => Promise<{ ok: boolean; error?: string; code?: string }>
        writeWorkspaceFile: (path: string, content: string, revision: string | null) => Promise<{ ok: boolean; error?: string; code?: string; revision?: string }>
      }
      notify: (title: string, body: string) => Promise<void> | void
    }
  }
}
