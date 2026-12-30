import React, { lazy, Suspense, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { workspaceOperation } from '../storage/workspaceOperation'
import { useCloudHubAvailable } from './hubAccess'
import './terminalAgentPanel.css'

function Icon({path}:{path:string}) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>
}

const TerminalAgent = lazy(() => import('./TerminalAgent').then(m => ({ default: m.TerminalAgent })))

function subscribePlan(update: () => void) {
  window.addEventListener('nexus-personal-plan-changed',update)
  return ()=>window.removeEventListener('nexus-personal-plan-changed',update)
}
function planAvailable() {
  try { return localStorage.getItem('nexus.chat.shortcut') === 'enabled' } catch { return false }
}

// Navigation hint only. TerminalAgent checks the current connection again.
// A revoked workspace chat must close even if a separate local sign-in is possible.
export function useTerminalAgent(
  requested: boolean,
  settingsAvailable: boolean,
  localBridge: boolean,
  dismiss: (message: string) => void,
) {
  const operation = useSyncExternalStore(workspaceOperation.subscribe, workspaceOperation.getSnapshot)
  // The mutation guard still blocks input. Keep the receipt and draft mounted
  // for journaled entries, but dismiss them for a replacement or recovery.
  const updating = workspaceOperation.blocksChat()
  const personal = useSyncExternalStore(subscribePlan, planAvailable, () => false)
  const cloud = useCloudHubAvailable() && settingsAvailable
  const startedWithCloud = useRef(false)
  const available = operation.kind === 'idle' && (cloud || (localBridge && personal))
  const showChat = requested && !updating && (cloud || (localBridge && !startedWithCloud.current))
  useLayoutEffect(() => {
    if (!requested) startedWithCloud.current = false
    else if (!showChat) dismiss(updating
      ? 'Der Workspace wird aktualisiert. Öffne den Chat danach erneut.'
      : 'Der Agentenchat ist hier nicht verfügbar. Prüfe deinen Zugang in den Cloud-Einstellungen.')
    else if (cloud) startedWithCloud.current = true
  }, [requested, showChat, updating, cloud, dismiss])
  return { available, showChat }
}

type PanelProps = {
  mode: string
  onBack: () => void
  onMinimize: () => void
  onClose: () => void
}

export function TerminalAgentPanel({ mode, onBack, onMinimize, onClose }: PanelProps) {
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true })
  }, [])
  return <div ref={panel} tabIndex={-1} role="region" aria-label="Agentenchat" data-mode={mode}
    className="nx-terminal-agent" onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.defaultPrevented) {
        event.preventDefault()
        onBack()
      }
    }}>
    <div className="nx-ta-head">
      <button type="button" onClick={onBack} aria-label="Zurück zum Terminal" title="Zurück zum Terminal (Esc)">
        <Icon path="M19 12H5m7-7-7 7 7 7"/><span>Terminal</span>
      </button>
      <strong>Agentenchat</strong>
      <button type="button" onClick={onMinimize} aria-label="Minimieren" title="Minimieren"><Icon path="m6 6 6 6 6-6m-12 6 6 6 6-6"/></button>
      <button type="button" onClick={onClose} aria-label="Schließen" title="Schließen"><Icon path="M6 6l12 12M6 18 18 6"/></button>
    </div>
    <Suspense fallback={<div className="nx-ta-loading" role="status">Chat wird geöffnet …</div>}>
      <TerminalAgent onBack={onBack} leave={onClose}/>
    </Suspense>
  </div>
}
