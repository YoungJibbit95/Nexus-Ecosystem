import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Compass, RotateCcw, Search, Sparkles } from 'lucide-react'
import { safeStorageGet, safeStorageSet } from '@nexus/core/settings'
import { MobileSheet } from './mobile/MobileViewContract'
import { destinations, isAvailable } from './mobile/destinations'
import type { View } from './Sidebar'
import { chapters, initialProgress, readProgress, toggleExercise, visit, type Chapter } from '../views/info/guide'
import '../views/info/walkthrough.css'

const key = 'nx-mobile-guided-tour-v1'
type Controls = { available?: View[]; setView?: (view: View) => void }
type State = 'first' | 'open' | 'resume' | 'hidden'
let status: State = safeStorageGet(key) ? 'hidden' : 'first'
const listeners = new Set<() => void>()
function setStatus(next: State) {
  status = next
  listeners.forEach(listener => listener())
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function useTourStatus() {
  return useSyncExternalStore(subscribe, () => status)
}

export function WalkthroughInvite() {
  const state = useTourStatus()
  if (state !== 'first' && state !== 'resume') return null
  return <button type="button" className="nt-invite" aria-haspopup="dialog"
    aria-label={state === 'resume' ? 'Kurztour fortsetzen' : 'Kurztour starten'} onClick={() => setStatus('open')}>
    <Compass size={17}/><span>{state === 'resume' ? 'Weiter' : 'Tour'}</span>
  </button>
}

export function MobileWalkthrough({ view, ...props }: Controls & { view: View }) {
  const state = useTourStatus()
  useEffect(() => {
    if (state !== 'first' || view !== 'dashboard') return
    // The suggestion sits beside Heute, never in front of the user's work.
    safeStorageSet(key, JSON.stringify(initialProgress()))
  }, [state, view])
  return state === 'open' ? <WalkthroughSheet {...props} onClose={() => setStatus('hidden')}/> : null
}

function Exercise({ step, checked, onCheck }: { step: Chapter; checked: boolean; onCheck: () => void }) {
  const [changed, toggle] = useState(false)
  if (!step.sample) return null
  const [a, b, action] = step.sample
  return <div className="nt-sample">
    <small>Beispiel</small>
    <div role="status" className="nt-example" data-light={step.id === 'settings' && changed}>{changed ? b : a}</div>
    <div className="nt-try">
      <button type="button" onClick={() => toggle(!changed)}>{changed ? 'Zurücksetzen' : action}</button>
      <label><input type="checkbox" checked={checked} onChange={onCheck}/>Ausprobiert</label>
    </div>
  </div>
}

export function WalkthroughSheet({ available, setView, onClose }: Controls & { onClose: () => void }) {
  const [progress, update] = useState(() => {
    const saved = readProgress(safeStorageGet(key))
    return saved.finished ? { ...saved, current: 'welcome', finished: false } : saved
  })
  const title = useRef<HTMLHeadingElement>(null)
  const steps = chapters.filter(item => !item.view || isAvailable(item.view, available))
  const index = Math.max(0, steps.findIndex(item => item.id === progress.current))
  const step = steps[index]
  const last = index === steps.length - 1
  const [resetting, askReset] = useState(false)
  const [direction, directionTo] = useState(1)
  const choices = [
    ['notes', 'Ideen festhalten'], ['tasks', 'Aufgaben ordnen'], ['calendar', 'Zeit einteilen'], ['canvas', 'Ideen verbinden'],
  ].filter(([id]) => steps.some(item => item.id === id))

  function persist(next: typeof progress) {
    update(next)
    safeStorageSet(key, JSON.stringify(next))
  }
  useLayoutEffect(() => {
    const body = title.current?.closest('.nx-mobile-sheet-content')
    if (body) body.scrollTop = 0
    title.current?.focus({ preventScroll: true })
  }, [step])
  function choose(id: string) {
    directionTo(steps.findIndex(item => item.id === id) < index ? -1 : 1)
    askReset(false)
    persist(visit(progress, id))
  }
  function close(resume = false, finish = false) {
    persist(finish ? { ...visit(progress, step.id), finished: true } : progress)
    onClose()
    setStatus(resume ? 'resume' : 'hidden')
  }
  function explore() {
    close(true)
    if (step.action === 'search') window.dispatchEvent(new CustomEvent('nx-open-spotlight'))
    else if (step.action === 'dots') window.dispatchEvent(new CustomEvent('nx-open-dots'))
    else if (step.view) setView?.(step.view)
  }
  return <MobileSheet open onClose={() => close()} title="Kurztour" maxHeight="94dvh"
    footer={<div className="nt-controls nt-buttons">
      <button type="button" aria-label="Zurück" disabled={!index} onClick={() => choose(steps[index - 1].id)}><ChevronLeft size={20}/></button>
      <button type="button" onClick={() => close(index > 0)}>{index ? 'Pausieren' : 'Überspringen'}</button>
      <button type="button" className="nt-next" onClick={() => last ? close(false, true) : choose(steps[index + 1].id)}>
        {last ? <>Fertig<Check size={18}/></> : <>Weiter<ChevronRight size={18}/></>}
      </button>
    </div>}>
    <div className="nt-body nt-buttons">
      <div className="nt-top">
        <select aria-label="Kapitel auswählen" value={step.id} onChange={event => choose(event.target.value)}>
          {steps.map((item, i) => <option key={item.id} value={item.id}>
            {i + 1} · {item.label}{progress.seen.includes(item.id) ? ' ✓' : ''}
          </option>)}
        </select>
        <span>{index + 1} von {steps.length}</span>
        <button type="button" aria-label="Kurztour zurücksetzen" aria-expanded={resetting}
          onClick={() => askReset(!resetting)}><RotateCcw size={17}/></button>
      </div>
      {resetting && <div className="nt-reset">
        <p>Gelesene Kapitel und Übungen zurücksetzen?</p>
        <button type="button" onClick={() => { persist(initialProgress()); askReset(false) }}>Zurücksetzen</button>
        <button type="button" onClick={() => askReset(false)}>Abbrechen</button>
      </div>}
      <article key={step.id} className="nt-chapter" data-direction={direction}>
        <h3 ref={title} tabIndex={-1}>{step.title}</h3>
        <p>{step.body}</p>
        {!index ? <>
          <div className="nt-choices">
            {choices.map(([id, label]) => {
              const Icon = destinations[id as View].icon
              return <button type="button" key={id} onClick={() => choose(id)}><Icon size={20}/>{label}</button>
            })}
          </div>
          <small>Du kannst die Tour jederzeit über „Hilfe“ fortsetzen.</small>
        </> : <>
          <Exercise step={step} checked={progress.tried.includes(step.id)} onCheck={() => persist(toggleExercise(progress, step.id))}/>
          {step.id === 'account' && <a className="nt-go" href="https://nexusproject.dev/?page=account" target="_blank" rel="noreferrer">Konto aufrufen <ArrowUpRight size={17}/></a>}
          {(step.view && setView || step.action) && <>
            <button type="button" className="nt-go" onClick={explore}>
              {step.action === 'search' ? <><Search size={18}/>Spotlight öffnen</> :
                step.action === 'dots' ? <><Sparkles size={18}/>ChatGPT Dots öffnen</> :
                destinations[step.view!].label + ' öffnen'}<ArrowUpRight size={17}/>
            </button>
            <small>Unter „Heute“ kannst du hier weitermachen.</small>
          </>}
        </>}
      </article>
    </div>
  </MobileSheet>
}
