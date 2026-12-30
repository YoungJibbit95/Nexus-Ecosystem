import test from 'node:test'
import assert from 'node:assert/strict'
import { parseOrder, answer } from '../../packages/nexus-core/src/cloud/agentIntent.ts'

test('Nexus orders: create editable drafts without executing ambiguous input',()=>{
  const t=new Date(2026,11,31,9)
  assert.deepEqual(parseOrder('Erinnere mich morgen um 09:00 an das Meeting','id',t),
    {kind:'reminder',time:'2027-01-01T09:00',title:'das Meeting',content:'',id:'id'})
  assert.equal(parseOrder('/notiz Reise\nPackliste','id').content,'Packliste')
  assert.equal(parseOrder('Bitte erstelle eine Aufgabe: Test','id').title,'Test')
  assert.equal(parseOrder('Lösche alle Notizen','id'),undefined)
})
test('Nexus orders: scoped local summary and search omit note bodies and completed tasks from today',()=>{
  const brief={tasks:[{title:'Done',due:'2026-03-04',status:'done'},{title:'Abgabe',due:'2026-03-04',status:'todo'}],
    notes:[{title:'Entwurf',content:'Interne Präsentation'}]}
  const out=answer(parseOrder('Heute','id'),brief,new Date(2026,2,4,12))
  assert.match(out,/Abgabe/)
  assert.doesNotMatch(out,/Done/)
  const search=answer(parseOrder('suche Präsentation','id'),brief)
  assert.match(search,/Entwurf/)
  assert.doesNotMatch(search,/Interne/)
})
