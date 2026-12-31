import React from 'react'
import '../../Nexus Main/src/index.css'
import '../../Nexus Main/src/app/NexusV6ViewShell.css'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { MainViewHost } from '../../Nexus Main/src/app/mainViewHost'
import { useApp } from '../../Nexus Main/src/store/appStore'
import { workspaceOperation } from '../../packages/nexus-core/src/storage/workspaceOperation'

const stage = new URLSearchParams(location.search).get('stage') || 'after'
const checks: string[] = []
const evidence: Record<string, unknown> = { stage, hidden: [], active: [], deadlines: [] }
const assert = (value: unknown, message: string) => { if (!value) throw new Error(message); checks.push(message) }
const settle = () => new Promise(resolve => setTimeout(resolve, 80))
const waitFor = async (selector: string) => {
  for (let index = 0; index < 300; index++) { const value = document.querySelector(selector); if (value) return value; await settle() }
  throw new Error(`View ${view} did not render ${selector}`)
}
const key = (target: EventTarget, name: string, options: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...options })
  flushSync(() => target.dispatchEvent(event))
  return event.defaultPrevented
}
const input = (target: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  flushSync(() => { setter.call(target, value); target.dispatchEvent(new Event('input', { bubbles: true })); target.dispatchEvent(new Event('change', { bubbles: true })) })
}
const seedTask = (id: string, deadline?: string) => ({ id, title: `Synthetic ${id}`, desc: 'Keep description', status: 'todo' as const, priority: 'low' as const, deadline, tags: [], subtasks: [], created: '2026-01-01', updated: '2026-01-01' })
const root = createRoot(document.getElementById('root')!)
let view = 'tasks'
const mounted = ['tasks', 'notes', 'canvas', 'calendar', 'flux', 'reminders', 'files'] as any
const render = () => flushSync(() => root.render(<MainViewHost view={view as any} mountedViews={mounted} availableViews={mounted} reducedMotion onRequestViewChange={next => { view = String(next); render() }} onPrefetchView={() => {}} onOpenWalkthrough={() => {}} />))
const taskSearchSelector = 'input[type="search"][aria-label="Aufgaben suchen"]'
const viewRoots: Record<string, string> = { tasks: taskSearchSelector, notes: '.nx-notes-v6', canvas: '.nx-canvas-v6', calendar: '.nx-calendar-view', flux: '.nx-flux-v6', reminders: '.nx-reminders-v6', files: 'input[aria-label="Dateien durchsuchen"]' }
const switchView = async (next: string) => { view = next; render(); await waitFor(`.nx-v6-view-shell[data-view="${next}"][data-active="true"] ${viewRoots[next]}`); await settle() }
const visible = (element: Element) => element.getClientRects().length > 0
const tasksSearch = () => document.querySelector<HTMLInputElement>(taskSearchSelector)!
const waitModalClosed = async () => {
  for (let index = 0; index < 100; index++) { if (!document.querySelector('.nx-task-modal-sheet')) return; await settle() }
  throw new Error('Task modal did not finish closing')
}

