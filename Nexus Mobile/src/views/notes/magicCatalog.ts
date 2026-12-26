import { AlarmClock, Badge, BellRing, ChartNoAxesColumn, ChartPie, CheckSquare2, CircleCheckBig, Columns3,
  FileCheck2, Grid2X2, Image, Info, LayoutGrid, List, ListOrdered, NotebookText, PanelBottomOpen, Waypoints,
  type LucideIcon } from 'lucide-react'

export type MagicEntry = [string, string, string, LucideIcon]
export const magicCatalog: Record<string, MagicEntry> = {
  'nexus-checklist': ['Checkliste', 'Punkte abhaken', 'Planung', CheckSquare2],
  'nexus-task': ['Aufgabe', 'Mit Aufgaben verbinden', 'Planung', CircleCheckBig],
  'nexus-reminder': ['Erinnerung', 'Mit Zeitpunkt und Serie', 'Planung', AlarmClock],
  'nexus-kanban': ['Kanban', 'Karten in Spalten', 'Planung', Columns3],
  'nexus-timeline': ['Zeitstrahl', 'Daten und Ereignisse', 'Planung', Waypoints],
  'nexus-list': ['Liste', 'Einträge mit Details', 'Struktur', List],
  'nexus-steps': ['Schritte', 'Abläufe erklären', 'Struktur', ListOrdered],
  'nexus-grid': ['Raster', 'Mehrere Spalten', 'Struktur', LayoutGrid],
  'nexus-details': ['Details', 'Absatz ausklappen', 'Struktur', PanelBottomOpen],
  'nexus-quadrant': ['Quadranten', 'Vier Prioritätsfelder', 'Struktur', Grid2X2],
  'nexus-progress': ['Fortschritt', 'Balken in Prozent', 'Daten', ChartPie],
  'nexus-metrics': ['Kennzahlen', 'Wert und Änderung', 'Daten', ChartNoAxesColumn],
  'nexus-alert': ['Meldung', 'Info oder Warnung', 'Akzente', BellRing],
  'nexus-callout': ['Hinweis', 'Titel mit Erklärung', 'Akzente', Info],
  'badge': ['Badge', 'Etikett im Text', 'Akzente', Badge],
  'nexus-card': ['Bild-Karte', 'Bild mit Beschreibung', 'Akzente', Image],
  'nexus-daily-brief': ['Tagesplan', 'Fokus und Hindernisse', 'Vorlagen', NotebookText],
  'nexus-decision-log': ['Entscheidung', 'Beschlüsse festhalten', 'Vorlagen', FileCheck2],
}

const magicValues: Record<string, string> = {
  todo: 'Offen', doing: 'In Arbeit', done: 'Erledigt', low: 'Niedrig', mid: 'Mittel', high: 'Hoch',
  none: 'Einmalig', daily: 'Täglich', weekly: 'Wöchentlich', monthly: 'Monatlich',
  info: 'Information', warning: 'Warnung', success: 'Erfolg', error: 'Fehler', tip: 'Tipp', magic: 'Magic',
  true: 'Erledigt', false: 'Offen',
}

export function magicLabel(value: string) {
  return Object.prototype.hasOwnProperty.call(magicValues, value) ? magicValues[value] : value
}
