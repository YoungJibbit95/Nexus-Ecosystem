import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownLeft, ArrowUp, ArrowUpRight, ChevronRight, ChevronsDown, CircleStop, Command, Copy, History, List, MessageCircle, Play, Terminal, Trash2, X } from 'lucide-react'
import { hasPlanChat } from '@nexus/core/cloud/personalBridge'
import { TerminalAgentPanel, useTerminalAgent } from '@nexus/core/cloud/TerminalAgentPanel'
import { writeClipboardTextSafely } from '@nexus/core/canvas/markdownSafety'
import { requestEntityNavigation } from '@nexus/core/planning/entityNavigation'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { openProductTarget } from '../app/useProductNavigation'
import { useApp } from '../store/appStore'
import { useTheme, PRESETS } from '../store/themeStore'
import { useTerminal, terminalViews, type TerminalContext, type TerminalHit } from '../store/terminalStore'
import { destinations } from './mobile/destinations'
import { entries, normalize, type Entry } from './terminal/commands'
import './terminal/terminal.css'

type Props = Pick<TerminalContext, 'available' | 'openPalette' | 'setView' | 'authorize'>
type Panel = 'commands' | 'recent' | 'macros'
const panels = { commands: 'Befehle', recent: 'Verlauf', macros: 'Makros' }
const quick = ['today','search ','calc ','stats','views','spotlight ']

function backToPrompt() {
  useTerminal.setState({ agentOpen: false })
}

function dismissAgent(text: string) {
  if (!useTerminal.getState().agentOpen) return
  backToPrompt()
  useTerminal.getState().addHistory({ type: 'warn', text })
}

