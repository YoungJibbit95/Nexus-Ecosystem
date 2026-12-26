import { DotInbox } from '../settings/DotInbox'
import React, { useState } from 'react'
import { scopedKey, workspace } from '../../app/mobileWorkspace'
import { dotAddress, dotUrl } from './dotHandoff'
import './dots.css'

const key = scopedKey('nx-mobile-dotmail-v1')
export function readDotAddress() {
  try { return dotAddress(localStorage.getItem(key) || '') } catch { return '' }
}

export function DotAddress({ changed }: { changed?: (address: string) => void }) {
  const [value, edit] = useState(readDotAddress)
  const [message, status] = useState('')
  const valid = dotAddress(value)
  function save(address: string) {
    try {
      if (address) localStorage.setItem(key, address)
      else localStorage.removeItem(key)
      edit(address)
      changed?.(address)
      status(address ? 'Adresse auf diesem Gerät gespeichert.' : 'Adresse entfernt.')
    } catch { status('Speichern fehlgeschlagen. Du kannst den Auftrag weiterhin kopieren.') }
  }
  return <section className="nx-dots">
    {!changed && <DotInbox/>}
    {!changed && <h3>Mail und Teilen</h3>}
    <p>Über das Funkensymbol oben stellst du einen Auftrag zusammen. Nur der von dir geprüfte Text wird zum Teilen angeboten.</p>
    <label>Dot-Adresse für „{workspace.name}“
      <input type="email" inputMode="email" autoComplete="off" autoCorrect="off" autoCapitalize="none"
        spellCheck={false} value={value} onChange={event => { edit(event.target.value); status('') }} placeholder="name@dotmail.com"/>
    </label>
    <p>Optional für Mailentwürfe. Nutze deine persönliche Adresse bei dotmail.com oder die Dotmail-Subdomain deines Teams. Wähle beim Senden das mit ChatGPT verbundene Konto.</p>
    {value && !valid && <p role="alert">Bitte die vollständige Dotmail-Adresse prüfen.</p>}
    <div className="nd-actions">
      <button className="nd-main" disabled={!valid} onClick={() => save(valid)}>Speichern</button>
      <button onClick={() => save('')}>Entfernen</button>
    </div>
    {message && <p role="status">{message}</p>}
    <a target="_blank" rel="noopener noreferrer" href={dotUrl}>Dots in ChatGPT öffnen ↗</a>
    <a target="_blank" rel="noopener noreferrer" href="https://learn.chatgpt.com/docs/dots/channels">Kontaktwege einrichten ↗</a>
  </section>
}
