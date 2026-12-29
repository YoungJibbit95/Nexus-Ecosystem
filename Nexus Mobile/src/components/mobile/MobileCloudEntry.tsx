import React from 'react'
import { Cloud, MonitorSmartphone, RefreshCw, Sparkles } from 'lucide-react'
import './mobileCloudEntry.css'

export function MobileCloudEntry({ name }: { name?:string }) {
  const open = (section: 'chat' | 'devices' | 'sync') =>
    window.dispatchEvent(new CustomEvent('nexus-cloud-settings', { detail: section }))
  return <section className="nx-mobile-cloud" aria-label="Nexus Cloud">
    <div><span className="nx-mc-mark"><Cloud aria-hidden size={24}/></span>
      <div><strong>{name || 'Nexus Cloud'}</strong>
        <small>{name ? 'Aktueller Cloud-Workspace' : 'Notizen gezielt teilen und Vorschläge prüfen'}</small></div>
    </div>
    <div className="nx-mc-grid">
      <button onClick={() => open('chat')} aria-haspopup="dialog"><Sparkles size={18} aria-hidden/>ChatGPT</button>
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
