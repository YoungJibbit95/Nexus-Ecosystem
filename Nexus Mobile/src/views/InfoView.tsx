import React, { useRef, useState, useEffect } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Compass, Keyboard, Layers, Search, Sparkles, Terminal, X } from 'lucide-react'
import { destinations, isAvailable } from '../components/mobile/destinations'
import { MobileSheet, MobileViewHeader } from '../components/mobile/MobileViewContract'
import type { View } from '../components/Sidebar'
import { useTerminal } from '../store/terminalStore'
import { Examples, examples } from './info/InfoPrimitives'
import { matchesHelp, topics, type Topic } from './info/topics'
import './info/help.css'

const icons = { start: Search, workspaces: Layers, terminal: Terminal, keyboard: Keyboard, examples: Sparkles, apple: destinations.calendar.icon }
const tourIds = ['start', 'dashboard', 'notes', 'tasks', 'calendar', 'files']

type Props = { setView?: (view: View) => void; available?: View[]; startTour?: boolean; onTourOpened?: (value: false) => void }

export function InfoView({ setView, available, startTour, onTourOpened }: Props = {}) {
  const [query, setQuery] = useState('')
  const [topic, open] = useState<Topic>()
  const [tour, setTour] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const page = useRef<HTMLElement>(null)
  const visible = topics.filter(item => {
    if (item.id === 'diagnostics' || item.id === 'devtools') return !!available && isAvailable(item.id, available)
    return true
  })
  const tourSteps = visible.filter(item => tourIds.includes(item.id) && (!item.view || isAvailable(item.view, available)))
    .sort((a, b) => tourIds.indexOf(a.id) - tourIds.indexOf(b.id))
  const firstStep = tourSteps[0]
  useEffect(() => {
    if (!startTour || !firstStep) return
    setTour(true)
    open(firstStep)
    onTourOpened?.(false)
  }, [startTour, firstStep, onTourOpened])
  const step = topic ? tourSteps.indexOf(topic) : -1
  const matchingExamples = examples.filter(item => matchesHelp(query, [item.group, item.title, item.body]))
  const matches = visible.filter(item => matchesHelp(query, [item.title, item.hint, item.terms || '', ...item.steps])
    || (item.id === 'examples' && matchingExamples.length))
  const close = () => { open(undefined); setTour(false) }
  const go = (target: View) => { close(); setView?.(target) }
  const changeQuery = (text: string) => {
    setQuery(text)
    if (page.current) page.current.scrollTop = 0
  }

  return <section className="nm-help" aria-label="Hilfe für Nexus Mobile" ref={page}>
    <MobileViewHeader title="Hilfe" right={<button className="nm-action" onClick={() => { setTour(true); open(tourSteps[0]) }}>
      <Compass size={18} />Kurztour
    </button>} />
    <div className="nm-manual">
      <div className="nm-find">
        <Search size={19} aria-hidden="true"/>
        <input ref={search} type="search" placeholder="Thema, Funktion oder Beispiel" aria-label="Hilfe durchsuchen"
          value={query} onChange={event => changeQuery(event.target.value)} />
        {!!query && <button aria-label="Suche löschen" onClick={() => { changeQuery(''); search.current?.focus() }}><X size={18}/></button>}
      </div>
      {query.trim() && <p role="status">{matches.length ? matches.length + (matches.length === 1 ? ' Thema' : ' Themen') : 'Kein Treffer. Probiere einen kürzeren Suchbegriff.'}</p>}
      <nav aria-label="Hilfethemen">
        {matches.map(item => {
          const Icon = item.id in icons ? icons[item.id as keyof typeof icons] : destinations[item.id as View].icon
          return <button key={item.id} aria-haspopup="dialog" className="nm-topic" onClick={() => open(item)}>
            <Icon size={21}/><span><strong>{item.title}</strong><small>{item.hint}</small></span><ChevronRight size={18}/>
          </button>
        })}
      </nav>
    </div>
    <MobileSheet key={topic?.id} title={tour ? 'Kurztour' : 'Hilfe'} open={!!topic} onClose={close}
      footer={tour && step >= 0 ? <div className="nm-progress">
        <button aria-label="Zurück" disabled={!step} onClick={() => open(tourSteps[step - 1])}><ChevronLeft size={20}/></button>
        <span>{step + 1} von {tourSteps.length}</span>
        {step < tourSteps.length - 1 ? <button className="nm-action" onClick={() => open(tourSteps[step + 1])}>Weiter<ChevronRight size={18}/></button>
          : <button className="nm-action" onClick={close}>Fertig</button>}
      </div> : undefined}>
      {topic && <article className="nm-article">
        <h2>{topic.title}</h2>
        {topic.steps.map(text => <p key={text}>{text}</p>)}
        {topic.id === 'examples' && <Examples items={matchingExamples.length ? matchingExamples : examples}/>}
        {topic.id === 'terminal' && <button className="nm-action" onClick={() => { close(); useTerminal.getState().setOpen(true) }}>Terminal öffnen<ArrowUpRight size={18}/></button>}
        {topic.view && setView && (isAvailable(topic.view, available)
          ? <button className="nm-action" onClick={() => go(topic.view!)}>{destinations[topic.view].label} öffnen<ArrowUpRight size={18}/></button>
          : <small>Dieser Bereich ist in deiner Sitzung nicht verfügbar.</small>)}
      </article>}
    </MobileSheet>
  </section>
}
