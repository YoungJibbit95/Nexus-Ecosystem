import React, { useId, useLayoutEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useActiveViewCommandScope } from '../../app/ViewCommandScope'

type MobileHeaderProps = {
  title: string
  subtitle?: string
  right?: React.ReactNode
  sticky?: boolean
}

export function MobileViewHeader({ title, subtitle, right, sticky }: MobileHeaderProps) {
  return <header className="nx-screen-heading" data-sticky={!!sticky}>
    <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
    {right && <div className="nx-screen-tools">{right}</div>}
  </header>
}

type MobileSheetProps = {
  open: boolean
  onClose: () => void
  title?: string
  children: React.ReactNode
  footer?: React.ReactNode
  mode?: 'bottom' | 'fullscreen'
  zIndex?: number
  maxHeight?: string
}

/** Use the WebView's top layer. A transformed, cached screen must never clip a
 * sheet or leave an invisible modal over the next screen. */
export function MobileSheet({ open, onClose, title, children, footer, mode = 'bottom', maxHeight = '88dvh' }: MobileSheetProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const active = useActiveViewCommandScope()
  const visible = open && active
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!visible || !dialog) return
    const previous = document.activeElement
    dialog.showModal()
    const focus = dialog.querySelector<HTMLElement>('[data-initial-focus]')
    focus?.focus({ preventScroll: true })
    return () => {
      dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected && previous.getClientRects().length) {
        previous.focus({ preventScroll: true })
      }
    }
  }, [visible])

  if (!visible) return null
  return <dialog ref={ref} className="nx-sheet" role="dialog" aria-modal="true"
    data-mode={mode} aria-labelledby={titleId}
    style={{ '--sheet-limit': maxHeight } as React.CSSProperties}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
      if (event.clientY < top || event.clientY > bottom || event.clientX < left || event.clientX > right) onClose()
    }}>
    <header className="nx-sheet-title">
      <h2 id={titleId}>{title || 'Weitere Optionen'}</h2>
      <button type="button" className="nx-touch-icon" aria-label="Schließen" onClick={onClose}><X size={21}/></button>
    </header>
    <div className="nx-mobile-sheet-content">{children}</div>
    {footer && <footer>{footer}</footer>}
  </dialog>
}

export function MobileStickyBar({ children, hidden = false }: { children: React.ReactNode; hidden?: boolean }) {
  return hidden ? null : <div className="nx-sticky-bar">{children}</div>
}
