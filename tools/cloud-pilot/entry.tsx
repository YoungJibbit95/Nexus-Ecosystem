import React from 'react'
import { createRoot } from 'react-dom/client'
import { InboxView } from '@nexus/core/cloud-pilot/InboxView'
import { createInboxApi } from '@nexus/core/cloud-pilot/client'

declare const PILOT_CLIENT: 'main' | 'mobile'
const el = document.getElementById('root')!
const session = document.querySelector<HTMLMetaElement>('meta[name=session]')!.content
const marker = 'nx-pilot-' + session

async function start() {
  if (location.hostname !== '127.0.0.1' || !navigator.locks || !crypto.randomUUID) {
    throw new Error('Der lokale Test braucht einen aktuellen Browser auf diesem Rechner.')
  }
  await navigator.locks.request('nx-cloud-pilot', { ifAvailable: true }, async lock => {
    if (!lock) throw new Error('Dieser Eingang ist bereits offen. Bitte den ersten Tab verwenden.')
    let browser = localStorage.getItem(marker)
    if (!browser) {
      if (localStorage.length || !indexedDB.databases || (await indexedDB.databases()).length) {
        throw new Error('Hier existiert bereits ein Speicher. Bitte in einem neuen privaten Fenster testen.')
      }
      browser = crypto.randomUUID()
      localStorage.setItem(marker, browser)
    }
    async function post(route: string, payload: unknown) {
      let response
      try {
        response = await fetch('/api/pilot/' + route, {
          method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(6000),
          headers: { 'Content-Type': 'application/json', 'X-Pilot-Session': session, 'X-Pilot-Browser': browser! },
          body: JSON.stringify(payload),
        })
      } catch { throw new Error('Lokaler Testserver nicht erreichbar.') }
      if (response.status === 409) throw new Error('Das Ziel ist in einem anderen Profil geöffnet oder der Auftrag wurde bereits entschieden.')
      if (!response.ok) throw new Error('Der Eingang ist nicht verfügbar. Bitte den Testserver prüfen.')
      return response.json()
    }
    // Never load app stores before checking for an isolated, single-writer profile.
    const { connectPilot } = await import('@/app/cloudPilot')
    const adapter = await connectPilot()
    const api = createInboxApi(adapter, {
      list: () => post('list', {}),
      resolve: async (id, decision) => {
        const receipt = await post('resolve', { id, decision })
        if (receipt.id !== id || receipt.status !== decision) throw new Error('Unklare Rückmeldung.')
      },
    })
    createRoot(el).render(<InboxView client={PILOT_CLIENT} api={api} />)
    await new Promise<void>(() => {}) // Keep the exclusive lock until this document is destroyed.
  })
}

start().catch(error => {
  el.setAttribute('role', 'alert')
  el.textContent = error instanceof Error ? error.message : 'Start fehlgeschlagen.'
})
