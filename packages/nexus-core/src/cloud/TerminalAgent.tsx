import React, { useState } from 'react'
import { AgentDesk } from './AgentDesk'
import { hasPlanChat } from './PersonalChat'
import { useDesk } from './deskAccess'
import { selectAgent } from './agentPost'

export function TerminalAgent({onBack}:{onBack:()=>void}) {
  const source=useDesk()
  const [selected,setSelected]=useState('')
  const agents=source?.agents??[]
  const agent=selectAgent(agents,selected)
  if(!source && !hasPlanChat()) return <div className="na-desk"><div className="na-intro">
    <strong>Workspace verbinden</strong>
    <p>Öffne unter Konto &amp; Cloud den gewünschten Workspace und prüfe die ChatGPT-Freigabe.</p>
    <div className="na-line">
      <button onClick={onBack}>Zurück</button>
      <button onClick={()=>window.dispatchEvent(new CustomEvent('nexus-cloud-hub',{detail:'chat'}))}>Agent öffnen</button>
    </div>
  </div></div>
  return <>
    {source && (agents.length>1 || !agent) && <label className="na-picker">Verbindung
      <select value={agent?.id??''} onChange={e=>setSelected(e.target.value)}>
        <option disabled value="">Auswählen …</option>
        {agents.map(a=><option key={a.id} value={a.id}>ChatGPT · …{a.id.slice(-6)}</option>)}
      </select>
    </label>}
    {(agent || hasPlanChat()) && <AgentDesk terminal key={agent?JSON.stringify([source?.linked.auth.account,source?.linked.workspace.id,agent.id,agent.scopes,agent.workspaceWide]):'local'}
      access={agent && source?{...source,agent}:undefined}/>}
  </>
}
