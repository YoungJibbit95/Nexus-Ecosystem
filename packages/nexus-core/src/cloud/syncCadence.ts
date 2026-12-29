// Kept in memory only. A workspace change tears down the old sync runtime.
let until = 0
const listeners = new Set<() => void>()
export function followChanges(enabled: boolean) {
  until = enabled ? Date.now() + 10 * 60_000 : 0
  listeners.forEach(fn => fn())
}
export const followUntil = () => until
export function onFollowChange(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
export function idleDelay(hidden: boolean, blocked: boolean, now = Date.now()) {
  return !hidden && !blocked && now < until ? 4000 : 30000
}
