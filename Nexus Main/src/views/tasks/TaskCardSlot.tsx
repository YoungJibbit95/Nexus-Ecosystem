import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { TaskBoardRow } from './taskBoardModel'

// Keep a lightweight, focusable position for each task. The column owns one
// observer, even for thousands of variable-height cards and nested scrollers.
type Column = { observer: IntersectionObserver; listeners: Map<Element, (entry: IntersectionObserverEntry) => void> }
const columns = new WeakMap<Element, Column>()

function observe(slot: HTMLElement, notify: (entry: IntersectionObserverEntry) => void) {
  const root = slot.closest('.nx-tasks-column-list')
  if (!root || typeof IntersectionObserver === 'undefined') return
  let column = columns.get(root)
  if (!column) {
    const listeners: Column['listeners'] = new Map()
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) listeners.get(entry.target)?.(entry)
    }, { root, rootMargin: '420px 0px' })
    column = { observer, listeners }
    columns.set(root, column)
  }
  column.listeners.set(slot, notify)
  column.observer.observe(slot)
  return () => {
    column.listeners.delete(slot)
    column.observer.unobserve(slot)
    if (!column.listeners.size) {
      column.observer.disconnect()
      columns.delete(root)
    }
  }
}

export const TaskCardSlot = memo(function TaskCardSlot({ row, initial, renderCard }: {
  row: TaskBoardRow; initial: boolean; renderCard: (row: TaskBoardRow) => ReactNode
}) {
  const slot = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(initial)
  const height = useRef(180)
  const dragging = useRef(false)
  const nearby = useRef(initial)
  const alignEnd = useRef(false)
  const transferFocus = useRef(false)
  const release = () => {
    if (nearby.current || dragging.current || slot.current?.matches(':focus-within')) return
    setMounted(false)
  }
  useLayoutEffect(() => {
    const unsubscribe = observe(slot.current!, entry => {
      if (!entry.boundingClientRect.height) return
      nearby.current = entry.isIntersecting
      if (nearby.current) {
        const root = slot.current?.closest('.nx-tasks-column-list')
        // Expanding the last estimated card can otherwise move the scrollbar
        // away from the bottom after an End key or a fast thumb drag.
        alignEnd.current = Boolean(root && !slot.current?.nextElementSibling && root.scrollTop > 0 &&
          root.scrollHeight - root.clientHeight - root.scrollTop < 2)
        setMounted(true)
      }
      else {
        height.current = entry.boundingClientRect.height
        release()
      }
    })
    if (!unsubscribe) setMounted(true)
    return unsubscribe
  }, [])
  useLayoutEffect(() => {
    if (mounted && alignEnd.current) {
      alignEnd.current = false
      const root = slot.current?.closest('.nx-tasks-column-list')
      if (root) root.scrollTop = root.scrollHeight
    }
    if (mounted && (document.activeElement === slot.current || (transferFocus.current && document.activeElement === document.body))) {
      slot.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    }
    transferFocus.current = false
  }, [mounted])

  return <div ref={slot} role="group" aria-label={row.task.title} tabIndex={mounted ? -1 : 0}
    style={{ display: 'flow-root', height: mounted ? undefined : height.current }}
    onFocus={event => {
      if (event.target === slot.current && !mounted) {
        transferFocus.current = true
        setMounted(true)
      }
    }} onBlur={() => queueMicrotask(release)}
    onDragStartCapture={() => { dragging.current = true }}
    onDragEndCapture={() => { dragging.current = false; queueMicrotask(release) }}>
    {mounted ? renderCard(row) : null}
  </div>
})
