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
  describedBy?: string
  children: React.ReactNode
  footer?: React.ReactNode
  mode?: 'bottom' | 'fullscreen'
  zIndex?: number
  maxHeight?: string
}

// The native dialog makes the page inert, but the browser can still move
// hardware-keyboard focus to its toolbar at either end of the sheet.
function wrapSheetFocus(event: React.KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
  const dialog = event.currentTarget
  const current = document.activeElement
  if (!current || current.closest('dialog') !== dialog) return
  const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
    'button, a[href], input, select, textarea, summary, [contenteditable="true"], [tabindex]',
  )).filter(control => control.tabIndex >= 0 && !control.matches(':disabled') &&
    !control.closest('[hidden], [inert]') && control.closest('dialog') === dialog &&
    control.getClientRects().length && getComputedStyle(control).visibility === 'visible')
  const first = controls[0], last = controls[controls.length - 1]
  if (!first || (event.shiftKey ? current !== first : current !== last)) return
  event.preventDefault()
  const destination = event.shiftKey ? last : first
  destination.focus()
}

/** Use the WebView's top layer. A transformed, cached screen must never clip a
 * sheet or leave an invisible modal over the next screen. */
export function MobileSheet({ open, onClose, title, describedBy, children, footer, mode = 'bottom', maxHeight = '88dvh' }: MobileSheetProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const active = useActiveViewCommandScope()
  const visible = open && active
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!visible || !dialog) return
    const previous = document.activeElement
    const focus = dialog.querySelector<HTMLElement>('[data-initial-focus]')
    // Let WebKit focus the field during the opening gesture, without a detour via Close.
    const addAutofocus = focus && !focus.autofocus
    if (addAutofocus) focus.autofocus = true
    dialog.showModal()
    if (addAutofocus) focus.autofocus = false
    if (focus && document.activeElement !== focus) focus.focus({ preventScroll: true })
    return () => {
      dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected && previous.getClientRects().length) {
        previous.focus({ preventScroll: true })
      }
    }
  }, [visible])

  if (!visible) return null
  return <dialog ref={ref} className="nx-sheet" role="dialog" aria-modal="true"
    data-mode={mode} aria-labelledby={titleId} aria-describedby={describedBy}
    style={{ '--sheet-limit': maxHeight } as React.CSSProperties}
    onKeyDown={wrapSheetFocus}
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
