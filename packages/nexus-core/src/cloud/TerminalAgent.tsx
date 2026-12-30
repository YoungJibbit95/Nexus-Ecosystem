import React, { lazy, Suspense, useState } from 'react'
import { AgentDesk } from './AgentDesk'
import { hasPlanChat } from './PersonalChat'
import { useDesk } from './deskAccess'
import { selectAgent } from './agentPost'
import { permitsPlanning } from './cerebriChat'
import { previewEnabled } from '../planning/cerebri/localPreview'

const WorkspaceChat = lazy(async () => {
  const {HubChat} = await import('./HubChat')
  await Promise.all([import('./cloudHub.css'),import('./chatFlow.css')])
  return {default:HubChat}
})

export function TerminalAgent({onBack,leave}:{onBack:()=>void,leave?:()=>void}) {
  const source=useDesk()
  const [selected,setSelected]=useState('')
  const agents=source?.agents??[]
  const agent=selectAgent(agents,selected)
  const access=agent && source ? {agent,session:source.session,linked:source.linked} : undefined
  const chat=source?.chat
  const offerTimes=previewEnabled && access && chat && access.linked.runtime.chatPlanning &&
    permitsPlanning({...access,workspace:chat.workspace})
  const openHub=()=>window.dispatchEvent(new CustomEvent('nexus-cloud-hub',{detail:'chat'}))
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
    {(agent || hasPlanChat()) && <AgentDesk terminal leave={leave??onBack} key={agent?JSON.stringify([source?.linked.auth.account,source?.linked.auth.role,source?.linked.workspace.id,source?.linked.device,agent.id,agent.scopes,agent.workspaceWide]):'local'}
      access={access}>
      {offerTimes && <div className="nx-hub nh-agent na-workspace-chat" data-chat="true">
        <Suspense fallback={<p role="status">Chat wird geöffnet …</p>}>
          <WorkspaceChat {...access} workspace={chat.workspace} drafts={chat.drafts} daily={chat.daily}
            focused check={chat.refresh} review={openHub} expand={openHub}/>
        </Suspense>
      </div>}
    </AgentDesk>}
  </>
}
