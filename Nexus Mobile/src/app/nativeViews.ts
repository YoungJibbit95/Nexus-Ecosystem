import type { BetaCloud } from '@nexus/core/cloud/betaAccount'

type Decision = { allowed: boolean, reason: string }
type Source = Pick<BetaCloud,'current'>
const denied = (reason: string): Decision => ({ allowed: false, reason })

// current() revalidates the device and account through Control. No session
// token or cached tier crosses the native boundary. Share only in-flight work.
export function createNativeViews(source: Source, signedOut: () => boolean) {
  let generation = 0
  let pending: ReturnType<Source['current']> | undefined
  return {
    invalidate() { generation++; pending = undefined },
    async check(view: 'canvas'|'flux'): Promise<Decision> {
      const start = generation
      if (view !== 'canvas' && view !== 'flux') return denied('VIEW_UNAVAILABLE')
      try {
        if (signedOut()) return denied('NATIVE_ACCOUNT_REQUIRED')
        const request = pending ??= source.current()
        let current
        try { current = await request }
        finally { if (pending === request) pending = undefined }
        if (start !== generation || signedOut() || !current?.account ||
            !['owner','admin','developer'].includes(current.role) ||
            !Number.isSafeInteger(current.expiresAt) || current.expiresAt <= Date.now()) {
          return denied('NATIVE_ACCOUNT_REQUIRED')
        }
        const views = current.mobileViews
        if (!views || !Object.prototype.hasOwnProperty.call(views,view) || typeof views[view] !== 'boolean') {
          return denied('NATIVE_POLICY_MISSING')
        }
        return views[view] === true ? { allowed: true, reason: 'CONTROL_ALLOWED' } : denied('NATIVE_VIEW_DENIED')
      } catch {
        return denied('NATIVE_CHECK_FAILED')
      }
    },
  }
}

let checker: ReturnType<typeof createNativeViews> | undefined
export function bindNativeViews(native: Source) {
  const instance = createNativeViews(native, () => !!localStorage.getItem('nx-cloud-beta-signed-out'))
  checker = instance
  window.addEventListener('nexus-cloud-account-change', instance.invalidate)
}

export function checkNativeView(view: string) {
  if (view !== 'canvas' && view !== 'flux') return undefined
  return checker?.check(view)
}
