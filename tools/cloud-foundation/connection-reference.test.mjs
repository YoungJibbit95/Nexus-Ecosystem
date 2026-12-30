import test from 'node:test'
import assert from 'node:assert/strict'
import { connectionReference } from '../../packages/nexus-core/src/cloud/connectionReference.ts'

test('the MCP and native labels agree without exposing the connection ID',async()=>{
  const id='11111111-2222-4333-8444-5555abcdefff'
  assert.equal(await connectionReference(id),'NX-AD84AD46F6')
  assert.equal(await connectionReference(id.toUpperCase()),await connectionReference(id))
  assert.notEqual(await connectionReference(id.replace('11111111','22222222')),await connectionReference(id))
  assert.equal(await connectionReference('invalid'),undefined)
  assert.equal(await connectionReference(''),undefined)
})
