import React, { useState } from 'react'
import { names } from './managerContext'
import { sections, type Section, type Step } from './managerProtocol'
import type { Receipt } from './managerBatch'
import { Glyph } from './CloudGuide'
import type { ManagerKind, ManagerItem } from './managerStore'

const routes:Record<ManagerKind,Section>={
  task:'tasks',note:'notes',code:'code',collection:'files',folder:'files',
  block:'calendar',event:'calendar',reminder:'reminders',canvas:'canvas',
}
const labels:Record<string,string>={title:'Titel',content:'Inhalt',status:'Status',minutes:'Dauer',
  start:'Beginn',end:'Ende',priority:'Priorität',tags:'Tags',lang:'Sprache',subtasks:'Teilaufgaben',target:'Verknüpfung',repeat:'Wiederholung'}
const values:Record<string,string>={todo:'Offen',doing:'In Arbeit',done:'Erledigt',low:'Niedrig',
  mid:'Mittel',high:'Hoch',none:'Einmalig',daily:'Täglich',weekly:'Wöchentlich',monthly:'Monatlich'}
const time=new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short'})
function format(key:string,value:unknown) {
  if(Array.isArray(value))return value.join(' · ')||'Keine'
  if(key==='minutes')return value+' Min.'
  const t=String(value??'')
  if(['start','end'].includes(key)&&Number.isFinite(Date.parse(t)))return time.format(new Date(t))+' (Ortszeit)'
  return ['priority','status','repeat'].includes(key)&&Object.prototype.hasOwnProperty.call(values,t)?values[t]:t
}

export type Jump=(view:Section,ref?:Pick<ManagerItem,'kind'|'id'>)=>void
export type RunSelection=(chosen:boolean[],unknown:boolean[])=>void
export function ManagerReview({steps,receipts,save,busy,jump,clear,finished}:{
  steps:Step[],receipts:(Receipt|undefined)[],save:RunSelection,busy:boolean,jump:Jump,clear:()=>void,finished:boolean
}){
  const [picked,pick]=useState(steps.map(()=>true))
  const [unknown,allow]=useState(steps.map(()=>false))
  const [review,ask]=useState(false)
  const count=picked.filter(Boolean).length
  const saved=receipts.filter(r=>r?.state==='saved').length
  return <section className="nm-review" aria-label="Änderungen prüfen">
    <div className="nm-row"><strong>{finished?saved+' von '+count+' gespeichert':'Änderungen prüfen'}</strong>
      {!finished&&steps.length>1&&<button disabled={busy||review} onClick={()=>pick(steps.map(()=>count!==steps.length))}>
        {count===steps.length?'Keine auswählen':'Alle auswählen'}</button>}</div>
    {steps.map(({change,before,target,dependsOn},i)=>{
      const result=receipts[i]
      const locked=dependsOn!==undefined&&!picked[dependsOn]
      const link=dependsOn!==undefined?steps[dependsOn].change:target
      const title=change.title||before?.title||link?.title||names[change.kind]
      const action=before?'Bearbeiten':'Neu'
      return <div key={i} className="nm-change" data-selected={picked[i]}>
        <label className="nm-choice">
          <input type="checkbox" checked={picked[i]} disabled={busy||review||finished||locked} onChange={()=>{
            const next=picked.slice()
            next[i]=!picked[i]
            steps.forEach((s,j)=>{if(s.dependsOn!==undefined&&!next[s.dependsOn])next[j]=false})
            pick(next)
          }}/>
          <span><small>{i+1} · {names[change.kind]} · {action}{before?' · '+before.title+' (…'+before.id.slice(-6)+')':''}</small>
            <strong>{title}</strong></span>
        </label>
        {locked&&<small>Benötigt Eintrag {dependsOn!+1}.</small>}
        {picked[i]&&<dl>
          {Object.entries(change).filter(([k])=>!['target','id','kind'].includes(k)).map(([k,v])=>{
            const append=k==='subtasks'||(k==='content'&&change.kind==='canvas')
            const was=before?.[k as keyof ManagerItem]
            const heading=k==='start'&&change.kind==='task'?'Frist':labels[k]
            return <React.Fragment key={k}><dt>{heading}{append?' ergänzen':''}</dt><dd>
              {!append&&was!==undefined&&<del>{format(k,was)}</del>}<ins>{format(k,v)}</ins>
            </dd></React.Fragment>
          })}
          {link&&<><dt>{change.kind==='task'&&link.kind==='task'?'Voraussetzung':'Verknüpfung'}</dt>
            <dd>{names[link.kind]} · {link.title}{dependsOn!==undefined?' (neu, '+(dependsOn+1)+')':' (…'+link.id?.slice(-6)+')'}</dd></>}
        </dl>}
        {change.kind==='block'&&picked[i]&&!finished&&<label className="nm-choice"><input type="checkbox" disabled={busy||review} checked={unknown[i]}
          onChange={()=>allow(unknown.map((v,j)=>j===i?!v:v))}/>Auch bei unvollständiger Kalenderabdeckung planen</label>}
        {result?.state==='saved'&&<div className="nm-row nm-success"><span><Glyph name="check"/> Gespeichert</span>
          <button type="button" disabled={busy} onClick={()=>jump(routes[change.kind],{kind:change.kind,id:result.id})}>{sections[routes[change.kind]]} öffnen ↗</button></div>}
        {result?.state==='error'&&<p role="alert" className="na-alert">{result.message}</p>}
        {finished&&!result&&<small>{picked[i]?'Nicht ausgeführt':'Ausgelassen'}</small>}
      </div>
    })}
    {finished?<div className="nm-row"><small>{saved?'Im Workspace gespeichert. Abgleich im Cloud-Status prüfen.':'Keine Speicherung bestätigt.'}</small><button onClick={clear}>Fertig</button></div>:
      review?<div className="nm-confirm">
        <p>Nexus speichert die Auswahl einzeln im Workspace. Bei aktivem Abgleich gehen Änderungen auch in die Cloud. Bei einem Fehler stoppt Nexus. Bereits gespeicherte Änderungen bleiben erhalten.</p>
        <div className="nm-row"><button disabled={busy} onClick={()=>ask(false)}>Zurück</button>
          <button disabled={busy||!count} className="na-primary" onClick={()=>save(picked,unknown)}>{busy?'Speichern …':count+' speichern'}</button></div>
      </div>:<div className="nm-row"><button disabled={busy} onClick={clear}>Verwerfen</button>
        <button className="na-primary" disabled={busy||!count} onClick={()=>ask(true)}>Auswahl übernehmen ({count})</button></div>}
  </section>
}
