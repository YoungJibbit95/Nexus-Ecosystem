import React, { useState } from 'react'
import { useTheme } from '../../store/themeStore'

export function NotesSettingsModal({ onClose }: { onClose: () => void }) {
  const theme = useTheme()
  const [notes, setNotes] = useState(() => ({ ...theme.notes, fontSize: Math.max(16, theme.notes.fontSize) }))
  const [editor, setEditor] = useState(theme.editor)
  return <form className="nn-settings" onSubmit={event => {
    event.preventDefault()
    theme.setNotes(notes)
    theme.setEditor(editor)
    onClose()
  }}>
    <label>Schrift
      <select value={notes.fontFamily} onChange={event => setNotes({ ...notes, fontFamily: event.target.value })}>
        {Array.from(new Set([notes.fontFamily, 'system-ui', 'Fira Code', 'JetBrains Mono', 'Source Code Pro', 'Monaco', 'Inter'])).map(font =>
          <option key={font}>{font}</option>)}
      </select>
    </label>
    <label>Schriftgröße · {notes.fontSize} px<input type="range" min={16} max={28} step={1} value={notes.fontSize}
      onChange={event => setNotes({ ...notes, fontSize: Number(event.target.value) })} /></label>
    <label>Zeilenhöhe · {notes.lineHeight}<input type="range" min={1.1} max={2.5} step={0.1} value={notes.lineHeight}
      onChange={event => setNotes({ ...notes, lineHeight: Number(event.target.value) })} /></label>
    <p style={{ fontFamily: notes.fontFamily, fontSize: notes.fontSize, lineHeight: notes.lineHeight }}>Vorschau<br />Eine Idee festhalten.</p>
    <label>Tabulatorbreite
      <select value={editor.tabSize} onChange={event => setEditor({ ...editor, tabSize: Number(event.target.value) })}>
        {[2, 4, 6, 8].map(size => <option key={size}>{size}</option>)}
      </select>
    </label>
    {([['wordWrap', 'Zeilen umbrechen'], ['lineNumbers', 'Zeilennummern'], ['autosave', 'Automatisch speichern']] as const).map(([key, label]) =>
      <label key={key}>{label}<input type="checkbox" checked={editor[key]}
        onChange={event => setEditor({ ...editor, [key]: event.target.checked })} /></label>)}
    {editor.autosave && <label>Speicherintervall
      <select value={editor.autosaveInterval} onChange={event => setEditor({ ...editor, autosaveInterval: Number(event.target.value) })}>
        {Array.from(new Set([1000, 2000, 5000, 10000, editor.autosaveInterval])).map(ms =>
          <option key={ms} value={ms}>{ms / 1000} s</option>)}
      </select>
    </label>}
    <button className="nn-wide nn-accent">Anwenden</button>
  </form>
}
