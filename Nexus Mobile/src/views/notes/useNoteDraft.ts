import { useCallback, useEffect, useRef, useState } from 'react'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { persistenceRegistry } from '@nexus/core/storage/browserPersistence'
import { useApp, type Note } from '../../store/appStore'
import { useTheme } from '../../store/themeStore'
import { noteHistory } from './noteEditing'

// The parent keys this session by workspace generation AND note id.
export function useNoteDraft(note: Note | undefined, generation: number, active: boolean) {
  const id = note?.id
  const autosave = useTheme(s => s.editor.autosave)
  const interval = useTheme(s => s.editor.autosaveInterval)
  const [initialHistory] = useState(() => noteHistory((note?.content || '').replace(/\r\n?/g, '\n')))
  const history = useRef(initialHistory)
  const [text, setText] = useState(history.current.value)
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState('')
  const [failure, setFailure] = useState(false)
  const queued = useRef(false)
  const revision = useRef(0)
  const storedSource = useRef(note?.content)
  const valid = useCallback(() => draftRegistry.getGeneration() === generation, [generation])

  const flush = useCallback(() => {
    if (!queued.current || !valid() || !id) return
    const store = useApp.getState()
    const current = store.notes.find(item => item.id === id)
    if (!current) return
    queued.current = false
    storedSource.current = history.current.value
    if (current.content !== storedSource.current) store.updateNote(id, { content: storedSource.current })
    setPending(false)
  }, [id, valid])

  // The note may have been modified in a different view.
  useEffect(() => {
    if (note?.content === storedSource.current || queued.current) return
    storedSource.current = note?.content
    history.current = noteHistory((note?.content || '').replace(/\r\n?/g, '\n'))
    setText(history.current.value)
    revision.current++
    setStatus('')
    setFailure(false)
  }, [note?.content])

  const save = useCallback(async () => {
    if (!valid() || !id) return
    const currentRevision = revision.current
    flush()
    useApp.getState().saveNote(id)
    setStatus('Wird gespeichert …')
    let committed = false
    try { committed = await persistenceRegistry.flush() } catch { /* Show retry below. */ }
    if (revision.current !== currentRevision || !valid()) return
    if (!committed) useApp.getState().updateNote(id, { dirty: true })
    setFailure(!committed)
    setStatus(committed ? 'Gespeichert' : 'Speichern fehlgeschlagen. Bitte erneut versuchen.')
  }, [flush, id, valid])

  useEffect(() => {
    const unregister = draftRegistry.register(flush)
    const checkpoint = () => { flush(); void persistenceRegistry.flush().catch(() => setFailure(true)) }
    const onVisibilityChange = () => { if (document.hidden) checkpoint() }
    window.addEventListener('pagehide', checkpoint)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      unregister()
      window.removeEventListener('pagehide', checkpoint)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      flush()
    }
  }, [flush])
  useEffect(() => { if (!active) flush() }, [active, flush])
  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(flush, 900)
    return () => window.clearTimeout(timer)
  }, [pending, text, flush])
  useEffect(() => {
    if (!autosave || (!note?.dirty && !pending) || failure) return
    const timer = window.setTimeout(() => { void save() }, Math.max(300, interval))
    return () => window.clearTimeout(timer)
  }, [autosave, note, pending, text, interval, failure, save])
  useEffect(() => {
    if (!status || failure) return
    const timer = window.setTimeout(() => setStatus(''), 2400)
    return () => window.clearTimeout(timer)
  }, [status, failure])

  function publish(value: string) {
    if (!valid() || value === text) return
    revision.current++
    queued.current = true
    setText(value)
    setPending(true)
    setStatus('')
    setFailure(false)
  }

  return {
    text, flush, save, status, failure, dirty: pending || note?.dirty,
    canUndo: history.current.canUndo, canRedo: history.current.canRedo,
    current: () => history.current.value,
    change: (value: string, typing = false) => publish(history.current.change(value, typing)),
    undo: () => publish(history.current.undo()), redo: () => publish(history.current.redo()),
  }
}
