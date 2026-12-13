import type { TelemetryDelivery } from './flush'

/** One notice per mounted publisher. Reads status without rearming persisted batches. */
export function showTelemetryStatus(delivery: TelemetryDelivery, appKeyOnly: boolean) {
  const panel = document.createElement('aside')
  panel.setAttribute('aria-label', 'Telemetrie')
  Object.assign(panel.style, {
    position: 'fixed', insetInline: '1rem', bottom: '1rem', zIndex: '2147483647',
    maxWidth: '36rem', marginInline: 'auto', padding: '0.75rem', borderRadius: '0.5rem',
    backgroundColor: '#222', color: '#fff',
  })
  const message = document.createElement('div')
  message.setAttribute('role', 'status')
  const retry = document.createElement('button')
  retry.type = 'button'
  retry.textContent = 'App-Schlüssel wieder freigegeben – Versand erneut versuchen'
  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = 'Schließen'
  close.onclick = () => panel.remove()
  panel.append(message, retry, close)
  let mounted = true
  let revision = 0

  async function refresh(notice?: string) {
    const current = ++revision
    retry.hidden = true
    let pause
    try {
      pause = await delivery.authenticationPause()
    } catch {
      if (!notice) return
    }
    if (!mounted || current !== revision) return
    const details: string[] = []
    if (pause) {
      details.push('Telemetrie pausiert (HTTP ' + pause.status + ').')
      details.push(appKeyOnly ? 'Die Freigabe des App-Schlüssels muss wiederhergestellt werden.' : 'Diese Ereignisse sind an die bisherige Sitzung gebunden. Nach einer neuen Anmeldung bleiben sie in der alten Warteschlange.')
      if (pause.replayUntil) details.push('Die Frist für einen Wiederholungsversuch endet am ' + new Date(pause.replayUntil).toLocaleString() + '.')
      if (pause.expiredEvents) details.push('Bereits verworfene Ereignisse: ' + pause.expiredEvents + '.')
    }
    if (notice) details.push(notice)
    retry.hidden = !(pause && appKeyOnly)
    if (!details.length) {
      panel.remove()
      return
    }
    message.textContent = details.join(' ')
    if (!panel.isConnected) document.body.append(panel)
  }

  retry.onclick = async () => {
    if (!appKeyOnly || !mounted || retry.disabled || retry.hidden) return
    retry.disabled = true
    try {
      const remaining = await delivery.resumeAfterAuthentication()
      if (remaining) await refresh()
    } catch {
      await refresh('Der Zustellstatus konnte nicht geprüft werden.')
    } finally {
      retry.disabled = false
    }
  }
  const unsubscribe = delivery.observe(notice => { void refresh(notice) })
  void refresh()
  return () => {
    mounted = false
    unsubscribe()
    panel.remove()
  }
}
