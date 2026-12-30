import { parseVisual, type VisualSpec } from './visualSpec.ts'

export type StudioArea = 'tasks' | 'reminders' | 'notes' | 'code'
export type StudioData = {
  tasks: { id: string; title: string; status: string; dependsOnTaskIds?: string[]; linkedNoteId?: string; deadline?: string }[]
  reminders: { id: string; title: string; datetime: string; snoozeUntil?: string; done: boolean; linkedTaskId?: string; linkedNoteId?: string }[]
  notes: { id: string; title: string }[]
  codes: { id: string; name: string; content: string; updated: string }[]
}
export type StudioStore = StudioData & {
  addCode(name: string, lang: string, file: { content: string; background: true }): { id: string }
}

function label(name: string) {
  const clean = Array.from(name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim() || 'Ohne Titel')
  return clean.length <= 48 ? clean.join('') : clean.slice(0,47).join('') + '…'
}
function displayDate(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(value + 'T00:00:00').toLocaleDateString('de-DE', {dateStyle:'short'})
  }
  return new Date(value).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'})
}
const suffix = '.nexus-visual.json'
export function visualFileName(spec: VisualSpec, id: string) {
  const name = label(spec.title).replace(/[^\p{L}\p{N} -]+/gu, '-').replace(/\s+/gu, ' ').trim()
  return 'Studio - ' + name + ' - ' + id.slice(0, 8) + suffix
}
export function parseStudioFile(content: string): VisualSpec | null {
  if (content.length > 64000) return null
  try { return parseVisual(JSON.parse(content)) } catch { return null }
}
export function readProject(state: StudioData, allowed: ReadonlySet<StudioArea>): StudioData {
  // Retain labels and planning metadata only. Never copy arbitrary file or note bodies.
  return {
    tasks: allowed.has('tasks') ? state.tasks.map(({id,title,status,dependsOnTaskIds,linkedNoteId,deadline}) =>
      ({id,title,status,dependsOnTaskIds,linkedNoteId,deadline})) : [],
    notes: allowed.has('notes') ? state.notes.map(({id,title}) => ({id,title})) : [],
    reminders: allowed.has('reminders') ? state.reminders.map(({id,title,datetime,snoozeUntil,done,linkedTaskId,linkedNoteId}) =>
      ({id,title,datetime,snoozeUntil,done,linkedTaskId,linkedNoteId})) : [],
    codes: allowed.has('code') ? state.codes.filter(f => f.name.endsWith(suffix)).map(({id,name,content,updated}) =>
      ({id,name,content,updated})).sort((a,b) => b.updated.localeCompare(a.updated)) : [],
  }
}

