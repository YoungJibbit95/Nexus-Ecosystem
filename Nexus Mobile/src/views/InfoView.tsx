import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronRight, Compass, Keyboard, Layers, Plus, Search, ShieldCheck, Sparkles, Terminal, X, GalleryVerticalEnd, WandSparkles, TextQuote } from 'lucide-react'
import { openApplicationCapture } from '@nexus/core/application/captureNavigation'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { useActiveViewCommandScope } from '../app/ViewCommandScope'
import { destinations, isAvailable } from '../components/mobile/destinations'
import { MobileSheet, MobileViewHeader } from '../components/mobile/MobileViewContract'
import { WalkthroughSheet } from '../components/MobileWalkthrough'
import type { View } from '../components/Sidebar'
import { useTerminal } from '../store/terminalStore'
import { openTaskEditor } from './tasks/taskNavigation'
import { Examples, examples } from './info/InfoPrimitives'
import { matchesHelp, topics, type Topic } from './info/topics'
import './info/help.css'

const icons = {
  start: Search, workspaces: Layers, terminal: Terminal, keyboard: Keyboard, examples: Sparkles,
  apple: destinations.calendar.icon, dots: Sparkles, storage: ShieldCheck,
}
const sections = [
  { title: 'Einstieg', ids: ['start', 'dashboard', 'workspaces', 'dots'] },
  { title: 'Bereiche', ids: ['notes', 'tasks', 'calendar', 'reminders', 'canvas', 'flux', 'files', 'code'] },
  { title: 'System', ids: ['apple', 'settings', 'storage', 'keyboard', 'terminal', 'devtools', 'diagnostics'] },
]
const exampleGroups = [
  { group: 'Markdown', Icon: TextQuote, tone: 'sky' },
  { group: 'Magic', Icon: WandSparkles, tone: 'iris' },
  { group: 'Vorlagen', Icon: GalleryVerticalEnd, tone: 'apricot' },
]
const exampleTopic = topics.find(item => item.id === 'examples')!
const exampleCount = (group: string) => examples.filter(item => item.group === group).length
const capture = {
  notes: ['note', 'Neue Notiz'], tasks: ['task', 'Neue Aufgabe'],
  reminders: ['reminder', 'Neue Erinnerung'], calendar: ['event', 'Neuer Termin'],
} as const

type Props = { setView?: (view: View) => void; available?: View[]; startTour?: boolean; onTourOpened?: (value: false) => void }

