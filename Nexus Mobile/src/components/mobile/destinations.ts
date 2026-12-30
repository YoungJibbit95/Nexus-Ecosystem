import { Activity, Bell, CalendarDays, Code2, FolderClosed,
  House, Info, Settings, Workflow, Wrench, Zap, type LucideIcon } from 'lucide-react'
import { resourceIcons } from './resourceIcons'
import type { View } from '../Sidebar'

export const destinations: Record<View, { label: string; icon: LucideIcon; hint: string }> = {
  dashboard: { label: 'Heute', icon: House, hint: 'Dashboard und Widgets' },
  calendar: { label: 'Agenda', icon: CalendarDays, hint: 'Kalender und Termine' },
  tasks: { label: 'Aufgaben', icon: resourceIcons.tasks.icon, hint: 'Tasks und Projekte' },
  notes: { label: 'Notizen', icon: resourceIcons.notes.icon, hint: 'Dokumente und Markdown' },
  reminders: { label: 'Erinnerungen', icon: Bell, hint: 'Reminder und Benachrichtigungen' },
  flux: { label: 'Flux', icon: Zap, hint: 'Hinweise und Verlauf' },
  canvas: { label: 'Canvas', icon: Workflow, hint: 'Ideen und Verbindungen' },
  files: { label: 'Dateien', icon: FolderClosed, hint: 'Bibliothek und Austausch' },
  code: { label: 'Code-Archiv', icon: Code2, hint: 'Lesen und exportieren' },
  devtools: { label: 'DevTools', icon: Wrench, hint: 'Entwicklerwerkzeuge' },
  settings: { label: 'Einstellungen', icon: Settings, hint: 'Design, Daten und Geräte' },
  info: { label: 'Hilfe', icon: Info, hint: 'Über Nexus' },
  diagnostics: { label: 'Diagnose', icon: Activity, hint: 'Rendering' },
}

export const orderedViews = Object.keys(destinations) as View[]
export const isAvailable = (view: View, views: View[] = orderedViews) =>
  (view !== 'diagnostics' || import.meta.env.DEV) && views.includes(view)
