import React, { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

// One observer for the entire pane. Once visited, retain the card's local
// expansion state, command feedback and focus even when it scrolls away.
function makeQueue(root: HTMLElement) {
  const pending = new Map<Element, () => void>()
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) pending.get(entry.target)?.()
  }, { root, rootMargin: '360px 0px' })
  const revealAll = () => flushSync(() => pending.forEach(reveal => reveal()))
  window.addEventListener('beforeprint', revealAll)
  return {
    observe(slot: HTMLElement, reveal: () => void) {
      pending.set(slot, reveal)
      observer.observe(slot)
      return () => {
        observer.unobserve(slot)
        pending.delete(slot)
        if (!pending.size) {
          observer.disconnect()
          window.removeEventListener('beforeprint', revealAll)
          queues.delete(root)
        }
      }
    },
  }
}
const queues = new WeakMap<HTMLElement, ReturnType<typeof makeQueue>>()
// A collapsed single-line card plus its 8px gap. Mounted cards size naturally.
const estimatedRowHeight = 80

export function ReminderSlot({ eager, last, label, children }: {
  eager: boolean; last: boolean; label: string; children: React.ReactNode
}) {
  const slot = useRef<HTMLDivElement>(null)
  const [shown, show] = useState(eager)
  const focus = useRef(false)
  const alignEnd = useRef(false)
  useLayoutEffect(() => {
    const node = slot.current!
    const root = node.closest<HTMLElement>('[data-reminder-list]')
    if (shown) {
      if (alignEnd.current && root) root.scrollTop = root.scrollHeight
      alignEnd.current = false
      if (focus.current && document.activeElement === node) {
        node.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
      }
      focus.current = false
      return
    }
    if (eager || !root || typeof IntersectionObserver === 'undefined') {
      show(true)
      return
    }
    let queue = queues.get(root)
    if (!queue) {
      queue = makeQueue(root)
      queues.set(root, queue)
    }
    return queue.observe(node, () => {
      alignEnd.current = last && root.scrollTop > 0 && root.scrollHeight - root.clientHeight - root.scrollTop < 2
      show(true)
    })
  }, [eager, last, shown])

  return <div ref={slot} data-reminder-slot="" role="group" aria-label={label}
    tabIndex={shown ? -1 : 0} style={shown ? undefined : { height: estimatedRowHeight }}
    onFocus={event => {
      if (shown || event.target !== slot.current) return
      focus.current = true
      show(true)
    }}>
    {shown && children}
  </div>
}
