import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { scopedKey } from '../../app/mobileWorkspace'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { useSyncExternalStore } from 'react'
import { useActiveViewCommandScope } from '../../app/ViewCommandScope'
import './planner.css'

/** The native picker owns the whole heading, including the chevron. */
export function ViewPicker({ title, detail, children, section }: {
  title: string; detail?: string; children: ReactNode; section?: boolean
}) {
  const Heading = section ? 'h3' : 'h1'
  return <div className="view-picker">
    <Heading>{title}<ChevronDown size={16} aria-hidden="true"/></Heading>
    {detail && <small>{detail}</small>}
    {children}
  </div>
}

export function useOrganizer() {
  const active = useActiveViewCommandScope()
  const operation = useSyncExternalStore(workspaceOperation.subscribe, workspaceOperation.getSnapshot)
  const generation = useSyncExternalStore(draftRegistry.subscribe, draftRegistry.getGeneration)
  return { active, generation, frozen: operation.kind !== 'idle' }
}

export function useOrganizerClock(active: boolean) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!active) return
    const refresh = () => { if (!document.hidden) setNow(new Date()) }
    refresh()
    const timer = window.setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [active])
  return now
}

export function useShortcuts(active: boolean, handle: (key: string) => void) {
  const current = useRef(handle)
  current.current = handle
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || workspaceOperation.isActive() || document.querySelector('dialog[open],[aria-modal=true]')) return
      if ((event.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true],[role=dialog]')) return
      const key = event.key.toLowerCase()
      if (event.ctrlKey || event.metaKey) {
        if (key !== 'f') return
        event.preventDefault()
      }
      current.current(key)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}

export function useSavedChoice<T extends string>(name: string, choices: readonly T[], fallback: T) {
  const key = scopedKey(name)
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key) as T
      if (choices.includes(saved)) return saved
    } catch { /* Session-only when device storage is unavailable. */ }
    return fallback
  })
  useEffect(() => { try { localStorage.setItem(key, value) } catch { /* Session-only */ } }, [value, key])
  return [value, setValue] as const
}
