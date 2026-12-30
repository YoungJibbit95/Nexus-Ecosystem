import type { AgentAction, agentBrief } from './agentActions'

export type EntryKind=AgentAction['kind']
export type Entry={kind:EntryKind,title:string,content:string,time:string,id:string}
export type Query={kind:'today'|'open'|'find'|'brief',term:string}

function atMinute(date:Date) {
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
export function entry(kind:EntryKind,value:string,id:string,now=new Date()):Entry {
  const [first,...rest]=value.trim().split('\n')
  let title=first.trim(), time=''
  if(kind==='reminder'){
    const match=/^(?:(heute|morgen)\s+)?(?:um\s+)?([01]?\d|2[0-3]):([0-5]\d)(?:\s+Uhr)?(?:\s+an)?\s+(.+)$/i.exec(title)
    if(match){
      const date=new Date(now)
      if(match[1]?.toLowerCase()==='morgen') date.setDate(date.getDate()+1)
      date.setHours(Number(match[2]),Number(match[3]),0,0)
      time=atMinute(date)
      title=match[4]
    }
  }
  return {kind,title,content:rest.join('\n').trim(),time,id}
}
export function parseOrder(value:string,id:string,now=new Date()):Entry|Query|undefined {
  const v=value.trim().replace(/^\//,'').replace(/^(?:bitte\s+)?(?:erstelle|erstell|lege|mach|schreib)\s+(?:mir\s+)?(?:eine?\s+)?/i,'')
  const match=/^(aufgabe|task|notiz|note|erinnerung|erinnere mich|erinner mich)(?:\s*:\s*|\s+|$)(.*)$/is.exec(v)
  if(match){
    const kind=/^(aufgabe|task)$/i.test(match[1])?'task':/^not/i.test(match[1])?'note':'reminder'
    return entry(kind,match[2],id,now)
  }
  if(/^(?:heute|was steht heute an\??)$/i.test(v)) return {kind:'today',term:''}
  if(/^(?:(?:zeige? (?:mir )?)?offen(?:e aufgaben)?|tasks)$/i.test(v)) return {kind:'open',term:''}
  if(/^(?:überblick|zusammenfassung|status)$/i.test(v)) return {kind:'brief',term:''}
  const search=/^(?:suche?|finde)\s+(.+)$/i.exec(v)
  if(search) return {kind:'find',term:search[1]}
}
export function answer(query:Query,brief:ReturnType<typeof agentBrief>,now=new Date()) {
  const day=atMinute(now).slice(0,10)
  const due=(v?:string)=>!v?'':/^\d{4}-\d\d-\d\d$/.test(v)?v:
    Number.isFinite(Date.parse(v))?atMinute(new Date(v)).slice(0,10):''
  const matches=(text:string)=>text.toLocaleLowerCase('de').includes(query.term.toLocaleLowerCase('de'))
  const tasks=brief.tasks.filter(t=>query.kind==='find'?matches(t.title):t.status!=='done' &&
    (query.kind!=='today'||due(t.due)===day))
  const notes=query.kind==='find'?brief.notes.filter(n=>matches(n.title)||matches(n.content)):[]
  const rows=[...tasks.map(t=>'• '+t.title+(due(t.due)?' · '+due(t.due):'')),...notes.map(n=>'• Notiz · '+n.title)]
  const head=query.kind==='find'?rows.length+' Treffer':query.kind==='today'?tasks.length+(tasks.length===1?' heute fällige offene Aufgabe':' heute fällige offene Aufgaben'):
    tasks.length+(tasks.length===1?' offene Aufgabe':' offene Aufgaben')+(query.kind==='brief'?' · '+brief.notes.length+(brief.notes.length===1?' Notiz':' Notizen'):'')
  return [head,...rows.slice(0,8),rows.length>8?'Weitere '+(rows.length-8)+' Einträge':'',
    brief.tasks.length===80 || brief.notes.length===80?'Auszug aus bis zu 80 Einträgen je Bereich.':''].filter(Boolean).join('\n')
}
