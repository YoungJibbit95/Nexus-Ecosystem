import React from 'react'
import { safeStorageRemove, type SettingsResetScope } from '@nexus/core/settings'
import { CircleHelp, LayoutGrid, RotateCcw, Search, Terminal, Trash2 } from 'lucide-react'
import { scopedKey } from '../../app/mobileWorkspace'
import { useApp } from '../../store/appStore'
import { useTerminal } from '../../store/terminalStore'
import { useTheme } from '../../store/themeStore'
import { resetThemeSettingsSection } from './settingsBridge'
import { MobileCloudEntry, TransferGuide } from '../../components/mobile/MobileCloudEntry'
import { Action, Group } from './SettingsPrimitives'
import type { PanelActions } from './settingsTypes'

const sections: [SettingsResetScope, string][] = [
  ['appearance', 'Erscheinungsbild'],
  ['layout', 'Layout'],
  ['motion', 'Bewegung'],
  ['accessibility', 'Bedienungshilfen'],
  ['all', 'Alle Grundeinstellungen'],
]

export function SettingsWorkspaceModule({ onOpenWalkthrough, notify, confirm }: PanelActions & { onOpenWalkthrough?: () => void }) {
  function resetDashboardLayout() {
    useApp.getState().resetDashboardWidgets()
    notify('Widgets zurückgesetzt')
  }
  function clearSpotlight() {
    const pins = safeStorageRemove(scopedKey('nx-spotlight-pins-v1'))
    const recents = safeStorageRemove(scopedKey('nx-spotlight-recents-v1'))
    window.dispatchEvent(new CustomEvent('nx-spotlight-storage-updated'))
    notify(pins && recents ? 'Spotlight-Daten gelöscht' : 'Spotlight-Daten konnten nicht vollständig gelöscht werden.')
  }
  function clearTerminal() {
    useTerminal.getState().clearHistory()
    useTerminal.setState({ lastCommand: '' })
    notify('Terminalverlauf gelöscht')
  }

  return <>
    {import.meta.env.MODE === 'cloud-beta' && <MobileCloudEntry/>}
    <Group title="Erste Schritte">
      {onOpenWalkthrough && <Action label="Einführung starten" icon={CircleHelp} onClick={onOpenWalkthrough} next />}
      <Action label="Workspace durchsuchen" icon={Search} next
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true })
          window.dispatchEvent(new Event('nx-open-spotlight'))
        }} />
    </Group>
    <TransferGuide reset/>
    <Group title="Werkzeuge und Verlauf">
      <Action label="Widgets zurücksetzen" icon={LayoutGrid} onClick={() => confirm({
        title: 'Widgets zurücksetzen?', message: 'Auf „Heute“ erscheint wieder die ursprüngliche Auswahl und Reihenfolge der Widgets.',
        action: 'Zurücksetzen', run: resetDashboardLayout,
      })} />
      <Action label="Spotlight-Daten löschen" icon={Trash2} onClick={() => confirm({
        title: 'Spotlight-Daten löschen?', message: 'Gespeicherte Spotlight-Pins und zuletzt verwendete Befehle werden entfernt.',
        action: 'Löschen', run: clearSpotlight,
      })} />
      <Action label="Terminalverlauf löschen" icon={Terminal} onClick={() => confirm({
        title: 'Terminalverlauf löschen?', message: 'Der letzte Befehl und der gesamte bisherige Terminalverlauf werden entfernt.',
        action: 'Löschen', run: clearTerminal,
      })} />
    </Group>
    <Group title="Grundeinstellungen zurücksetzen" note="Eigene Vorlagen, Notizen und andere Inhalte bleiben erhalten.">
      {sections.map(([scope, label]) => <Action key={scope} label={label} icon={RotateCcw} danger={scope === 'all'}
        onClick={() => confirm({
          title: label + ' zurücksetzen?',
          message: scope === 'all' ? 'Erscheinungsbild, Layout, Bewegung und Bedienungshilfen werden auf die Standardwerte gesetzt.'
            : 'Die Grundeinstellungen für „' + label + '“ werden auf die Standardwerte gesetzt.',
          action: 'Zurücksetzen',
          run: () => { resetThemeSettingsSection(useTheme.getState(), scope, 'mobile'); notify(label + ' zurückgesetzt') },
        })} />)}
    </Group>
  </>
}