async function run() {
  await useApp.persist.rehydrate()
  useApp.setState({ tasks: [seedTask('timed', '2026-11-03T16:22:33.123456+02:00')], reminders: [], notes: [{ id: 'synthetic-note', title: 'Synthetic note', content: 'Unrelated editor', tags: [], created: '2026-01-01', updated: '2026-01-01', dirty: false }], activeNoteId: 'synthetic-note', openNoteIds: ['synthetic-note'] })
  localStorage.removeItem('nx-tasks-work-mode-v1')
  render()
  await waitFor(taskSearchSelector)
  await settle()
  if (stage === 'visual') {
    flushSync(() => document.querySelector('.nx-task-card')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    await waitFor('.nx-task-modal-sheet')
    await new Promise(resolve => setTimeout(resolve, 500))
    assert(Boolean(document.querySelector('[role="dialog"][aria-modal="true"]')), 'Styled visual fixture shows the actual labelled Task dialog')
    return { ok: true, checks, evidence }
  }
  const editable = document.createElement('textarea')
  editable.setAttribute('aria-label', 'Synthetic unrelated editor')
  document.body.append(editable)
  const select = document.createElement('select')
  document.body.append(select)
  const contenteditable = document.createElement('div')
  contenteditable.contentEditable = 'true'
  contenteditable.innerHTML = '<span>Editable descendant</span>'
  document.body.append(contenteditable)

  for (const hiddenView of ['notes', 'canvas', 'calendar', 'flux', 'reminders', 'files']) {
    await switchView(hiddenView)
    const inactive = document.querySelector<HTMLElement>('.nx-v6-view-shell[data-view="tasks"][data-active="false"]')?.closest<HTMLElement>('[inert]')
    assert(inactive && (getComputedStyle(inactive).display === 'none' || getComputedStyle(inactive).contentVisibility === 'hidden'),
      `Tasks pane stays inert and hidden while ${hiddenView} owns the view`)
    const before = JSON.stringify(useApp.getState().tasks)
    for (const letter of ['t', 'e', 'g']) key(document.body, letter)
    editable.focus()
    const prevented = key(editable, 'f', { ctrlKey: true })
    const row = { view: hiddenView, taskMutation: before !== JSON.stringify(useApp.getState().tasks), editorSearchPrevented: prevented, focusRetained: document.activeElement === editable }
    ;(evidence.hidden as unknown[]).push(row)
    if (!['before', 'files-before'].includes(stage)) assert(!row.taskMutation && !prevented && row.focusRetained, `${hiddenView}: hidden Tasks cannot mutate or steal editor search`)
    if (hiddenView === 'notes' && !['before', 'files-before'].includes(stage)) {
      key(document.body, '3', { ctrlKey: true })
      const noteEditor = await waitFor('.nx-notes-v6 textarea[aria-label="Markdown-Editor"]') as HTMLTextAreaElement
      assert(Boolean(noteEditor), 'Actual Notes editor is mounted in the active view')
      noteEditor.focus()
      const handled = key(noteEditor, 'f', { ctrlKey: true })
      const noteSearch = document.querySelector<HTMLInputElement>('.nx-notes-v6 input[aria-label="Notizen durchsuchen"]')
      assert(handled && noteSearch && document.activeElement === noteSearch && document.activeElement !== tasksSearch(),
        'Active Notes owns Ctrl+F in the editor without hidden Tasks stealing focus')
    }
  }

  if (stage === 'files-before') return { ok: true, checks, evidence }

  if (stage === 'after') {
    await switchView('files')
    const fileSearch = document.querySelector<HTMLInputElement>(viewRoots.files)!
    const fileItems = () => document.querySelectorAll('.nx-files-v7-library .nx-files-card')
    assert(fileItems().length >= 2, 'Files library contains both synthetic fixture items')
    assert(!key(document.body, 'g'), 'Files does not claim the retired grid shortcut')
    assert(key(document.body, 'f', { ctrlKey: true }) && document.activeElement === fileSearch, 'Active Files Ctrl+F focuses its own search')
    input(fileSearch, 'Synthetic note')
    await settle()
    assert(fileItems().length === 1 && fileItems()[0].textContent?.includes('Synthetic note'), 'Files filters the library by text')
    input(fileSearch, '')
    await settle()
    assert(fileItems().length >= 2, 'Files restores the library when the filter is cleared')
    editable.focus()
    assert(!key(editable, 'f', { ctrlKey: true }) && document.activeElement === editable, 'Active Files preserves editor Ctrl+F and focus')
    for (const options of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { isComposing: true }, { keyCode: 229 }, { repeat: true }]) {
      assert(!key(document.body, 'g', options) && fileItems().length >= 2, `Files ignores modified/composing/repeated g: ${JSON.stringify(options)}`)
    }
    await workspaceOperation.run(async () => {
      assert(!key(document.body, '/') && !key(document.body, 'f', { ctrlKey: true }), 'Workspace replacement pauses Files keyboard commands')
    })
    await switchView('notes')
    assert(!key(document.body, '/') && document.activeElement !== fileSearch, 'Cached Files leaves search alone while Notes is active')
    await switchView('flux')
    const count = useApp.getState().tasks.length
    assert(key(document.body, 't', { ctrlKey: true, shiftKey: true }) && useApp.getState().tasks.length === count, 'Active Flux Ctrl+Shift+T opens capture without creating a placeholder')
    await waitFor('.nx-agenda-editor-layer:not([hidden]) .nx-agenda-editor')
    assert(view === 'calendar', 'Flux task capture hands off to the acknowledged Agenda editor')
    key(document.body, 'Escape')
  }

  await switchView('tasks')
  editable.blur()
  for (const letter of ['t', 'e', 'g']) {
    const count = useApp.getState().tasks.length
    const prevented = key(document.body, letter)
    const row = { key: letter, prevented, added: useApp.getState().tasks.length - count }
    ;(evidence.active as unknown[]).push(row)
    assert(prevented && row.added === 1, `Active Tasks ${letter} shortcut creates exactly one task`)
  }
  assert(key(document.body, 'f', { ctrlKey: true }) && document.activeElement === tasksSearch(), 'Active Tasks Ctrl+F focuses its own search')
  input(tasksSearch(), 'no-match-for-task-filter')
  await settle()
  assert(!document.querySelector('.nx-task-card'), 'Tasks search hides unrelated cards')
  input(tasksSearch(), 'Synthetic timed')
  await settle()
  assert(document.querySelectorAll('.nx-task-card').length === 1, 'Tasks search shows only the requested card')
  input(tasksSearch(), '')
  tasksSearch().blur()
  for (const target of [editable, select, contenteditable.firstElementChild!]) {
    const count = useApp.getState().tasks.length
    for (const letter of ['t', 'e', 'g']) key(target, letter)
    const prevented = key(target, 'f', { ctrlKey: true })
    if (stage !== 'before') assert(useApp.getState().tasks.length === count && !prevented, `${target.tagName}: editable target keeps mutation/search keys`)
  }
  for (const options of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { isComposing: true }, { keyCode: 229 }, { repeat: true }]) {
    const count = useApp.getState().tasks.length
    key(document.body, 't', options)
    if (stage !== 'before') assert(useApp.getState().tasks.length === count, `Modified/composing/repeated Task key is ignored: ${JSON.stringify(options)}`)
  }
  const handledElsewhere = new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true })
  handledElsewhere.preventDefault()
  const beforeHandledEvent = useApp.getState().tasks.length
  flushSync(() => document.body.dispatchEvent(handledElsewhere))
  if (stage !== 'before') assert(useApp.getState().tasks.length === beforeHandledEvent, 'Task shortcut respects an event already handled by another owner')
  await workspaceOperation.run(async () => {
    const count = useApp.getState().tasks.length
    key(document.body, 't')
    const prevented = key(document.body, 'f', { ctrlKey: true })
    if (stage !== 'before') assert(count === useApp.getState().tasks.length && !prevented, 'Workspace replacement pauses view keyboard mutations and search')
  })

  for (const deadline of ['2026-11-03T16:22:33.123456+02:00', '2026-11-03T12:22:33.123Z', '2026-11-03']) {
    flushSync(() => useApp.setState({ tasks: [seedTask('deadline-roundtrip', deadline)] }))
    await settle()
    const card = document.querySelector('.nx-task-card')!
    flushSync(() => card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    await waitFor('.nx-task-modal-sheet')
    input(document.querySelector<HTMLInputElement>('.nx-task-modal-sheet input[name="taskTitle"]')!, 'Unrelated title edit')
    const save = [...document.querySelectorAll<HTMLButtonElement>('.nx-task-modal-sheet button')].find(button => button.textContent?.trim() === 'Speichern')!
    flushSync(() => save.click())
    await waitModalClosed()
    const saved = useApp.getState().tasks[0].deadline
    assert(useApp.getState().tasks[0].title === 'Unrelated title edit', 'Actual Task form saved the unrelated title edit')
    ;(evidence.deadlines as unknown[]).push({ original: deadline, saved, unchanged: saved === deadline })
    if (stage !== 'before') assert(saved === deadline, `Actual Task form unrelated title edit preserves ${deadline} exactly`)
  }
  if (stage !== 'before') {
    const deadline = '2026-11-03T16:22:33.123456+02:00'
    flushSync(() => useApp.setState({ tasks: [seedTask('deadline-date-edit', deadline)] }))
    await settle()
    flushSync(() => document.querySelector('.nx-task-card')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    await waitFor('.nx-task-modal-sheet')
    input(document.querySelector<HTMLInputElement>('.nx-task-modal-sheet input[aria-label="Deadline date"]')!, '2026-11-05')
    flushSync(() => [...document.querySelectorAll<HTMLButtonElement>('.nx-task-modal-sheet button')].find(button => button.textContent?.trim() === 'Speichern')!.click())
    await waitModalClosed()
    evidence.explicitDateEdit = useApp.getState().tasks[0].deadline
    assert(useApp.getState().tasks[0].deadline === '2026-11-05T16:22:33.123456+02:00', 'Explicit date edit preserves existing time, offset and precision')
    for (const sample of [{ original: '2026-11-03', date: '2026-11-05', expected: '2026-11-05' }, { original: '2026-11-03T12:22:33.123Z', date: '', expected: undefined }]) {
      flushSync(() => useApp.setState({ tasks: [seedTask('explicit-deadline-kind', sample.original)] }))
      await settle()
      flushSync(() => document.querySelector('.nx-task-card')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
      await waitFor('.nx-task-modal-sheet')
      input(document.querySelector<HTMLInputElement>('.nx-task-modal-sheet input[aria-label="Deadline date"]')!, sample.date)
      flushSync(() => [...document.querySelectorAll<HTMLButtonElement>('.nx-task-modal-sheet button')].find(button => button.textContent?.trim() === 'Speichern')!.click())
      await waitModalClosed()
      assert(useApp.getState().tasks[0].deadline === sample.expected, `Actual Task date edit preserves kind or removes deadline: ${sample.date || 'clear'}`)
    }
  }
  if (stage === 'after') {
    const plus = document.querySelector<HTMLButtonElement>('button[aria-label="Aufgabe hinzufügen · In Arbeit"]')!
    const count = useApp.getState().tasks.length
    flushSync(() => plus.click())
    const dialog = await waitFor('.nx-task-modal-sheet')
    const draft = dialog.querySelector<HTMLInputElement>('input[name="taskTitle"]')!
    assert(draft.labels?.[0]?.textContent === 'Aufgabentitel' && !draft.hasAttribute('aria-label'), 'German title label supplies the accessible name')
    assert(document.activeElement === draft && dialog.querySelector('select')?.value === 'doing', 'In Arbeit draft keeps its status and receives title focus')
    const cancel = [...dialog.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Abbrechen')!
    flushSync(() => cancel.click())
    await waitModalClosed()
    assert(document.activeElement === plus && useApp.getState().tasks.length === count, 'Cancellation restores the originating column plus without adding a task')
  }
  const previousFocus = tasksSearch()
  previousFocus.focus()
  flushSync(() => document.querySelector('.nx-task-card')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
  await waitFor('.nx-task-modal-sheet')
  const title = document.querySelector<HTMLInputElement>('.nx-task-modal-sheet input[name="taskTitle"]')!
  if (stage === 'after') assert(document.activeElement === title, 'Opening Task modal initially focuses its labelled title field')
  title.focus()
  const hasDialogSemantics = Boolean(document.querySelector('[role="dialog"][aria-modal="true"][aria-labelledby]'))
  if (stage === 'after') {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    const count = useApp.getState().tasks.length
    key(dialog, 't')
    assert(useApp.getState().tasks.length === count, 'Task modal surface never triggers the underlying quick-add shortcut')
    const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('button')].filter(visible)
    const first = buttons[0], last = buttons[buttons.length - 1]
    last.focus()
    assert(key(last, 'Tab') && document.activeElement === first, 'Task modal wraps Tab from its last control to first')
    assert(key(first, 'Tab', { shiftKey: true }) && document.activeElement === last, 'Task modal wraps Shift+Tab from first control to last')
    assert(key(last, 'Tab', { repeat: true }) && document.activeElement === first, 'Held Tab still wraps at the Task modal boundary')
    previousFocus.focus()
    evidence.documentHasFocus = document.hasFocus()
    await settle()
    evidence.dialogFocusActual = document.activeElement?.outerHTML.slice(0, 400)
    assert(dialog.contains(document.activeElement), 'Task modal retains focus when a background control tries to take it')
    assert(Boolean(dialog.querySelector('button[aria-label="Aufgabendialog schließen"]')), 'Task modal close control has an accessible name')
  }
  const escaped = key(title, 'Escape')
  await settle()
  const escapeClosed = !document.querySelector('.nx-task-modal-sheet') || !document.querySelector<HTMLInputElement>('.nx-task-modal-sheet input[name="taskTitle"]')
  evidence.dialog = { hasDialogSemantics, escaped, escapeClosed }
  if (stage === 'dialog-before') {
    document.querySelector<HTMLButtonElement>('.nx-task-modal-sheet button')?.click()
    await waitModalClosed()
  } else if (stage !== 'before') {
    await waitModalClosed()
    ;(evidence.dialog as Record<string, unknown>).escapeClosed = true
    assert(hasDialogSemantics && escaped, 'Actual Task modal exposes dialog semantics and handles Escape from its title')
    assert(document.activeElement === previousFocus, 'Closing Task modal returns focus to the prior control')
  }
  if (stage === 'after') {
    flushSync(() => useApp.setState({ tasks: [seedTask('Visual deadline check', '2026-11-05T16:22:33.123456+02:00')] }))
    await settle()
    flushSync(() => document.querySelector('.nx-task-card')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    await waitFor('.nx-task-modal-sheet')
    await settle()
  }
  editable.remove(); select.remove(); contenteditable.remove()
  const violations = (evidence.hidden as { taskMutation: boolean; editorSearchPrevented: boolean }[]).filter(row => row.taskMutation || row.editorSearchPrevented).length
  evidence.hiddenViolationCount = violations
  document.body.dataset.testComplete = 'true'
  return { ok: true, checks, evidence }
}
run().then(result => { (window as any).taskInteractionResult = result }).catch(error => { (window as any).taskInteractionResult = { ok: false, checks, evidence, error: String(error?.stack || error) } })
