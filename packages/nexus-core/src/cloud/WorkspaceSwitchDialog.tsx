import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import './WorkspaceSwitchDialog.css'

type Props = {
  children: React.ReactNode
  dismiss: () => void
  confirm: () => string | undefined
  create?: boolean
}

// WKWebView localizes window.confirm independently of the app language.
export function WorkspaceSwitchDialog({children, dismiss, confirm, create}: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [error,setError] = useState('')
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog className="nx-workspace-switch" ref={ref} lang="de"
    aria-labelledby={id} aria-describedby={id+'-detail'}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); dismiss() }}
    onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}>
    <h2 id={id}>{create ? 'Workspace anlegen?' : 'Workspace wechseln?'}</h2>
    <p id={id+'-detail'}>{children}</p>
    {error && <p role="alert">{error}</p>}
    <div>
      <button type="button" onClick={dismiss}>Abbrechen</button>
      <button type="button" className="nx-switch-confirm" onClick={()=>{
        if (!ref.current?.open) return
        const failure = confirm()
        if (failure) setError(failure)
        else dismiss()
      }}>{create ? 'Anlegen und öffnen' : 'Workspace wechseln'}</button>
    </div>
  </dialog>
}
