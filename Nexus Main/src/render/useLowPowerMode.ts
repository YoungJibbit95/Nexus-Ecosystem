import { useSyncExternalStore } from 'react'

// Share one media query and one browser listener across the shell and all
// mounted panels. Keep the hardware thresholds consistent for both paths.
const reducedMotion = typeof window !== 'undefined'
  ? window.matchMedia?.('(prefers-reduced-motion: reduce)')
  : undefined
const subscribers = new Set<() => void>()
const notify = () => subscribers.forEach(update => update())

function subscribe(update: () => void) {
  if (!subscribers.size) reducedMotion?.addEventListener('change', notify)
  subscribers.add(update)
  return () => {
    subscribers.delete(update)
    if (!subscribers.size) reducedMotion?.removeEventListener('change', notify)
  }
}

function isLowPowerDevice() {
  if (typeof navigator === 'undefined') return false
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return Boolean(reducedMotion?.matches) || (navigator.hardwareConcurrency || 8) <= 4 || (memory || 8) <= 4
}

const serverSnapshot = () => false
export function useLowPowerMode() {
  return useSyncExternalStore(subscribe, isLowPowerDevice, serverSnapshot)
}
