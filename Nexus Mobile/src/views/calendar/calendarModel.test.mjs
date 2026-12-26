import test from 'node:test'
import assert from 'node:assert/strict'
import { shift, visibleDates, collectDates, defaultFilter, onDay, layoutDay, weekRange, hourPixels } from './calendarModel.ts'

test('civil weeks start on Monday and month navigation clamps to the last day', () => {
  assert.equal(shift('2028-01-31', 1, 'month'), '2028-02-29')
  assert.equal(shift('2026-03-31', -1, 'month'), '2026-02-28')
  assert.equal(shift('2026-12-31', 1), '2027-01-01')
  assert.equal(visibleDates('2026-03-29','week')[0], '2026-03-23')
  assert.equal(visibleDates('2026-03-29','month').length, 42)
  assert.equal(visibleDates('2026-03-29','month')[41], '2026-04-05')
})

test('calendar respects snooze, date-only deadlines, exclusive event ends and hidden history', () => {
  const planning = {
    events: [{ title: 'Release', start: '2026-03-28T21:00:00Z', end: '2026-03-29T22:00:00Z' }],
    blocks: [{ taskId: 't', state: 'inactive', start: '2026-03-29T11:00:00Z', end: '2026-03-29T12:00:00Z' }]
  }
  const tasks = [{ id: 't', title: 'Ticket', deadline: '2026-03-29', priority: 'high' }]
  const reminders = [{ title: 'Check', datetime: '2026-03-28T12:00:00Z', snoozeUntil: '2026-03-28T23:15:00Z' }]
  const load = filter => collectDates(tasks, reminders, planning, 'Europe/Berlin', { ...defaultFilter, ...filter })
  assert.deepEqual(onDay(load(), '2026-03-29').map(x => x.kind), ['task','event','reminder'])
  assert.deepEqual(onDay(load(), '2026-03-30'), [])
  assert.deepEqual(load({ done: true, priority: 'high' }).map(x => x.kind), ['task','block'])
  assert.deepEqual(load({ query: 'CHECK' }).map(x => x.kind), ['reminder'])
})

test('spring and autumn timelines follow elapsed minutes, keeping both occurrences distinct', () => {
  const fall = {start:'2026-10-24T22:00:00Z', end:'2026-10-25T23:00:00Z'}
  const spring = {start:'2026-03-28T23:00:00Z', end:'2026-03-29T22:00:00Z'}
  const first = {id:'a', start:'2026-10-25T00:15:00Z'}
  const second = {id:'b', start:'2026-10-25T01:15:00Z'}
  const day = layoutDay([second,first], fall)
  assert.equal(day.minutes, 25 * 60)
  assert.deepEqual(day.groups.map(group => group.start), [135,195])
  assert.equal(layoutDay([],spring).minutes, 23 * 60)
})

test('overlapping cards reserve tap room, reuse lanes and keep point deadlines unchanged', () => {
  const horizon = {start:'2026-08-03T00:00Z', end:'2026-08-04T00:00Z'}
  const point = {id:'p', start:'2026-08-03T09:10Z'}
  const items = [
    {start:horizon.start, allDay:true},
    {start:'2026-08-03T09:00Z', end:'2026-08-03T11:00Z'},
    point, {start:'2026-08-03T09:20Z'}, {start:'2026-08-03T10:00Z'}, {start:'2026-08-03T11:00Z'},
  ]
  const {groups} = layoutDay(items, horizon)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].columns, 3)
  assert.deepEqual(groups[0].slots.map(slot => slot.lane), [0,1,2,1])
  assert.equal(groups[0].slots[0].height, 2 * hourPixels)
  assert.ok(groups[0].slots[1].height >= 44)
  assert.equal(point.end, undefined)
})

test('weekly tracks and the daily timeline clip overnight and midnight boundaries', () => {
  const events = [
    {id:'a', title:'Night', start:'2026-08-02T22:00:00Z', end:'2026-08-03T02:00:00Z'},
    {id:'b', title:'Late', start:'2026-08-03T22:00:00Z', end:'2026-08-04T00:00:00Z'},
    {id:'c', title:'Short', start:'2026-08-03T00:00:00Z', end:'2026-08-03T00:00:40Z'},
  ]
  const entries = collectDates([],[],{events,blocks:[]},'UTC',defaultFilter)
  const onMonday = onDay(entries,'2026-08-03')
  assert.deepEqual(onMonday.map(e => weekRange(e,'2026-08-03',v => v.slice(11,16))), [
    {start:0,end:120}, {start:0,end:0}, {start:1320,end:1440},
  ])
  const {groups} = layoutDay(onMonday,{start:'2026-08-03T00:00Z',end:'2026-08-04T00:00Z'})
  assert.equal(groups[0].start, 0)
  assert.equal(groups[0].slots[0].height, 2 * hourPixels)
  assert.equal(groups[1].end, 1440)
  assert.deepEqual(onDay(entries,'2026-08-04'),[])
})