export function NexusTerminal({ setView, openPalette, available, authorize }: Props) {
  const { isOpen, agentOpen, minimized, history, macros, recording, setOpen, clearHistory, executeCommand, busy } = useTerminal()
  const [panel, show] = useState<Panel | null>(null)
  const [input, setInput] = useState('')
  const [index, setIndex] = useState(-1)
  const [filter, setFilter] = useState('')
  const [feedback, report] = useState('')
  const savedInput = useRef('')
  const prompt = useRef<HTMLInputElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const active = isOpen && !minimized
  const views = useMemo(() => terminalViews(available), [available])
  const mode = useTheme(t => t.mode)
  const { available: agentAvailable, showChat } = useTerminalAgent(
    isOpen && agentOpen, views.includes('settings'), hasPlanChat(), dismissAgent,
  )
  const recent = useMemo(() => history.filter(line => line.type === 'input').map(line => line.text).reverse(), [history])
  const catalogue = useMemo<Entry[]>(() => [
    ...(agentAvailable ? [{ label: 'Agentenchat', command: 'agent' }] : []),
    ...entries.filter(entry => !entry.view || views.includes(entry.view)),
    ...views.map(view => ({ label: destinations[view].label, command: 'goto ' + view })),
    ...['focus','cinematic','compact','default'].map(mode => ({ label: 'Profil', command: 'profile ' + mode })),
    ...(views.includes('canvas') ? [
      ...['mindmap','timeline','board'].map(mode => ({ label: 'Anordnen', command: 'canvas layout ' + mode })),
      ...['mindmap','roadmap','sprint','risk','decision','brief','meeting','delivery'].map(type => ({ label: 'Vorlage', command: 'canvas template ' + type + ' ' })),
    ] : []),
    ...PRESETS.map(name => ({ label: 'Farbdesign', command: 'theme ' + name })),
    ...Object.keys(macros).flatMap(name => ['run','show','delete'].map(action => ({ label: 'Makro', command: 'macro ' + action + ' ' + name }))),
  ], [views, macros, agentAvailable])

  const prefix = normalize(input).toLocaleLowerCase()
  const suggestions = prefix ? catalogue.filter(item => {
    const value = item.command.toLocaleLowerCase()
    return value !== prefix && value.startsWith(prefix)
  }).slice(0, 10) : []
  const query = filter.toLocaleLowerCase().trim()
  const filtered = catalogue.filter(item => (item.command + ' ' + item.label).toLocaleLowerCase().includes(query))
  const visibleRecent = [...new Set(recent)]
  const searching = panel === 'commands'

  useEffect(() => {
    if (!active || !showChat) return
    const toHub = () => setOpen(false)
    window.addEventListener('nexus-cloud-hub', toHub)
    return () => window.removeEventListener('nexus-cloud-hub', toHub)
  }, [active, showChat, setOpen])

  function close() { setOpen(false) }
  function change(text: string) { savedInput.current = ''; setInput(text); setIndex(-1); report('') }
  function insert(text: string) {
    show(null)
    change(text)
    prompt.current?.focus({ preventScroll: true })
  }
  function run(command: string) {
    if (!command.trim() || busy) return
    show(null)
    change('')
    void executeCommand(command, { setView, openPalette, available, authorize, agentAvailable, app: useApp.getState(), t: useTheme.getState() })
  }

  useEffect(() => {
    const prefill = (event: Event) => {
      const value = (event as CustomEvent<unknown>).detail
      if (typeof value !== 'string' || value.length > 512 || /[\r\n\0]/.test(value)) return
      show(null)
      change(value)
      setOpen(true)
    }
    window.addEventListener('nx-terminal-prefill', prefill)
    return () => window.removeEventListener('nx-terminal-prefill', prefill)
  }, [setOpen])

  useLayoutEffect(() => {
    if (!active || !dialog.current) return
    const sheet = dialog.current
    const previous = document.activeElement
    sheet.showModal()
    return () => {
      sheet.close()
      if (previous instanceof HTMLElement && previous.isConnected && previous.getClientRects().length) previous.focus({ preventScroll: true })
    }
  }, [active])
  useLayoutEffect(() => {
    if (!active || showChat) return
    if (!window.matchMedia('(pointer: coarse)').matches) prompt.current?.focus({ preventScroll: true })
    else dialog.current?.focus({ preventScroll: true })
  }, [showChat, active])
  useLayoutEffect(() => {
    const area = log.current
    if (!area || panel || !active || !history.length) return
    const bottom = () => {
      if (history[history.length - 1].type === 'warn') { area.scrollTop = area.scrollHeight; return }
      const inputs = area.querySelectorAll<HTMLElement>('.nt-line[data-kind=input]')
      const last = inputs[inputs.length - 1]
      if (!last) return
      // Start long answers at their heading instead of jumping to the last result.
      area.scrollTop += last.getBoundingClientRect().top - area.getBoundingClientRect().top - 4
    }
    bottom()
    let anchoredAt = area.scrollTop
    // Follow viewport changes only until the reader moves away from this answer.
    const observer = new ResizeObserver(() => {
      if (Math.abs(area.scrollTop - anchoredAt) > 1) return
      bottom()
      anchoredAt = area.scrollTop
    })
    observer.observe(area)
    return () => observer.disconnect()
  }, [active, panel, history, showChat])
  useEffect(() => { if (!active) show(null) }, [active])
  useEffect(() => { setFilter('') }, [panel])

  function navigate(hit: TerminalHit) {
    if (!views.includes(hit.view) || workspaceOperation.isActive()) return
    if (hit.view === 'tasks' && hit.id) openProductTarget({ kind: 'task', id: hit.id }, setView)
    else if (hit.view === 'reminders' && hit.id) openProductTarget({ kind: 'reminder', id: hit.id }, setView)
    else if (hit.view === 'calendar' && hit.day) openProductTarget({ kind: 'agenda', day: hit.day }, setView)
    else {
      if (hit.id) {
        if (hit.view === 'code') {
          if (!useApp.getState().codes.some(file => file.id === hit.id)) return report('Datei nicht mehr vorhanden.')
          useApp.getState().openCode(hit.id)
        }
        if (hit.view === 'notes') requestEntityNavigation('mobile', { kind: 'note', id: hit.id })
        if (hit.view === 'canvas') requestEntityNavigation('mobile', hit.canvasId
          ? { kind: 'canvas-node', canvasId: hit.canvasId, id: hit.id }
          : { kind: 'canvas', id: hit.id })
      }
      setView(hit.view)
    }
    close()
  }

  function keyboard(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || searching) return
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      if (event.altKey || event.shiftKey || !recent.length) return
      event.preventDefault()
      if (index === -1) savedInput.current = input
      const next = Math.min(recent.length - 1, Math.max(-1, index + (event.key === 'ArrowUp' ? 1 : -1)))
      setInput(next < 0 ? savedInput.current : recent[next])
      setIndex(next)
    } else if (event.key === 'Tab' && !event.shiftKey && suggestions[0]) {
      event.preventDefault()
      insert(suggestions[0].command)
    } else if ((event.ctrlKey || event.metaKey) && ['l','k'].includes(event.key.toLowerCase())) {
      event.preventDefault()
      clearHistory()
      change('')
    }
  }

  if (!isOpen) return null
  if (minimized) return <button className="nt-resume" aria-label="Terminal öffnen" onClick={() => setOpen(true)}>
    <Terminal size={20}/>{recording && <span>REC</span>}
  </button>

  return <dialog ref={dialog} className={showChat ? 'nt-chat-sheet nx-sheet' : 'nx-terminal nx-sheet'}
    aria-labelledby={showChat ? undefined : 'nt-title'} aria-label={showChat ? 'Agentenchat' : undefined}
    aria-modal="true" data-picker={!!panel} data-history={!!history.length}
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); showChat ? backToPrompt() : panel ? show(null) : close() }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientY < rect.top || event.clientX < rect.left || event.clientX > rect.right) close()
    }}>
    {showChat ? <TerminalAgentPanel mode={mode} onBack={backToPrompt}
      onMinimize={() => useTerminal.setState({ minimized: true })} onClose={close}/> : <>
    <header>
      <h2 id="nt-title">Terminal</h2>
      {recording && <button className="nt-recording" aria-label={'Aufnahme stoppen · ' + recording} onClick={() => run('macro stop')}>
        <CircleStop size={18}/><span>{recording}</span>
      </button>}
      {!!history.length && !panel && !recording && <button aria-label="Verlauf" onClick={() => show('recent')}><History size={18}/></button>}
      <button aria-label="Minimieren" onClick={() => useTerminal.setState({ minimized: true })}><ChevronsDown size={20}/></button>
      <button aria-label="Schließen" onClick={close}><X size={21}/></button>
    </header>

    {!panel && !history.length && <section className="nt-welcome" aria-label="Schnellzugriff">
      <div className="nt-shortcuts">
        <h3>Schnellzugriff</h3>
        {agentAvailable && <button className="nt-agent" onClick={() => run('agent')} aria-label="Agentenchat öffnen">
          <MessageCircle size={16}/>Agent
        </button>}
        <button aria-label="Verlauf" onClick={() => show('recent')}><History size={17}/><span>Verlauf</span></button>
      </div>
      <div className="nt-tiles">{entries.filter(item => quick.includes(item.command)).map(item => <button key={item.command}
        onClick={() => item.command.endsWith(' ') ? insert(item.command) : run(item.command)}>
        <span>{item.label}</span><code>{item.command}</code>
      </button>)}</div>
    </section>}
    {panel ? <section className="nt-picker">
      <nav aria-label="Terminalauswahl">{(Object.keys(panels) as Panel[]).map(id => <button key={id} aria-pressed={id === panel} onClick={() => show(id)}>{panels[id]}</button>)}</nav>
      <div className="nt-list" key={panel}>
        {panel === 'commands' && (!filtered.length ? <p>Kein Treffer.</p> : filtered.map(item => <button key={item.command} onClick={() => item.command === 'agent' ? run('agent') : insert(item.command)}>
          <code>{item.command}</code><span>{item.label}</span><ArrowDownLeft size={16}/>
        </button>))}
        {panel === 'recent' && <>
          {!recent.length ? <p>Noch keine Befehle.</p> : <>
            <button onClick={() => { clearHistory(); change(''); show(null) }}><Trash2 size={17}/>Verlauf löschen</button>
            {visibleRecent.map(text => <button key={text} onClick={() => insert(text)}><code>{text}</code><ArrowDownLeft size={17}/></button>)}
          </>}
        </>}
        {panel === 'macros' && <>
          {recording ? <button onClick={() => run('macro stop')}><CircleStop size={18}/>Aufnahme stoppen</button>
            : <button onClick={() => insert('macro start ')}><Command size={18}/>Makro aufnehmen</button>}
          {!Object.keys(macros).length && <p>Gib dem Makro einen Namen und starte die Aufnahme. Über das Stoppsymbol speicherst du deine Befehle.</p>}
          {Object.entries(macros).map(([name, steps]) => <details key={name}>
            <summary>{name} · {steps.length}</summary>
            {steps.map((step, i) => <code key={i}>{step}</code>)}
            <div>
              <button disabled={!!recording || !steps.length} onClick={() => insert('macro run ' + name)}><Play size={16}/>Start</button>
              <button onClick={() => insert('macro delete ' + name)}><Trash2 size={17}/>Löschen</button>
            </div>
          </details>)}
        </>}
      </div>
    </section> : <div className="nt-log" ref={log} role="log" aria-label="Terminalausgabe" aria-live="polite">
      {!history.length && <p className="nt-hint">Wähle einen Kurzbefehl oder gib <code>help</code> ein. Hier siehst du die Ausgabe.</p>}
      {history.map((line, i) => <div key={line.timestamp + i} className="nt-line" data-kind={line.type}>
        {line.type === 'input' ? <button className="nt-reuse" onClick={() => insert(line.text)} aria-label={'Wiederverwenden · ' + line.text}>
          <ChevronRight size={17}/><code>{line.text}</code><ArrowDownLeft size={16}/>
        </button> : <>
          <div className="nt-output">
            <pre>{line.text}</pre>
            <button aria-label="Ausgabe kopieren" onClick={async () => {
              const content = [line.text, ...line.hits?.map(hit => hit.title) || []].join('\n')
              report(await writeClipboardTextSafely(content) ? 'Kopiert' : 'Bitte markiere den Text manuell.')
            }}><Copy size={16}/></button>
          </div>
          {line.hits?.filter(hit => views.includes(hit.view)).map((hit, n) => {
            const Icon = destinations[hit.view].icon
            return <button className="nt-hit" key={n} onClick={() => navigate(hit)}>
              <Icon size={17}/><span>{hit.title || destinations[hit.view].label}</span><ArrowUpRight size={16}/>
            </button>
          })}
        </>}
      </div>)}
    </div>}

    {(busy || feedback) && <span className="nt-status" role="status">{busy ? 'Zugriff wird geprüft …' : feedback}</span>}
    {!panel && (!prefix || !!suggestions.length) && <div key={prefix.split(' ')[0]} className="nt-complete" data-suggest={!!prefix} role="group" aria-label="Vorschläge">
      {(prefix ? suggestions : catalogue.filter(item => item.command === 'agent' || quick.includes(item.command))).map(item => <button key={item.command}
        onMouseDown={event => event.preventDefault()}
        onClick={() => item.command === 'agent' || (!prefix && !!history.length && !item.command.endsWith(' ')) ? run(item.command) : insert(item.command)}>{prefix ? item.command : item.label}</button>)}
    </div>}
    <form className="nt-form" onSubmit={event => {
      event.preventDefault()
      if (!searching) run(input)
      else if (filtered[0]) insert(filtered[0].command)
    }}>
      <button type="button" aria-label={panel ? 'Zur Ausgabe' : 'Befehle'} aria-expanded={!!panel} onClick={() => show(panel ? null : 'commands')}>
        {panel ? <ChevronsDown size={20}/> : <List size={21}/>}
      </button>
      <div className="nt-entry">
        <ChevronRight size={17}/>
        <input ref={prompt} value={searching ? filter : input} onChange={event => {
        if (searching) setFilter(event.target.value)
        else { show(null); change(event.target.value) }
      }} onKeyDown={keyboard}
        autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send"
        placeholder={searching ? 'Befehl suchen' : 'Befehl eingeben'} aria-label={searching ? 'Befehl suchen' : 'Befehl'} maxLength={512} />
      </div>
      <button type="submit" className="nt-run" aria-label={searching ? 'Ersten Treffer einsetzen' : 'Befehl ausführen'}
        disabled={busy || (searching ? !filtered.length : !input.trim())} onMouseDown={event => event.preventDefault()}>
        {searching ? <ArrowDownLeft size={20}/> : <ArrowUp size={21}/>}
      </button>
    </form>
    </>}
  </dialog>
}
