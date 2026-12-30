import React, { createContext } from 'react'
import { CircleUserRound, CloudOff, RefreshCw } from 'lucide-react'
import type { View } from '../Sidebar'
import { MobileSheet } from './MobileViewContract'
import { destinations } from './destinations'
import { viewAdvice, type ViewAccount } from './viewAdvice'
import './mobileAccess.css'

// Settings may still be loading or already mounted in the background.
// A request is consumed once, when the account page can actually open.
export const AccountPageRequest = createContext<(() => void) | null>(null)

export type AccessState = {
  checking: boolean
  blockedView: View | null
  reason: string | null
}

export const idleAccess: AccessState = { checking: false, blockedView: null, reason: null }

export function MobileAccessNotice({ state, account, view, available, navigate, openAccount, retry, dismiss }: {
  state: AccessState
  view: View
  available: View[]
  navigate: (id: View) => void
  account: ViewAccount
  openAccount: () => void
  retry: (view: View) => void
  dismiss: () => void
}) {
  if (state.checking) return <div className="nx-access-check" role="status">Zugriff wird geprüft …</div>
  const id = state.blockedView
  if (!id) return null
  const { label, icon: Icon } = destinations[id]
  const offline = state.reason === 'OFFLINE_FREE_TIER_BLOCKED'
  const { action, message } = viewAdvice(account, state.reason, label)
  const canRetry = action === 'retry'
  const alternative = id === 'canvas' ? 'files' : 'dashboard'
  const showAlternative = action === 'alternative' && view !== alternative && available.includes(alternative)
  return <MobileSheet open onClose={dismiss} title={label}>
    <div className="nx-access-content">
      <div><span aria-hidden="true">{offline ? <CloudOff size={21}/> : <Icon size={21}/>}</span>
        <p>{message}</p></div>
      {showAlternative && <button type="button" className="nx-access-next" onClick={() => navigate(alternative)}>
        {alternative === 'files' ? 'Dateien öffnen' : 'Heute öffnen'}
      </button>}
      {(canRetry || action === 'account') && <button type="button" className="nx-access-next"
        onClick={canRetry ? () => retry(id) : openAccount}>
        {canRetry ? <RefreshCw size={18}/> : <CircleUserRound size={18}/>}
        {canRetry ? 'Erneut prüfen' : 'Nexus-Konto öffnen'}
      </button>}
      <button type="button" data-initial-focus onClick={dismiss}>
        {account === 'local' ? 'Lokal weiterarbeiten' : 'Zurück zu „' + destinations[view].label + '“'}
      </button>
    </div>
  </MobileSheet>
}
