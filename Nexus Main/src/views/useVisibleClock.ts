import { useEffect, useRef, useState } from 'react'
import { useActiveViewCommandScope } from '../app/ViewCommandScope'

/** UI time only. Notification delivery runs independently of view visibility. */
export function useVisibleClock(periodMs: number) {
  const active = useActiveViewCommandScope()
  const [now, setNow] = useState(() => new Date())
  const wasActive = useRef(active)
  useEffect(() => {
    const resumed = !wasActive.current
    wasActive.current = active
    if (!active) return
    let timer: number | undefined
    const tick = () => setNow(new Date())
    const sync = () => {
      window.clearInterval(timer)
      if (document.hidden) return
      tick()
      timer = window.setInterval(tick, periodMs)
    }
    if (resumed) sync()
    else if (!document.hidden) timer = window.setInterval(tick, periodMs)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('focus', sync)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('focus', sync)
    }
  }, [active, periodMs])
  return now
}
