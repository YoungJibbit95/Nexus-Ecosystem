import type { ManagerItem, ManagerKind } from './managerStore'

export const areas: Record<ManagerKind,string>={
  note:'Notizen', task:'Aufgaben', reminder:'Erinnerungen', event:'Termine', block:'Zeitblöcke',
  canvas:'Canvas', code:'Code', folder:'Ordner', collection:'Sammlungen',
}
export const names: Record<ManagerKind,string>={
  note:'Notiz', task:'Aufgabe', reminder:'Erinnerung', event:'Termin', block:'Zeitblock',
  canvas:'Canvas', code:'Code', folder:'Ordner', collection:'Sammlung',
}

export type Coverage = 'details'|'index'|'none'
export type ContextFilter={coverage:Coverage,kind:ManagerKind|'all',query:string,offset?:number}
export type Reference={original:ManagerItem,complete:boolean}
export type Context={json:string, refs:Map<string,Reference>, total:number, matched:number, shortened:number}
const size=60000
// Send local aliases and mask common credential patterns in text fields.
// These heuristics are a safeguard, not a substitute for the visible preview.
function mask(s:string){
  return s.replace(/-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\n]*PRIVATE KEY-----|$)/gi,'[privat]')
    .replace(/\b(?:sk-[a-zA-Z0-9_-]{16,}|gh[pousr]_[a-zA-Z0-9]{20,}|github_pat_\w{16,}|nxt_[a-zA-Z0-9_-]{12,}|Bearer\s+[\w.+\/-]{8,}=?=?)/gi,'[privat]')
    .replace(/\b(password|passwort|api[_-]?key|secret|access[_-]?token|refresh[_-]?token)["']?\s*[:=]\s*[^\r\n]+/gi,'$1=[privat]')
    .replace(/(?:[a-z]:\\|\/(?:Users|home)\/)[^\r\n<>"]+/gi,'[Pfad]')
}
function prefix(value:string,n:number){return value.slice(0,n).replace(/[\uD800-\uDBFF]$/,'')}
export function contextFor(items:ManagerItem[],filter:ContextFilter):Context{
  const refs=new Map<string,Reference>()
  const total=items.length
  if(filter.coverage==='none') return {json:'[]',total,refs,matched:0,shortened:0}
  const query=filter.query.toLocaleLowerCase().trim()
  const details=filter.coverage==='details'
  const matches=items.filter(i=>(filter.kind==='all'||i.kind===filter.kind) && (!query||
    [i.title,...(i.tags??[]),...(details?[i.content]:[])].some(s=>s?.toLocaleLowerCase().includes(query))))
  // For large projects preserve breadth first, then share remaining space
  // between the excerpts. Only represented rows can be named as edit targets.
  let room=size-2,shortened=0
  const start=filter.offset??0
  const pool=matches.slice(start,start+250)
  const rows:string[]=[]
  const ids=new Map(pool.map((it,n)=>[it.kind+':'+it.id,'r'+(n+1)]))
  const first: {ref:string,item:ManagerItem,row:Record<string,unknown>,snippet:string}[]=[]
  for(const item of pool) {
    const ref=ids.get(item.kind+':'+item.id)!
    const {kind,title,priority,status,start,end,minutes,lang,repeat}=item
    const row:Record<string,unknown>={ref,kind,title:prefix(mask(title),512),priority,status,start,end,minutes,lang:lang&&prefix(mask(lang),40),repeat}
    if(item.tags?.length) row.tags=item.tags.slice(0,18).map(t=>prefix(mask(t),60))
    if(details&&item.subtasks?.length) row.subtasks=item.subtasks.slice(0,16).map(s=>mask(prefix(s,160)))
    const width=JSON.stringify(row).length+36
    if(width>room) break
    room-=width
    first.push({ref,item,row,snippet:details?mask(item.content??''):''})
  }
  const visible=new Set(first.map(r=>r.ref))
  room=size-2-first.reduce((acc,r)=>acc+JSON.stringify(r.row).length+27,0)
  for(const [index,{ref,item,row,snippet}] of first.entries()){
    const links=(item.links??[]).map(k=>ids.get(k)).filter(id=>id&&visible.has(id)).slice(0,16)
    if(links.length&&room>JSON.stringify(links).length+12) {
      room-=JSON.stringify(links).length+12
      row.links=links
    }
    const budget=Math.floor(room/(first.length-index))
    let body=prefix(snippet,Math.max(0,Math.min(16000,budget-16)))
    while(body&&JSON.stringify(body).length+12>budget) body=prefix(body,Math.floor(body.length*0.8))
    if(body) {
      room-=JSON.stringify(body).length+12
      row.content=body
    }
    const complete=details&&!item.truncated&&body===(item.content??'')
    if((!complete&&(item.content||item.truncated))||item.title.length>512) {row.excerpt=true;shortened++}
    refs.set(ref,{original:item,complete})
    rows.push(JSON.stringify(row))
  }
  return {json:'['+rows.join(',')+']',refs,total,matched:matches.length,shortened}
}
