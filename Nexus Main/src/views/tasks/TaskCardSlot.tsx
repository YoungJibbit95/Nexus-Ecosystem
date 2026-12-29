import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { TaskBoardRow } from './taskBoardModel'

// Keep a lightweight, focusable position for each task. The column owns one
// observer, even for thousands of variable-height cards and nested scrollers.
type Column = { observer: IntersectionObserver; listeners: Map<Element, (entry: IntersectionObserverEntry) => void> }
const columns = new WeakMap<Element, Column>()

// Use a conservative card height for the first paint. The column observer
// fills the exact 420px overscan, including after a resize or scroll jump.
export function initialTaskCards(viewHeight: number): number {
  const chrome = 240
  const estimatedRow = 132
  return Math.min(6, Math.max(4, Math.ceil((viewHeight - chrome) / estimatedRow)))
}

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
  const state = useRef({ height: 180, dragging: false, nearby: initial, alignEnd: false, transferFocus: false }).current
  const release = () => {
    if (state.nearby || state.dragging || slot.current?.matches(':focus-within')) return
    setMounted(false)
  }
  useLayoutEffect(() => {
    const unsubscribe = observe(slot.current!, entry => {
      if (!entry.boundingClientRect.height) return
      // The first delivery includes every offscreen placeholder. They have
      // no content to release, so avoid focus checks and empty state updates.
      if (!entry.isIntersecting && !state.nearby) return
      state.nearby = entry.isIntersecting
      if (state.nearby) {
        const root = slot.current?.nextElementSibling ? null : slot.current?.closest('.nx-tasks-column-list')
        // Expanding the last estimated card can otherwise move the scrollbar
        // away from the bottom after an End key or a fast thumb drag.
        state.alignEnd = Boolean(root && root.scrollTop > 0 &&
          root.scrollHeight - root.clientHeight - root.scrollTop < 2)
        setMounted(true)
      }
      else {
        state.height = entry.boundingClientRect.height
        release()
      }
    })
    if (!unsubscribe) setMounted(true)
    return unsubscribe
  }, [state])
  useLayoutEffect(() => {
    if (mounted && state.alignEnd) {
      state.alignEnd = false
      const root = slot.current?.closest('.nx-tasks-column-list')
      if (root) root.scrollTop = root.scrollHeight
    }
    if (mounted && (document.activeElement === slot.current || (state.transferFocus && document.activeElement === document.body))) {
      slot.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    }
    state.transferFocus = false
  }, [mounted, state])

  return <div ref={slot} role="group" aria-label={row.task.title} tabIndex={mounted ? -1 : 0}
    style={{ display: 'flow-root', height: mounted ? undefined : state.height }}
    onFocus={event => {
      if (event.target === slot.current && !mounted) {
        state.transferFocus = true
        setMounted(true)
      }
    }} onBlur={() => queueMicrotask(release)}
    onDragStartCapture={() => { state.dragging = true }}
    onDragEndCapture={() => { state.dragging = false; queueMicrotask(release) }}>
    {mounted ? renderCard(row) : null}
  </div>
})
