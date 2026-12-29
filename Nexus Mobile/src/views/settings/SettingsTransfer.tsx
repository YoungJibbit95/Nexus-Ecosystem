import React, { useRef, useState } from 'react'
import { safeJsonParse, safeStorageGet, safeStorageRemove, safeStorageSet } from '@nexus/core/settings'
import { Download, Save, Trash2, Upload } from 'lucide-react'
import { PRESETS, PRESET_PREVIEWS, useTheme } from '../../store/themeStore'
import { downloadCodeArchiveFile } from '../codeArchive'
import { EXPERIENCE_PRESETS } from './settingsConstants'
import { exportSettingsSnapshotFromTheme, importSettingsSnapshotIntoTheme, isSettingsSnapshot } from './settingsBridge'
import { applyThemeTransferPayload, buildThemeTransferPayload, parseThemeTransferPayload } from './themeTransfer'
import { TransferGuide } from '../../components/mobile/MobileCloudEntry'
import { Action, Group } from './SettingsPrimitives'
import type { PanelActions } from './settingsTypes'

const prefix = 'nx-mobile-preset:'
const legacy = 'nx-theme-'
const read = (key: string) => safeJsonParse<unknown>(safeStorageGet(key), null)

function savedPresets() {
  const presets: { key: string; name: string }[] = []
  try {
    for (const key of Object.keys(window.localStorage)) {
      // nx-theme-v5 holds the live Zustand store, never a user preset.
      if (key.startsWith(prefix)) presets.push({ key, name: key.slice(prefix.length) })
      else if (key.startsWith(legacy) && !/^nx-theme-v\d+$/.test(key)) {
        const saved = read(key)
        if (saved && typeof saved === 'object' && 'version' in saved && saved.version === 'v5' && parseThemeTransferPayload(saved).ok) {
          presets.push({ key, name: key.slice(legacy.length) })
        }
      }
    }
  } catch { /* The storage may be unavailable in private mode. */ }
  return presets.sort((a, b) => a.name.localeCompare(b.name, 'de'))
}

function Presets({ notify, confirm }: PanelActions) {
  const [saved, setSaved] = useState(savedPresets)
  const [draft, setDraft] = useState('')
  const t = useTheme()
  function save() {
    const name = draft.trim()
    if (!name) return
    const existing = saved.find(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())
    const run = () => {
      const payload = JSON.stringify(buildThemeTransferPayload(useTheme.getState()))
      if (!safeStorageSet(existing?.key || prefix + name, payload)) return notify('Vorlage konnte nicht gespeichert werden.')
      setDraft('')
      setSaved(savedPresets())
      notify('Vorlage gespeichert')
    }
    if (existing) confirm({ title: 'Vorlage ersetzen?', message: '„' + existing.name + '“ wird durch das aktuelle Design ersetzt.', action: 'Ersetzen', run })
    else run()
  }

  return <>
    <Group title="Eigene Vorlagen" note="Eigene Vorlagen bleiben auf diesem Gerät. Sie enthalten auch die Editor-Einstellungen.">
      <form className="ns-save" onSubmit={event => { event.preventDefault(); save() }}>
        <input aria-label="Name der Vorlage" placeholder="Name der Vorlage" maxLength={54} value={draft}
          onChange={event => setDraft(event.target.value)} />
        <button aria-label="Vorlage speichern" className="nx-touch-icon" disabled={!draft.trim()}><Save size={20}/></button>
      </form>
      {saved.map(({ key, name }) => <div key={key} className="ns-saved">
        <Action label={name} onClick={() => {
          const parsed = parseThemeTransferPayload(read(key))
          if (!parsed.ok) return notify('Vorlage ist nicht lesbar.')
          applyThemeTransferPayload(t, parsed.payload, { includeReleaseFrozen: false })
          notify('Vorlage angewendet')
        }} />
        <button type="button" className="nx-touch-icon" aria-label={name + ' löschen'} onClick={() => confirm({
          title: 'Vorlage löschen?', message: '„' + name + '“ wird von diesem Gerät entfernt.', action: 'Löschen',
          run: () => {
            if (!safeStorageRemove(key)) return notify('Vorlage konnte nicht gelöscht werden.')
            setSaved(savedPresets())
            notify('Vorlage gelöscht')
          },
        })}><Trash2 size={18}/></button>
      </div>)}
    </Group>
    <Group title="Profile">
      {EXPERIENCE_PRESETS.map(profile => <Action key={profile.id} label={profile.title} hint={profile.desc}
        onClick={() => { profile.apply(t); notify('Profil „' + profile.title + '“ angewendet') }} />)}
    </Group>
    <Group title="Farbbibliothek">
      <div className="ns-palettes">
        {PRESETS.map(name => {
          const colors = PRESET_PREVIEWS[name]
          return <button type="button" key={name}
            aria-pressed={t.mode === colors.mode && t.bg === colors.bg && t.accent === colors.accent && t.accent2 === colors.accent2}
            onClick={() => { t.preset(name); notify('„' + name + '“ angewendet') }}>
            <span aria-hidden style={{ background: colors.bg }}><i style={{ background: colors.accent }}/><i style={{ background: colors.accent2 }}/></span>
            {name}
          </button>
        })}
      </div>
    </Group>
  </>
}

