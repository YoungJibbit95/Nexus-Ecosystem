import React, { lazy, Suspense, useId, useLayoutEffect, useRef, useState } from 'react'
import { workspaceOperation } from '../storage/workspaceOperation'
import { bindAgentStudio } from './studioBridge'
import type { StudioArea, StudioStore } from './studioProject'
import type { VisualSpec } from './visualSpec'
import './agentStudio.css'

const Studio = lazy(() => import('./AgentStudio'))
export type StudioHostProps = {
  authorize: (area: StudioArea) => Promise<boolean>
  getState: () => StudioStore
  name: string
  dark: boolean
  reduced: boolean
}

export function AgentStudioHost(props: StudioHostProps) {
  const [request, setRequest] = useState<{ spec?: VisualSpec; start?: 'project' }>()
  const open = useRef(false)
  const close = () => { open.current = false; setRequest(undefined) }
  useLayoutEffect(() => {
    const off = bindAgentStudio((spec, start) => {
      if (open.current || workspaceOperation.isActive()) return false
      open.current = true
      setRequest({spec,start})
      return true
    })
    const unsubscribe = workspaceOperation.subscribe(() => {
      if (open.current && workspaceOperation.blocksChat()) close()
    })
    return () => { off(); unsubscribe() }
  }, [])

  if (!request) return null
  return <StudioDialog {...props} {...request} close={close} />
}

function StudioDialog({ spec, start, close, ...props }: StudioHostProps & { spec?: VisualSpec; start?: 'project'; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useLayoutEffect(() => {
    const dialog = ref.current!
    const viewport = window.visualViewport
    const resize = () => {
      if (!viewport) return
      dialog.style.setProperty('--ns-height', viewport.height + 'px')
      dialog.style.setProperty('--ns-offset', viewport.offsetTop + 'px')
    }
    resize()
    dialog.showModal()
    viewport?.addEventListener('resize', resize)
    viewport?.addEventListener('scroll', resize)
    return () => {
      viewport?.removeEventListener('resize', resize)
      viewport?.removeEventListener('scroll', resize)
      dialog.close()
    }
  }, [])
  return <dialog ref={ref} className="nx-studio" aria-labelledby={heading}
    data-mode={props.dark ? 'dark' : 'light'} data-reduced={props.reduced}
    onCancel={e => { e.preventDefault(); close() }}
    onKeyDown={e => e.stopPropagation()}>
    <header className="ns-head">
      <svg viewBox="0 0 32 32" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 11 16 5 27 11 16 17ZM5 16 16 22 27 16M5 21 16 27 27 21" />
      </svg>
      <div><h2 id={heading}>Agentenstudio</h2><p>DevTools · {props.name}</p></div>
      <button type="button" aria-label="Studio schließen" onClick={close}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6 18 18M6 18 18 6"/></svg>
      </button>
    </header>
    <Suspense fallback={<p role="status" className="ns-wait">Studio wird geladen …</p>}>
      <Studio {...props} spec={spec} start={start} />
    </Suspense>
  </dialog>
}
