import React from 'react'
import { ArrowLeftRight, Cloud, MonitorSmartphone, RefreshCw, Sparkles } from 'lucide-react'
import { useCloudHubAvailable } from '@nexus/core/cloud/hubAccess'
import { openAgentChat, openProjectCloud, useCloudControl } from '@nexus/core/cloud/cloudControl'
import './mobileCloudEntry.css'

export function MobileCloudEntry({ name }: { name?:string }) {
  const control=useCloudControl()
  const eligible=useCloudHubAvailable()
  const open = (section: 'chat' | 'devices' | 'sync') =>
    control?.connected ? window.dispatchEvent(new CustomEvent('nexus-cloud-settings', { detail: section })) : openProjectCloud(section==='chat')
  if (control && !control.connected) return <section className="nx-mobile-cloud" aria-label="Nexus Cloud">
    <div><span className="nx-mc-mark"><Cloud aria-hidden size={24}/></span><div><strong>{control.name}</strong>
      <small>{control.linkedProject?'Verknüpft · Abgleich pausiert':'Lokaler Workspace'}</small></div></div>
    <div className="nx-mc-grid"><button onClick={()=>open('sync')}><RefreshCw size={18}/>{control.linkedProject?'Fortsetzen':'Cloud einrichten'}</button>
    <button onClick={()=>open('chat')}><Sparkles size={18}/>Mit ChatGPT nutzen</button></div>
  </section>
  return <section className="nx-mobile-cloud" aria-label="Nexus Cloud">
    <div><span className="nx-mc-mark"><Cloud aria-hidden size={24}/></span>
      <div><strong>{name || control?.name || 'Nexus Cloud'}</strong>
        <small>{name || control?.connected ? 'Aktueller Cloud-Workspace' : 'Freigaben, Geräte und Abgleich'}</small></div>
    </div>
    {control?.connected && control.chooseWorkspace && <button type="button" className="nx-mc-switch" onClick={control.chooseWorkspace}>
      <ArrowLeftRight size={18} aria-hidden/>Workspace wechseln
    </button>}
    {eligible && control?.connected && <button className="nx-mc-chat" aria-haspopup="dialog" onClick={openAgentChat}>
      <Sparkles size={18} aria-hidden/>Zum Agenten
    </button>}
    <div className="nx-mc-grid">
      <button onClick={() => open('chat')} aria-haspopup="dialog"><Sparkles size={18} aria-hidden/>Freigaben</button>
      <button onClick={() => open('devices')} aria-haspopup="dialog"><MonitorSmartphone size={18} aria-hidden/>Geräte</button>
      <button onClick={() => open('sync')} aria-haspopup="dialog"><RefreshCw size={18} aria-hidden/>Sync</button>
    </div>
  </section>
}

export function TransferGuide({ reset=false }: { reset?:boolean }) {
  return <div className="nx-mobile-cloud nx-mc-explain">
    <div><span className="nx-mc-mark">{reset ? <RefreshCw size={20} aria-hidden/> : <MonitorSmartphone size={22} aria-hidden/>}</span>
      <div><strong>{reset ? 'Dein Workspace' : 'Einstellungen mitnehmen'}</strong>
        <small>{reset ? 'Setze einzelne Bereiche zurück. Vor dem Löschen fragt Nexus noch einmal nach.' :
          'Exportiere deine Auswahl als Datei und öffne sie auf dem anderen Gerät. Deine Inhalte bleiben getrennt.'}</small></div>
    </div>
  </div>
}
