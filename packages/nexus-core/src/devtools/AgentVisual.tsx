import React, { useRef, useState } from 'react'
import { parseVisual, type ChartSpec, type GraphSpec, type PrototypeSpec, type TimelineSpec, type VisualSpec } from './visualSpec'
import './agentVisual.css'

const marks = {
  prototype:'M3 4h18v16H3z M3 9h18 M9 9v11',
  chart:'M4 20h17 M6 16v-5 M12 16V4 M18 16V8',
  graph:'M9 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M2 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M16 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M10 8l-4 7 M14 8l4 7 M8 18h8',
  timeline:'M4 5h10 M10 12h10 M4 19h8 M17 19h3',
  copy:'M9 9h12v12H9z M5 15H3V3h12v2',
  check:'m4 12 5 5L20 6',
  arrow:'M4 12h16 M13 5l7 7-7 7',
  back:'M20 12H4 M11 5l-7 7 7 7',
  reset:'M4 10a8 8 0 1 1 1 6 M4 4v6h6',
  sort:'M4 6h9 M4 11h6 M4 16h3 M17 5v14 M13 15l4 4 4-4',
}
const kinds = { graph:'Zusammenhänge', chart:'Vergleich', timeline:'Zeitplan', prototype:'Prototyp' }

function Mark({name}:{name:keyof typeof marks}) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={marks[name]}/></svg>
}

function Graph({nodes, edges, local}: GraphSpec & { local?: boolean }) {
  const links = nodes.map(n => edges.filter(e => e.from === n.id || e.to === n.id))
  const [active, select] = useState(() => links.reduce((best,l,i) => l.length > links[best].length ? i : best, 0))
  const node = nodes[active]
  const index = (id: string) => nodes.findIndex(n => n.id === id)
  const rows = Math.ceil(nodes.length / 2)
  // Endpoints align with the inward edge of each button, irrespective of the container width.
  const path = (from: string, to: string) => {
    const a = index(from), b = index(to)
    const x = a%2 ? 64 : 36, y = 34 + Math.floor(a/2)*68
    const u = b%2 ? 64 : 36, v = 34 + Math.floor(b/2)*68
    const bend = x === u ? x + (x === 36 ? 1 : -1)*(8 + Math.min(20,Math.abs(y-v)/12)) : 50
    return 'M'+x+' '+y+' C'+bend+' '+y+' '+bend+' '+v+' '+u+' '+v
  }
  const incoming = new Set(links[active].map(e=>e.to))
  return <div className="nv-graph">
    <div className="nv-circuit" role="group" aria-label="Knoten wählen">
      <svg viewBox={'0 0 100 '+(rows*68)} preserveAspectRatio="none" aria-hidden="true">
        {[false,true].map(on => <g key={String(on)} className={on?'nv-lit':''}>
          {edges.map((e,i) => links[active].includes(e) === on &&
            <path key={i} d={path(e.from,e.to)} vectorEffect="non-scaling-stroke"/>)}
        </g>)}
        {nodes.map(({id},i)=>incoming.has(id) && (
          <path key={id} className="nv-tip" transform={'translate('+(i%2?63.5:36.5)+' '+(34+Math.floor(i/2)*68)+')'}
            d={i%2?'M0 0 L-2.4 -5 L-2.4 5 Z':'M0 0 L2.4 -5 L2.4 5 Z'}/>
        ))}
      </svg>
      {nodes.map((n,i) => <button key={n.id} type="button" className="nv-node" title={n.label}
        aria-pressed={i === active} onClick={() => select(i)}>
        <span>{n.label}</span>
        {local && n.detail && <small className="nv-state">{n.detail.split(' · ').pop()}</small>}
      </button>)}
    </div>
    <div className="nv-focus" aria-live="polite">
      <strong>{node.label}</strong>
      {node.detail && <p>{node.detail}</p>}
      <small>{links[active].length === 1 ? '1 Verbindung' : links[active].length+' Verbindungen'}</small>
      {links[active].map((e,i) => {
        const out = e.from === node.id
        const destination = index(out ? e.to : e.from)
        return <button key={i} type="button" className="nv-link" onClick={()=>select(destination)}>
          <Mark name={out?'arrow':'back'}/>
          <span><small>{out?'Zu':'Von'}{e.label && ' · '+e.label}</small>{nodes[destination].label}</span>
        </button>
      })}
    </div>
  </div>
}

const fmt = new Intl.NumberFormat('de-DE',{maximumSignificantDigits:15})
function Chart({items, unit}: ChartSpec) {
  const [sorted, sort] = useState(false)
  const data = sorted ? [...items].sort((a,b) => b.value-a.value) : items
  const values = items.map(i => i.value)
  const max = Math.max(...values,0)
  const min = Math.min(...values,0)
  const range = max - min || 1
  const zero = -min / range * 100
  return <>
    <div className="nv-barhead">
      <small>{items.length === 1?'1 Wert':items.length+' Werte'}</small>
      {items.length > 1 && <button className="nv-ctrl" type="button" aria-pressed={sorted} onClick={()=>sort(!sorted)}>
        <Mark name="sort"/>Absteigend
      </button>}
    </div>
    <ol className="nv-bars">
      {data.map(({label,value},i) => <li key={i}>
        <div><span>{label}</span><strong>{fmt.format(value)}{unit && ' '+unit}</strong></div>
        <div className="nv-track" aria-hidden="true">
          <div className={value<0?'nv-loss':'nv-gain'} style={{left:(value<0?(value-min)/range*100:zero)+'%',width:Math.abs(value)/range*100+'%'}}/>
          <i style={{left:zero+'%'}}/>
        </div>
      </li>)}
    </ol>
  </>
}

