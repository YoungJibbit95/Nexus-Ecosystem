import assert from 'node:assert/strict'
import test from 'node:test'
import { calendarOccurrences } from '../../Nexus Main/src/views/calendarOccurrences.ts'
import { rankNotesForQuery } from '../../packages/nexus-core/src/notes/knowledge.ts'

const days = (year, monthIndex, first, n) => Array.from({length:n}, (_, i) => new Date(year, monthIndex, first + i))
const fixed = { id: 'one', title: 'Termin', start: new Date(2027,0,4,10).toISOString(), end: new Date(2027,0,4,10,30).toISOString() }
test('day, week and month agree on the local time of a fixed appointment', () => {
  for (const range of [days(2027,0,4,1), days(2027,0,4,7), days(2026,11,28,42)]) {
    const [item, extra] = calendarOccurrences([Object.freeze(fixed)], range)
    assert.equal(extra, undefined)
    assert.equal(item.event, fixed)
    assert.equal(item.date.toISOString(), fixed.start)
  }
})
test('clip at viewport and exclude the midnight after the last day', () => {
  const span = { ...fixed, start: new Date(2026,1,1).toISOString(), end: new Date(2027,0,5).toISOString() }
  assert.deepEqual(calendarOccurrences([span], days(2027,0,3,7)).map(i=>i.date.getDate()), [3,4])
  assert.equal(calendarOccurrences([span],days(2027,0,5,7)).length, 0)
  assert.equal(calendarOccurrences([{...fixed, end:fixed.start},{...fixed, start:'invalid'}],days(2027,0,4,1)).length,0)
})
test('all-day dates stay at midnight across local daylight-saving transitions', () => {
  for (const month of [2,9]) {
    const range = days(2027,month,25,9)
    const span = {...fixed, allDay:true, start:range[0].toISOString(), end:range[8].toISOString()}
    assert.deepEqual(calendarOccurrences([span],range).map(i=>i.date),range.slice(0,8))
  }
})
const note = {id:'recent', title:'Aktuell', content:'nichts', pinned:true, updated:new Date().toISOString()}
test('fresh or pinned non-matches stay out of search, empty search keeps recents', () => {
  assert.deepEqual(rankNotesForQuery([note],'Kranich'), [])
  assert.equal(rankNotesForQuery([note],' ')[0].note, note)
})
test('title, tags, links and contents still match with malformed or future timestamps', () => {
  const hits = rankNotesForQuery([note, ...[
    { title:'Kranich', updated:'invalid' }, {tags:['Kranich']},
    {content:'[[Kranich]]'}, {content:'ein Kranich',updated:'2300-01-01'},
  ].map((data, i)=>({...note, id:String(i),...data}))], 'kRaNiCh')
  assert.deepEqual(hits.map(item=>item.reason), ['exact-title','tag','wikilink','content'])
  assert.ok(hits.every(hit=>Number.isFinite(hit.score)))
})