type Format = 'theme' | 'settings'
type Feedback = { message: string; notes?: string[]; error?: boolean }

function Exchange({ confirm }: PanelActions) {
  const [feedback, setFeedback] = useState<Feedback>()
  const [reading, setReading] = useState(false)
  const themeInput = useRef<HTMLInputElement>(null)
  const settingsInput = useRef<HTMLInputElement>(null)
  const fail = (message: string) => setFeedback({ message, error: true })

  async function send(format: Format) {
    const t = useTheme.getState()
    const theme = format === 'theme'
    const name = theme ? 'nexus-theme-v5.json' : 'nexus-mobile-settings-v1.json'
    const content = theme ? JSON.stringify(buildThemeTransferPayload(t), null, 2) : exportSettingsSnapshotFromTheme(t, 'mobile')
    try {
      const file = new File([content], name, { type: 'application/json' })
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] })
        setFeedback({ message: name + ' geteilt' })
      } else {
        downloadCodeArchiveFile(name, content, 'application/json')
        setFeedback({ message: 'Download angefordert · ' + name })
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) fail('Export fehlgeschlagen.')
    }
  }

  async function load(format: Format, file: File) {
    if (!file.name.toLowerCase().endsWith('.json')) return fail('Bitte eine JSON-Datei auswählen.')
    if (file.size > 2 * 1024 * 1024) return fail('Die Datei ist größer als 2 MB.')
    setReading(true)
    setFeedback(undefined)
    try {
      const data = safeJsonParse<unknown>(await file.text(), null)
      if (!data) return fail('Die Datei enthält kein gültiges JSON-Objekt.')
      if (format === 'theme') {
        const parsed = parseThemeTransferPayload(data)
        if ('message' in parsed) return fail(parsed.message)
        confirm({
          title: 'Design importieren?', message: '„' + file.name + '“ kann Farben, Effekte und Editor-Einstellungen ändern.',
          action: 'Importieren', run: () => {
            applyThemeTransferPayload(useTheme.getState(), parsed.payload, { includeReleaseFrozen: false })
            setFeedback({ message: 'Design importiert', notes: parsed.warnings })
          },
        })
      } else {
        if (!isSettingsSnapshot(data)) return fail('Die Datei enthält keine Nexus-Einstellungen.')
        confirm({
          title: 'Einstellungen importieren?', message: '„' + file.name + '“ ersetzt die Grundeinstellungen. Fehlende Werte werden auf die Standardwerte gesetzt.',
          action: 'Importieren', run: () => {
            const result = importSettingsSnapshotIntoTheme(useTheme.getState(), data, 'mobile')
            const error = 'errors' in result
            setFeedback({ error, message: error ? 'Import fehlgeschlagen' : 'Einstellungen importiert',
              notes: (error ? result.errors : result.warnings).map(issue => issue.path + ' · ' + issue.message) })
          },
        })
      }
    } catch {
      fail('Die Datei konnte nicht gelesen werden.')
    } finally {
      setReading(false)
    }
  }

  return <>
    {feedback && <div className="ns-feedback" role={feedback.error ? 'alert' : 'status'}>
      {feedback.message}
      {!!feedback.notes?.length && <details>
        <summary>Hinweise ({feedback.notes.length})</summary>
        {feedback.notes.map((note, index) => <p key={index}>{note}</p>)}
      </details>}
    </div>}
    <TransferGuide/>
    {reading && <div className="nx-mc-busy" role="status"><progress aria-label="Dateiprüfung"/>Die Datei wird geprüft …</div>}
    {(['settings', 'theme'] as const).map(format => {
      const settings = format === 'settings'
      const label = settings ? 'Einstellungen' : 'Design'
      const input = settings ? settingsInput : themeInput
      return <Group key={format} title={settings ? 'Grundeinstellungen' : 'Design & Editor'}
        note={settings ? 'Überträgt Darstellung, Layout, Bewegung und Bedienungshilfen zwischen Nexus-Geräten.'
          : 'Enthält auch eigene Farben, Schriften sowie Einstellungen für Notizen und Code.'}>
        <Action label={label + ' exportieren'} icon={Download} onClick={() => void send(format)} />
        <Action label={label + ' importieren'} icon={Upload} disabled={reading} onClick={() => input.current?.click()} />
        <input hidden ref={input} type="file" accept=".json,application/json" aria-label={label + ' auswählen'} onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void load(format, file)
        }} />
      </Group>
    })}
    <p className="ns-note">JSON-Dateien bis 2 MB. Inhalte und Apple-Freigaben werden nicht übertragen.</p>
  </>
}

export function SettingsTransfer({ page, ...props }: PanelActions & { page: 'presets' | 'transfer' }) {
  return page === 'presets' ? <Presets {...props} /> : <Exchange {...props} />
}