const stages = {done:'Fertig',active:'Aktuell',planned:'Geplant'}
function Timeline({items}: TimelineSpec) {
  return <ol className="nv-timeline">
    {items.map((item,i) => {
      const row = <div className="nv-event">
        <small>{item.date}</small>
        <strong>{item.label}</strong>
        {item.status && <span>{stages[item.status]}</span>}
        {item.detail && <Mark name="arrow"/>}
      </div>
      return <li key={i} data-stage={item.status}>
        <div className="nv-dot" aria-hidden="true">{item.status==='done' && <Mark name="check"/>}</div>
        {item.detail ? <details open={item.status==='active'}>
          <summary>{row}</summary><p>{item.detail}</p>
        </details> : row}
      </li>
    })}
  </ol>
}

function Prototype({screens}: PrototypeSpec) {
  const [selected, select] = useState(0)
  const [flags, setFlags] = useState<Record<string,boolean>>({})
  const [fields, setFields] = useState<Record<string,string>>({})
  const ref = useRef<HTMLSelectElement>(null)
  const screen = screens[selected]
  const checked = screen.blocks.reduce((n, b, i) =>
    n + Number(b.kind === 'toggle' && flags[selected + '-' + i] === true), 0)
  const show = (target: string) => {
    select(screens.findIndex(s=>s.id===target))
    ref.current?.focus({preventScroll:true})
  }
  return <div className="nv-prototype">
    <div className="nv-controls">
      {screens.length>1 ? <div className="nv-select"><select ref={ref} aria-label="Ansicht im Prototyp" value={selected} onChange={e=>select(Number(e.target.value))}>
        {screens.map((s,i)=><option value={i} key={s.id}>{i+1} / {screens.length} · {s.title}</option>)}
      </select><Mark name="arrow"/></div> : <strong>{screen.title}</strong>}
      <button type="button" className="nv-ctrl" title="Prototyp zurücksetzen" aria-label="Prototyp zurücksetzen"
        onClick={()=>{ select(0); setFlags({}); setFields({}) }}>
        <Mark name="reset"/>
      </button>
    </div>
    <small>Lokale Vorschau · Nur Testdaten eingeben</small>
    <div key={screen.id} className="nv-sheet">
      {screen.blocks.map(({kind,label,detail,target,counter},i)=>{
        const id = selected+'-'+i
        const toggle = ()=>setFlags(prev=>({...prev,[id]:!prev[id]}))
        const body = <span>{label}{detail && <small>{detail}</small>}</span>
        switch (kind) {
          case 'heading': return <div className="nv-heading" key={i}>{body}</div>
          case 'text': return <p key={i}>{body}</p>
          case 'metric': return <div key={i} className="nv-metric">
            <small>{label}</small>{detail && <strong aria-live={counter ? 'polite' : undefined}>
              {counter === 'remaining' ? Math.max(0,Number(detail)-checked) : detail}
            </strong>}
          </div>
          case 'input': return <label key={i}>{label}
            <input autoComplete="off" spellCheck={false} type="text" placeholder={detail} maxLength={240}
              value={fields[id]??''} onKeyDown={e=>{ e.stopPropagation(); if(e.key==='Enter') e.preventDefault() }}
              onChange={e=>setFields({...fields,[id]:e.target.value})}/>
          </label>
          case 'toggle': return <button role="switch" type="button" key={i} className="nv-toggle"
            aria-checked={!!flags[id]} onClick={toggle}>{body}<i/></button>
          case 'card':
          case 'button': {
            if (kind==='card' && !target) return <div key={i} className="nv-card">{body}</div>
            return <button key={i} type="button" className={kind==='button'?'nv-primary':'nv-card'}
              aria-pressed={target?undefined:!!flags[id]} onClick={target?()=>show(target):toggle}>
              {body}{target ? <Mark name="arrow"/> : flags[id] && <Mark name="check"/>}
            </button>
          }
        }
      })}
    </div>
  </div>
}

function Preview({spec,json,local}:{spec:VisualSpec,json:string,local?:boolean}) {
  const [copy,setCopy] = useState<'ready'|'copied'|'manual'>('ready')
  const exportJSON = async () => {
    try {
      await navigator.clipboard.writeText(json)
      setCopy('copied')
    } catch { setCopy('manual') }
  }
  return <section className="nx-agent-visual" aria-label={kinds[spec.kind]+' · '+spec.title}>
    <div className="nv-head">
      <small><Mark name={spec.kind}/>{kinds[spec.kind]}</small>
      <button type="button" className="nv-ctrl" onClick={exportJSON} aria-live="polite">
        <Mark name={copy==='copied'?'check':'copy'}/>{copy==='copied'?'Kopiert':'JSON kopieren'}
      </button>
    </div>
    {copy==='manual' && <label>JSON zum Kopieren auswählen
      <textarea readOnly value={json} rows={3} onFocus={e=>e.target.select()}/>
    </label>}
    <div className="nv-title">{spec.title}</div>
    {spec.subtitle && <p>{spec.subtitle}</p>}
    {spec.kind==='graph' && <Graph {...spec} local={local}/>}
    {spec.kind==='prototype' && <Prototype {...spec}/>}
    {spec.kind==='chart' && <Chart {...spec}/>}
    {spec.kind==='timeline' && <Timeline {...spec}/>}
  </section>
}

export function AgentVisual({spec,local}:{spec:VisualSpec,local?:boolean}) {
  const safe = parseVisual(spec)
  if (!safe) return <p role="alert">Diese Vorschau lässt sich nicht darstellen. Prüfe den Aufbau des Entwurfs.</p>
  const json = JSON.stringify(safe)
  return <React.Fragment key={json}><Preview json={json} spec={safe} local={local}/></React.Fragment>
}