export function projectGraph(data: StudioData, model?: VisualSpec | null) {
  // A model label may influence ordering only. Node identity, status and every
  // edge come from authorized project records, never from matching names.
  const preferred = new Set(model?.kind === 'graph' ? model.nodes.map(n => n.label.trim()) : [])
  const labels = new Map<string,string>()
  const details = new Map<string,string>()
  const duplicates = new Set<string>()
  const relevant = new Set<string>()
  const register = (key: string, title: string, detail: string) => {
    if (labels.has(key)) duplicates.add(key)
    labels.set(key,title)
    details.set(key,detail)
    if (preferred.has(title.trim())) relevant.add(key)
  }
  for (const t of data.tasks) register('t:'+t.id,t.title,
    'Aufgabe · '+(t.status === 'done' ? 'Erledigt' : t.status === 'doing' ? 'In Arbeit' : 'Offen'))
  for (const r of data.reminders) register('r:'+r.id,r.title,'Erinnerung · '+(r.done ? 'Erledigt' : 'Offen'))
  for (const n of data.notes) register('n:'+n.id,n.title,'Notiz')
  for (const key of duplicates) { labels.delete(key); relevant.delete(key) }

  const keys = new Map<string,string>()
  const nodes: { id:string; label:string; detail:string }[] = []
  const edges: { from:string; to:string; label:string }[] = []
  const seen = new Set<string>()
  const insert = (key: string) => {
    if (!keys.has(key)) {
      const id = 'n' + keys.size
      nodes.push({id, label:label(labels.get(key)!), detail:details.get(key)!})
      keys.set(key,id)
    }
    return keys.get(key)!
  }
  const link = (a: string, b: string, relation: string) => {
    if (!labels.has(a) || !labels.has(b) || a === b || edges.length >= 24) return
    if (nodes.length + Number(!keys.has(a)) + Number(!keys.has(b)) > 12) return
    const from = insert(a), to = insert(b)
    if (seen.has(from + '/' + to)) return
    seen.add(from + '/' + to)
    edges.push({from,to,label:relation})
  }
  function connect(add: typeof link) {
    for (const t of data.tasks) {
      for (const id of t.dependsOnTaskIds ?? []) add('t:'+id,'t:'+t.id,'vor')
      if (t.linkedNoteId) add('t:'+t.id,'n:'+t.linkedNoteId,'verknüpft')
    }
    for (const r of data.reminders) {
      if (r.linkedTaskId) add('r:'+r.id,'t:'+r.linkedTaskId,'erinnert an')
      if (r.linkedNoteId) add('r:'+r.id,'n:'+r.linkedNoteId,'verknüpft')
    }
  }
  if (relevant.size) {
    connect((from,to,relation) => { if (relevant.has(from) && relevant.has(to)) link(from,to,relation) })
    connect((from,to,relation) => { if (relevant.has(from) || relevant.has(to)) link(from,to,relation) })
  }
  connect(link)
  if (!edges.length) {
    for (const entries of [relevant, labels.keys()]) {
      for (const id of entries) {
        if (nodes.length >= 12) break
        insert(id)
      }
    }
  }
  return !nodes.length ? null : parseVisual({
    kind:'graph', title:'Verknüpfungen im Projekt',
    subtitle:edges.length ? 'Auswahl aus dem Workspace · Bis zu 12 Einträge und 24 Verbindungen'
      : 'Keine Verknüpfungen gefunden · Bis zu 12 einzelne Einträge',
    nodes, edges,
  })
}

export function projectVisuals(data: StudioData, name: string, model?: VisualSpec | null) {
  const counts = ['todo','doing','done'].map(key => data.tasks.filter(t => t.status === key).length)
  const chart = data.tasks.length ? parseVisual({
    kind:'chart', title:'Aufgaben im Überblick', subtitle:counts[2] + ' von ' + data.tasks.length + ' erledigt',
    items:['Offen','In Arbeit','Erledigt'].map((label,i) => ({label,value:counts[i]}))
  }) : null
  const deadlines = [
    ...data.tasks.filter(t => !!t.deadline && t.status !== 'done').map(t => ({label:label(t.title),time:t.deadline!, detail:'Aufgabe'})),
    ...data.reminders.filter(r => !r.done).map(r => ({label:label(r.title),time:r.snoozeUntil || r.datetime,detail:'Erinnerung'})),
  ].filter(x => Number.isFinite(Date.parse(x.time))).sort((a,b) => Date.parse(a.time) - Date.parse(b.time))
  const timeline = !deadlines.length ? null : parseVisual({
    kind:'timeline', title:'Offene Fristen', subtitle:'Bis zu 20 Aufgaben und Erinnerungen',
    items:deadlines.slice(0,20).map(({label,time,detail}) => ({
      label, detail, date:displayDate(time), status:'planned'
    }))
  })
  const prototype = parseVisual({
    kind:'prototype', title:'Projekt-App', subtitle:'Interaktive Vorschau ohne Änderungen an deinen Daten',
    screens:[
      {id:'home',title:label(name), blocks:[
        {kind:'heading',label:'Meine Aufgaben'},
        {kind:'metric',label:'Offen',detail:String(counts[0]+counts[1]),counter:'remaining'},
        ...data.tasks.filter(t=>t.status!=='done').slice(0,3).map(t=>({kind:'toggle',label:label(t.title)})),
        {kind:'button',label:'Aufgabe entwerfen',target:'edit'},
      ]},
      {id:'edit',title:'Entwurf',blocks:[
        {kind:'input',label:'Aufgabe'},
        {kind:'toggle',label:'Hohe Priorität'},
        {kind:'button',label:'Zurück zur Übersicht',target:'home'},
      ]}
    ]
  })
  return { graph:projectGraph(data,model), chart, timeline, prototype }
}
