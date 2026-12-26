import type { View } from '../../components/Sidebar'

export type Topic = {
  id: View | 'start' | 'workspaces' | 'apple' | 'terminal' | 'keyboard' | 'examples'
  title: string
  hint: string
  terms?: string
  view?: View
  steps: string[]
}

export const topics: Topic[] = [
  {
    id: 'start', title: 'Suchen und schnell erfassen', hint: 'Suchleiste, Plus und Navigation', terms: 'Befehl Spotlight Schnellsuche Mehr Favoriten Toolbar',
    steps: [
      'Tippe oben auf die Lupe. Ohne Suchbegriff siehst du die verfügbaren Bereiche. Gib einen Titel, ein Wort oder einen Tag ein und tippe auf einen Treffer, um ihn zu öffnen.',
      'Mit dem Plus oben legst du zum Beispiel eine Notiz oder einen Termin an. Prüfe den Entwurf vor dem Speichern.',
      'Öffne „Mehr“ und wähle „Leiste anpassen“. Neben „Heute“ ist Platz für bis zu drei Bereiche. Wähle deine Favoriten und tippe auf „Fertig“.',
    ],
  },
  {
    id: 'dashboard', title: 'Den Tag beginnen', hint: 'Heute und eigene Widgets', view: 'dashboard', terms: 'Overview Dashboard Startseite Layout',
    steps: [
      'Öffne „Heute“ für den nächsten Schritt und anstehende Aufgaben. Tippe auf einen Eintrag, um die zugehörigen Details zu öffnen.',
      'Unter „Mein Überblick“ kannst du über „Anpassen“ Widgets einblenden, ausblenden und verschieben. Wähle ein Layout oder nimm Änderungen mit den Pfeilen zurück.',
    ],
  },
  {
    id: 'workspaces', title: 'Workspaces wechseln', hint: 'Arbeit und Privates trennen', terms: 'Bereich Arbeitsplatz Konto Projekte lokal Speicher',
    steps: [
      'Öffne das Menü oben links. Lege für ein separates Projekt einen lokalen Workspace an oder wähle einen vorhandenen aus.',
      'Jeder Workspace hat eigene Inhalte. Wenn etwas fehlt, prüfe zuerst den aktiven Workspace und dann die Filter im jeweiligen Bereich.',
      'Für eine andere Sortierung innerhalb eines Workspace kannst du unter „Dateien“ Sammlungen verwenden.',
    ],
    view: 'files',
  },
  {
    id: 'calendar', title: 'Zeit einplanen', hint: 'Agenda, Termine, Zeitzone und ICS', view: 'calendar', terms: 'Kalender Tag Woche Monat Fristen iCal Import',
    steps: [
      'Wähle in der Agenda den Tag, die Woche oder den Monat. Tippe auf das Plus im Kalender, um einen Termin oder einen Arbeitsblock zu planen.',
      'Eine Fälligkeit gibt das Ziel für den Abschluss an. Ein Arbeitsblock reserviert Zeit für die Aufgabe. Trage die Dauer ein, wenn sie noch offen ist.',
      'Öffne über die drei Punkte die Kalenderoptionen. Unter „ICS importieren & Archiv“ kannst du eine Kalenderdatei prüfen. Beachte die Warnungen zu Serien und Zeitzonen. Bei unvollständiger Abdeckung kann eine Lücke trotzdem belegt sein.',
    ],
  },
  {
    id: 'tasks', title: 'Aufgaben organisieren', hint: 'Status, Teilaufgaben und Kontext', view: 'tasks', terms: 'Task Kanban Priorität Abhängigkeiten Blocker Frist',
    steps: [
      'Öffne eine Aufgabe und ergänze Teilaufgaben, Priorität und Fälligkeit. Prüfe bei blockierten Aufgaben, was zuerst erledigt werden muss.',
      'Unter „Kontext & Zeit“ kannst du eine Notiz oder Canvas-Karte verknüpfen. Über den Verweis gelangst du später direkt zum zugehörigen Inhalt.',
      'Mit „Zeit für diese Aufgabe planen“ wechselst du zur Agenda und legst einen Arbeitsblock fest.',
    ],
  },
  {
    id: 'reminders', title: 'Erinnerungen verwalten', hint: 'Wiederholung, Verschieben und Abschluss', view: 'reminders', terms: 'Reminder Benachrichtigung Snooze Serie Schlummern',
    steps: [
      'Wähle über das Plus „Erinnerung“ und lege Zeitpunkt und Wiederholung fest. Verknüpfe bei Bedarf eine Aufgabe oder Notiz.',
      'Verschiebe eine offene Erinnerung, wenn du später benachrichtigt werden möchtest. Bei einer Serie kannst du einen einzelnen Termin abschließen oder die Serie beenden.',
      'Falls Hinweise ausbleiben, prüfe die Benachrichtigungsrechte in den Systemeinstellungen des Geräts.',
    ],
  },
  {
    id: 'notes', title: 'Notizen schreiben', hint: 'Absätze, Markdown und Verweise', view: 'notes', terms: 'Notes Tags Dokument Backlinks Wikilinks Emoji Magic',
    steps: [
      'Öffne eine Notiz und tippe auf einen Absatz zum Bearbeiten. Über „Formatieren“ wählst du Textauszeichnungen. „Magic“ fügt strukturierte Elemente wie Listen oder Zeitleisten ein.',
      'Mit [[Titel]] verweist du auf eine andere Notiz. Verwende eindeutige Titel, damit das Ziel klar bleibt.',
      '„Inhalt und Verknüpfungen“ zeigt die Struktur und Verweise. Über eine verknüpfte Aufgabe kannst du zur Planung wechseln.',
    ],
  },
  {
    id: 'examples', title: 'Beispiele zum Kopieren', hint: 'Markdown, Magic und Vorlagen aus Main', view: 'notes', terms: 'Beispiel Template Pack Liste Tabelle Codeblock',
    steps: [
      'Kopiere ein Beispiel und füge es in den Markdown-Text einer Notiz ein. Ersetze Beispieltexte und prüfe Datumsangaben. Kopieren allein legt keine Aufgaben oder Erinnerungen an.',
    ],
  },
  {
    id: 'canvas', title: 'Ideen auf dem Canvas verbinden', hint: 'Karten, Gesten und Vorlagen', view: 'canvas', terms: 'Mindmap Board Knoten Zoom Projekt Verbindung Layout',
    steps: [
      'Tippe auf das Plus im Canvas für eine Karte oder eine Vorlage. Tippe eine Karte an und ziehe sie an ihre Position. Ein weiterer Tipp öffnet den Editor.',
      'Mit zwei Fingern zoomst du. Tippe zwischen den Lupen auf die Prozentzahl, um alle sichtbaren Karten einzupassen.',
      'Wähle eine Karte, tippe auf das Kettensymbol und dann auf die Zielkarte. Unter „Verbindungen“ kannst du die Linie benennen oder lösen.',
      'Die Suche im Canvas findet Karten und erlaubt eine Mehrfachauswahl. Über die drei Punkte kannst du Karten automatisch anordnen oder den letzten Schritt zurücknehmen.',
    ],
  },
  {
    id: 'files', title: 'Dateien und Datenaustausch', hint: 'Sammlungen, Import und Export', view: 'files', terms: 'Handoff Runtime JSON Sicherung Backup Wiederherstellen',
    steps: [
      '„Dateien“ bündelt Notizen, Aufgaben, Erinnerungen, Code und Canvases. Mit Sammlungen ordnest du zusammengehörige Inhalte im aktiven Workspace.',
      'Exportiere vor einem Wechsel oder Import eine aktuelle Sicherung des Workspace. Bewahre die Datei an einem geschützten Ort auf.',
      'Für den Austausch mit Main verwendest du die Runtime-Datei. Kontrolliere beim Import den Ziel-Workspace, die Vorschau und mögliche Warnungen vor der Bestätigung.',
      'Runtime V2 enthält auch die Planung. Prüfe bei älteren Formaten besonders, welche Planungsdaten fehlen.',
    ],
  },
  {
    id: 'apple', title: 'Apple-Apps verbinden', hint: 'Optionaler Export in Kalender und Erinnerungen', view: 'settings', terms: 'iOS Apple iCloud Synchronisation Freigabe',
    steps: [
      'Auf unterstützten Geräten öffnest du „Einstellungen“ und dann „Apple Kalender & Erinnerungen“. Aktiviere die gewünschten Exporte und erteile die angeforderten Zugriffsrechte.',
      'Apple Erinnerungen kann Aufgaben und Erinnerungen übernehmen. Für Apple Kalender stehen manuelle Termine, Arbeitsblöcke, Fälligkeiten und Erinnerungen zur Verfügung.',
      'Der Export läuft von Nexus zu Apple. Änderungen in Apple-Apps gelangen nicht zurück zu Nexus. Bereits exportierte Einträge bleiben bei einer Löschung in Nexus in den Apple-Apps erhalten.',
    ],
  },
  {
    id: 'flux', title: 'Offene Punkte prüfen', hint: 'Flux, Fristen und Blockaden', view: 'flux', terms: 'Überfällig Aufmerksamkeit Engpässe',
    steps: [
      'Öffne Flux für Aufgaben, die Aufmerksamkeit brauchen. Lies den Grund unter einem Eintrag, etwa eine verstrichene Frist oder eine ungeklärte Abhängigkeit.',
      'Öffne den Eintrag und ändere die Planung oder kläre die Blockade direkt an der Quelle.',
    ],
  },
  {
    id: 'code', title: 'Alte Code-Dateien sichern', hint: 'Quelltext lesen und exportieren', view: 'code', terms: 'Code-Archiv JSON Nexus Code herunterladen',
    steps: [
      'Filtere das Code-Archiv nach Dateinamen oder Sprache. Tippe auf die Datei, um den Quelltext zu lesen. Für lange Zeilen kannst du den Umbruch ein- und ausschalten.',
      'Kopiere den Quelltext oder exportiere die Datei. Der JSON-Export enthält alle Archivdateien und Ordner, auch wenn gerade ein Filter aktiv ist.',
      'Zum Bearbeiten verwendest du Nexus Code. Das JSON-Archiv dient zur Sicherung und öffnet kein Projekt automatisch.',
    ],
  },
  {
    id: 'settings', title: 'Darstellung anpassen', hint: 'Hell, dunkel und Bewegung', view: 'settings', terms: 'Kontrast Animation Theme Design Strom sparen',
    steps: [
      'Wechsle über das Menü oben links zwischen hell und dunkel. Weitere Optionen findest du in den Einstellungen.',
      'Wenn du weniger Bewegung bevorzugst, aktiviere die entsprechende Bedienungshilfe auf deinem Gerät. Nexus reduziert dann Übergänge.',
    ],
  },
  {
    id: 'terminal', title: 'Terminal verwenden', hint: 'Befehle für Nexus', terms: 'Befehle Konsole Shell help stats views search',
    steps: [
      'Öffne oben links das Menü und wähle „Terminal“. Es steuert Funktionen in Nexus. Systembefehle deines Geräts lassen sich hier nicht ausführen.',
      'Gib help für die Befehlsliste oder views für die Bereiche ein. Mit stats siehst du einen Überblick. exit schließt das Terminal.',
    ],
  },
  {
    id: 'keyboard', title: 'Mit Tastatur arbeiten', hint: 'Kürzel für Canvas und Dialoge', terms: 'Shortcut Escape Esc Ctrl Strg Command Cmd',
    steps: [
      'Mit einer externen Tastatur springst du über Tab und Umschalt + Tab zwischen Steuerelementen. Escape schließt einen offenen Dialog.',
      'Auf der Canvas-Fläche passt Strg + 0 alle sichtbaren Karten ein. Strg + M öffnet die Vorlagen. Strg + Z macht den letzten Schritt rückgängig und Strg + Umschalt + Z wiederholt ihn. Auf Apple-Tastaturen kannst du dafür die Befehlstaste verwenden.',
    ],
  },
  {
    id: 'devtools', title: 'Entwicklerwerkzeuge', hint: 'Web Builder und Rechner', view: 'devtools', terms: 'DevTools HTML CSS JS Snippet Preview',
    steps: [
      'Bei freigeschaltetem Zugriff kannst du im Builder einen Webentwurf erstellen, in der Vorschau prüfen und in der Bibliothek sichern. Öffne nur eigene oder vertrauenswürdige Entwürfe.',
      'Der Rechner hilft dir bei Abständen, Farben, Typografie, Layout und Animation.',
    ],
  },
  {
    id: 'diagnostics', title: 'Darstellung prüfen', hint: 'Diagnose in Entwicklungsbuilds', view: 'diagnostics', terms: 'Render Tier Effekte Leistung',
    steps: ['Die Diagnose zeigt aktive Oberflächen und Leistungswerte. Nutze sie in Entwicklungsbuilds, wenn du das Verhalten von Effekten auf einem Gerät vergleichen möchtest.'],
  },
]

export function matchesHelp(query: string, fields: string[]) {
  const clean = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
  const text = clean(fields.join(' '))
  return clean(query).trim().split(/\s+/).every(word => text.includes(word))
}
