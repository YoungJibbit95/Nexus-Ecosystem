import type { View } from '../../components/Sidebar'

export type Topic = {
  id: View | 'start' | 'workspaces' | 'apple' | 'terminal' | 'keyboard' | 'examples' | 'dots' | 'storage'
  title: string
  hint: string
  terms?: string
  view?: View
  steps: string[]
}

export const topics: Topic[] = [
  {
    id: 'start', title: 'Spotlight & Schnellzugriff', hint: 'Suchen, anlegen und Favoriten wählen', terms: 'Lupe Befehl Spotlight Schnellsuche Mehr Favoriten Toolbar',
    steps: [
      'Tippe auf die Lupe in der Navigationsleiste. Spotlight sucht im aktuellen Workspace. Gib einen Titel, ein Wort oder einen Tag ein und tippe auf einen Treffer, um ihn zu öffnen.',
      'Mit „task: Unterkunft suchen“ bereitest du eine Aufgabe vor. „note: Packliste“ beginnt eine Notiz und „goto: Agenda“ sucht den Bereich. Häufige Befehle kannst du mit der Stecknadel anheften.',
      'Über die Befehle in Spotlight kannst du auch etwas anlegen. Das Plus unter „Heute“ oder „Mehr“ öffnet die Schnellerfassung für Aufgaben, Termine, Notizen und Erinnerungen.',
      'Öffne „Mehr“ und wähle „Leiste anpassen“. Wähle bis zu drei Favoriten, ändere ihre Reihenfolge mit den Pfeilen und tippe auf „Fertig“.',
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
      'Tippe auf den Titel „Heute“ oder öffne „Mehr“. Wähle deinen Workspace aus oder lege für ein anderes Projekt einen neuen an.',
      'Jeder Workspace hat eigene Inhalte. Wenn etwas fehlt, prüfe zuerst den aktiven Workspace und dann die Filter im jeweiligen Bereich.',
      'Für eine andere Sortierung innerhalb eines Workspace kannst du unter „Dateien“ Sammlungen verwenden.',
    ],
    view: 'files',
  },
  {
    id: 'storage', title: 'Konto & lokale Daten', hint: 'Zugriff und Sicherungen auf dem Gerät', view: 'files',
    terms: 'Konto Login Account Datenschutz speichern Synchronisation Backup Tarif Kopie übertragen',
    steps: [
      'Dein Konto bestimmt, welche Bereiche du öffnen kannst. Eine Anmeldung auf einem zweiten Gerät überträgt deine lokalen Projekte nicht automatisch.',
      'Für eine Kopie deiner Inhalte wählst du in „Dateien“ die beiden Pfeile und „runtime.json exportieren“. Ein Export unter „Einstellungen“ enthält nur Einstellungen oder dein Design.',
      'Prüfe vor dem Teilen, welche Texte und Dateien enthalten sind. Das Öffnen externer Links oder Bilder kann eine Internetverbindung herstellen.',
    ],
  },
  {
    id: 'dots', title: 'ChatGPT Dots & Dotmail', hint: 'Auftrag vorbereiten und Antwort übernehmen', terms: 'Sparkles Sterne KI Mail E-Mail Auftrag GPT Dot OpenAI teilen iPhone Anruf Eingang Apple Reminders Nexus Planning Import',
    steps: [
      'Tippe unter „Heute“ auf die Sterne. Du findest ChatGPT Dots auch unter „Mehr“ und in Spotlight.',
      'Beschreibe deinen Auftrag. Wähle die benötigten Inhalte aus und entscheide, ob auch Texte, Unteraufgaben und Kartentitel enthalten sein sollen. Tippe auf „Vorschau prüfen“, bevor du kopierst oder teilst.',
      'Für einen Mailentwurf hinterlegst du deine Dotmail-Adresse in „Einstellungen“ unter „ChatGPT Dots“ oder in der Vorschau. Prüfe den Empfänger und sende selbst aus dem mit ChatGPT verbundenen Konto.',
      'Aktiviere „Nexus-Plan anfordern“, wenn dein Dot mehrere Einträge vorbereiten soll. Unter „Plan“ kannst du die JSON-Antwort einfügen oder eine .nexus-plan.json öffnen. Prüfe die Vorschau, bevor du die Einträge übernimmst.',
      'Auf dem iPhone kannst du in den Dots-Einstellungen einen Eingang verbinden. Bitte deinen Dot mit dem Plugin Apple Reminders, in der angezeigten Liste einen Eintrag anzulegen. Verschiebe ihn bei Bedarf selbst in diese Liste.',
      'Beim Öffnen übernimmt Nexus neue, offene Einträge einmalig. Schreibe „Notiz: Idee“ oder „Aufgabe: Bericht“ in den Titel. Ein Eintrag mit Uhrzeit wird ohne Präfix zur Erinnerung.',
      'Füge die Antwort unter „Antwort“ ein. Du kannst sie bearbeiten, als Notiz speichern oder als Aufgabe vorbereiten.',
    ],
  },
  {
    id: 'calendar', title: 'Zeit einplanen', hint: 'Agenda, Termine, Zeitzone und ICS', view: 'calendar', terms: 'Kalender Tag Woche Monat Fristen iCal Import',
    steps: [
      'Im Monat siehst du an den Punkten, welche Tage belegt sind. Tippe auf ein Datum, um die Einträge darunter zu sehen. Die Woche zeigt dir die belegten Zeiten im Vergleich.',
      'Wechsle zu „Tag“ und tippe auf eine freie Stunde, um einen Termin vorzubereiten. Mit dem Plus kannst du auch einen Arbeitsblock planen.',
      'Eine Fälligkeit gibt das Ziel für den Abschluss an. Ein Arbeitsblock reserviert Zeit für die Aufgabe. Trage die Dauer ein, wenn sie noch offen ist.',
      'Öffne über die drei Punkte die Kalenderoptionen. Unter „ICS importieren & Archiv“ kannst du eine Kalenderdatei prüfen. Beachte die Warnungen zu Serien und Zeitzonen. Bei unvollständiger Abdeckung kann eine Lücke trotzdem belegt sein.',
    ],
  },
  {
    id: 'tasks', title: 'Aufgaben organisieren', hint: 'Status, Teilaufgaben und Kontext', view: 'tasks', terms: 'Task Kanban Priorität Abhängigkeiten Blocker Frist',
    steps: [
      'Tippe oben auf einen Status, um die Aufgabenliste einzugrenzen. Öffne eine Aufgabe und ergänze Teilaufgaben, Priorität und Fälligkeit.',
      'Klappe „Teilaufgaben“ direkt in der Liste auf und hake einzelne Schritte ab. Prüfe bei blockierten Aufgaben, was zuerst erledigt werden muss.',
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
      'Öffne die Seitenleiste über das Notizbuch. Hefte häufig genutzte Notizen mit der Stecknadel oben an. Über die Regler kannst du nach Tags filtern und die Liste sortieren.',
      'Mit „Aa“ formatierst du Text. Tippe auf „Magic“ und suche etwa nach „Kanban“. Passe die Felder an und prüfe die Vorschau vor dem Einfügen.',
      'Mit [[Titel]] verweist du auf eine andere Notiz. Verwende eindeutige Titel, damit das Ziel klar bleibt.',
      'Tippe unten auf „Inhalt“. Die Gliederung führt zu den Überschriften, „Notizlinks“ zeigt Links und Rückverweise. Unter „Kontext“ findest du verbundene Aufgaben, Erinnerungen und Canvas-Karten.',
    ],
  },
  {
    id: 'examples', title: 'Beispiele zum Kopieren', hint: 'Markdown, Magic und Vorlagen aus Main', view: 'notes', terms: 'Beispiel Template Pack Liste Tabelle Codeblock',
    steps: [
      'Öffne „Als Notiz vorbereiten“ für einen bearbeitbaren Entwurf oder kopiere das Beispiel in eine bestehende Notiz. Ersetze Beispieltexte und prüfe Datumsangaben. Kopieren allein legt keine Aufgaben oder Erinnerungen an.',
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
      'Wähle unter „Alle“ einen Typ wie Notizen oder Aufgaben. Über „Ordner“ und „Sammlungen“ erreichst du deine Ablagen.',
      'Tippe neben dem Eintrag auf die drei Punkte. Du kannst ihn in einen Ordner verschieben oder mehreren Sammlungen zuordnen.',
      'Exportiere vor einem Wechsel oder Import eine aktuelle Sicherung des Workspace. Bewahre die Datei an einem geschützten Ort auf.',
      'Tippe auf die beiden Pfeile und wähle „runtime.json exportieren“ oder „runtime.json teilen“. Beim Import kannst du vor der Bestätigung einzelne Bereiche zum Zusammenführen wählen. „Alles ersetzen“ überschreibt die vorhandenen Inhalte.',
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
      'Schalte in den Einstellungen den Dunkelmodus ein oder aus. Unter „Farben & Schrift“ wählst du die Schriftgröße und die Akzentfarbe. Unter „Designvorlagen“ sicherst du deine Kombination.',
      'Über „Import & Export“ kannst du die Grundeinstellungen oder das Design mit Editor-Optionen übertragen. Sichere Workspace-Inhalte separat über „Dateien“.',
      'Wenn du weniger Bewegung bevorzugst, aktiviere die entsprechende Bedienungshilfe auf deinem Gerät. Nexus reduziert dann Übergänge.',
    ],
  },
  {
    id: 'terminal', title: 'Terminal verwenden', hint: 'Befehle für Nexus', terms: 'Befehle Konsole Shell help stats views search',
    steps: [
      'Öffne „Mehr“ und wähle „Terminal“. Es steuert Funktionen in Nexus. Systembefehle deines Geräts lassen sich hier nicht ausführen.',
      'Gib help für die Befehlsliste oder views für die Bereiche ein. Mit stats siehst du einen Überblick. exit schließt das Terminal.',
    ],
  },
  {
    id: 'keyboard', title: 'Mit Tastatur arbeiten', hint: 'Kürzel für Canvas und Dialoge', terms: 'Shortcut Escape Esc Ctrl Strg Command Cmd',
    steps: [
      'Mit einer externen Tastatur springst du über Tab und Umschalt + Tab zwischen Steuerelementen. Escape schließt einen offenen Dialog.',
      'In Spotlight wählst du einen Treffer mit den Pfeiltasten aus. Die Eingabetaste führt die markierte Aktion aus.',
      'Drücke in der Hilfe /, um zu suchen. In den Notizen öffnet Strg + P die Schnellauswahl und Strg + S speichert. Strg + B und Strg + I formatieren die Auswahl.',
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
  const clean = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/ß/g, 'ss')
  const text = clean(fields.join(' '))
  return clean(query).trim().split(/\s+/).every(word => text.includes(word))
}
