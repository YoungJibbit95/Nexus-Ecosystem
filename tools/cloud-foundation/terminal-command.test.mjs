import test from 'node:test'
import assert from 'node:assert/strict'
import { agentTerminalCommand, agentHint } from '../../packages/nexus-core/src/cloud/terminalCommand.ts'

test('agent opens only as an explicit command on its own', () => {
  for (const line of ['agent', '/agent', '  //AGENT  ', 'Agent\t']) {
    assert.equal(agentTerminalCommand(line), 'open')
    assert.equal(agentTerminalCommand(line, true), 'manual')
  }
  for (const line of ['agenten', 'new task agent', 'goto agent', '/search agent']) {
    assert.equal(agentTerminalCommand(line), undefined)
  }
})

test('an attempted inline message only returns a fixed usage hint', () => {
  for (const line of ['agent PRIVATE', ' /agent\nPRIVATE', '//Agent: PRIVATE', 'agent\tPRIVATE']) {
    const result = agentTerminalCommand(line)
    assert.equal(result, 'usage')
    assert.ok(!agentHint[result].includes('PRIVATE'))
  }
})