export function InfoView({ setView, available, startTour, onTourOpened }: Props = {}) {
  const [query, setQuery] = useState('')
  const [topic, open] = useState<Topic>()
  const [category, select] = useState('')
  const [section, setSection] = useState(sections[0])
  const [example, chooseExample] = useState(0)
  const [tour, setTour] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const page = useRef<HTMLElement>(null)
  const active = useActiveViewCommandScope()
  const visible = topics.filter(item => {
    if (item.id === 'diagnostics' || item.id === 'devtools') return !!available && isAvailable(item.id, available)
    return true
  })
  useEffect(() => {
    if (!active) { open(undefined); select(''); chooseExample(0); setTour(false); return }
    if (!startTour) return
    open(undefined)
    setTour(true)
    onTourOpened?.(false)
  }, [startTour, active, onTourOpened])
  useEffect(() => {
    if (!active || topic || tour) return
    function focus(event: KeyboardEvent) {
      if (event.key !== '/' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey
        || document.querySelector('dialog[open]') || (event.target as Element)?.closest?.('input, textarea, select, [contenteditable]')) return
      event.preventDefault()
      search.current?.focus()
    }
    window.addEventListener('keydown', focus)
    return () => window.removeEventListener('keydown', focus)
  }, [active, topic, tour])

  const searching = Boolean(query.trim())
  const matchingExamples = searching
    ? examples.filter(item => matchesHelp(query, [item.group, item.title, item.detail, item.body, item.terms || '']))
    : examples
  const matches = searching ? visible.filter(item =>
    (item.id !== 'examples' || !matchingExamples.length) &&
    matchesHelp(query, [item.title, item.hint, item.terms || '', ...item.steps])) : []
  const close = () => { open(undefined); select(''); chooseExample(0) }
  function launch(action: () => void) {
    if (workspaceOperation.isActive()) return
    close()
    action()
  }
  const changeQuery = (text: string) => {
    setQuery(text)
    if (page.current) page.current.scrollTop = 0
  }

  function topicButton(item: Topic) {
    const Icon = item.id in icons ? icons[item.id as keyof typeof icons] : destinations[item.id as View].icon
    return <button key={item.id} aria-haspopup="dialog" className="nm-topic" data-topic={item.id} onClick={() => open(item)}>
      <i className="nm-symbol"><Icon size={19}/></i><span><strong>{item.title}</strong><small>{item.hint}</small></span><ChevronRight size={17}/>
    </button>
  }
  const entries = section.ids.map(id => visible.find(item => item.id === id)).filter((item): item is Topic => !!item)
  const destination = topic?.view
  const canOpen = destination && setView && isAvailable(destination, available)
  const create = capture[topic?.id as keyof typeof capture]
  const showExamples = category ? examples.filter(item => item.group === category) : matchingExamples.length ? matchingExamples : examples

  return <section className="nm-help" aria-label="Hilfe für Nexus Mobile" ref={page}>
    <MobileViewHeader title="Hilfe" right={<button className="nm-action" aria-haspopup="dialog" onClick={() => setTour(true)}>
      <Compass size={18} />Kurztour
    </button>} />
    <div className="nm-manual">
      <div className="nm-find">
        <Search size={19} aria-hidden="true"/>
        <input ref={search} type="search" enterKeyHint="search" placeholder="Thema, Funktion oder Beispiel" aria-label="Hilfe durchsuchen"
          value={query} onChange={event => changeQuery(event.target.value)} />
        {!!query && <button aria-label="Suche löschen" onClick={() => { changeQuery(''); search.current?.focus() }}><X size={18}/></button>}
      </div>
      {searching ? <>
        <p role="status">{matches.length + matchingExamples.length
          ? [matches.length + (matches.length === 1 ? ' Thema' : ' Themen'),
            matchingExamples.length + (matchingExamples.length === 1 ? ' Beispiel' : ' Beispiele')].join(' · ')
          : 'Kein Treffer. Probiere einen kürzeren Suchbegriff.'}</p>
        {!!matches.length && <nav aria-label="Suchergebnisse">{matches.map(topicButton)}</nav>}
        {!!matchingExamples.length && <>
          <h2>Passende Beispiele</h2>
          <nav aria-label="Passende Beispiele">
            {matchingExamples.map((item, index) => <button key={item.group + item.title} className="nm-topic" aria-haspopup="dialog"
              onClick={() => { chooseExample(index); open(exampleTopic) }}>
              <i className="nm-symbol"><Sparkles size={18}/></i>
              <span><strong>{item.title}</strong><small>{item.group}</small></span><ChevronRight size={17}/>
            </button>)}
          </nav>
        </>}
      </> : <>
        <h2>Ausprobieren</h2>
        <div className="nm-catalog">
          {exampleGroups.map(({group, Icon, tone}) => <button key={group} data-tone={tone} aria-label={group + ' · ' + exampleCount(group) + ' Beispiele'} aria-haspopup="dialog"
            onClick={() => { select(group); open(exampleTopic) }}>
            <i aria-hidden><Icon size={24} strokeWidth={1.8}/></i>
            <span>{group}</span>
          </button>)}
        </div>
        <h2>Anleitungen</h2>
        <div className="nm-sections" role="group" aria-label="Themenbereich">
          {sections.map(item => <button type="button" key={item.title}
            aria-pressed={section === item} onClick={() => setSection(item)}>{item.title}</button>)}
        </div>
        <nav aria-label={section.title}>{entries.map(topicButton)}</nav>
      </>}
    </div>
    {tour && <WalkthroughSheet setView={setView} available={available} onClose={() => setTour(false)} />}
    <MobileSheet title={category || topic?.title} open={!!topic} onClose={close} maxHeight="94dvh">
      {topic && <article className="nm-article">
        {topic.id === 'examples' ? <>
          <Examples items={showExamples} initialIndex={example}
            prepare={canOpen ? item => launch(() => openApplicationCapture('mobile','note',setView,item.title,item.body)) : undefined}/>
          {topic.steps.map(text => <p key={text}>{text}</p>)}
        </> : <>
          <p className="nm-intro">{topic.hint}</p>
          <ol>{topic.steps.map((text, i) => <li key={text}><span aria-hidden>{i + 1}</span><p>{text}</p></li>)}</ol>
        </>}
        <div className="nm-actions">
          {topic.id === 'start' && <>
            <button onClick={() => launch(() => window.dispatchEvent(new CustomEvent('nx-open-spotlight')))}><Search size={18}/>Spotlight öffnen</button>
            {isAvailable('tasks', available) && <button onClick={() => launch(() => window.dispatchEvent(
              new CustomEvent('nx-open-spotlight', { detail: 'task: Unterkunft suchen' })))}>
              Aufgabenbefehl ausprobieren
            </button>}
            <button onClick={() => launch(() => window.dispatchEvent(new CustomEvent('nx-open-mobile-pins')))}>Leiste anpassen</button>
          </>}
          {topic.id === 'dots' && <button onClick={() => launch(() => window.dispatchEvent(new CustomEvent('nx-open-dots')))}>
            <Sparkles size={18}/>ChatGPT Dots öffnen</button>}
          {topic.id === 'workspaces' && <button onClick={() => launch(() => window.dispatchEvent(new CustomEvent('nx-open-workspace')))}>
            <Layers size={18}/>Workspace wechseln</button>}
          {topic.id === 'storage' && <a href="https://nexusproject.dev/?page=account" target="_blank" rel="noreferrer">Konto aufrufen<ArrowUpRight size={18}/></a>}
          {topic.id === 'terminal' && <button onClick={() => launch(() => useTerminal.getState().setOpen(true))}>Terminal öffnen<ArrowUpRight size={18}/></button>}
          {canOpen && create && <button onClick={() => launch(() => {
            if (create[0] === 'task') openTaskEditor(setView)
            else openApplicationCapture('mobile', create[0], setView)
          })}><Plus size={18}/>{create[1]}</button>}
          {canOpen && <button onClick={() => launch(() => setView(destination))}>{destinations[destination].label} öffnen<ArrowUpRight size={18}/></button>}
          {destination && !canOpen && <small>Dieser Bereich ist in deiner Sitzung nicht verfügbar.</small>}
        </div>
      </article>}
    </MobileSheet>
  </section>
}
