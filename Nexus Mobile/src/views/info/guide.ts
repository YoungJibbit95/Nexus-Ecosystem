import type { View } from '../../components/Sidebar'

export type Chapter = {
  id: string
  title: string
  label: string
  view?: View
  body: string
  sample?: [string, string, string]
  action?: 'search' | 'dots'
}

// All demonstrations operate on sample data. Only an explicit navigation action
// can leave the walkthrough and open the real workspace.
export const chapters: Chapter[] = [
  { id: 'welcome', label: 'Einstieg', title: 'Was möchtest du tun?',
    body: 'Wähle ein Thema oder gehe Schritt für Schritt vor. Die Beispiele verändern deinen Workspace nicht.' },
  { id: 'account', label: 'Konto & Daten', title: 'Wo liegen meine Inhalte?',
    body: 'Dein Konto bestimmt, welche Bereiche du nutzen kannst. Inhalte liegen auf deinem Gerät. Über „Heute“ oder „Mehr“ wechselst du den Workspace. Sichere ihn unter „Dateien“, bevor du das Gerät wechselst.',
    sample: ['Auf dem Gerät · Notizen und Aufgaben', 'Konto · Zugang und Downloads', 'Konto zeigen'] },
  { id: 'dashboard', label: 'Heute', title: 'Den nächsten Schritt finden', view: 'dashboard',
    body: '„Heute“ bringt Termine und Aufgaben zusammen. Öffne einen Vorschlag oder ändere unter „Mein Überblick“ die Widgets. Mit „Mehr“ kannst du die Leiste anpassen.',
    sample: ['09:00 · Stadtführung', 'Danach · Fahrkarten kaufen', 'Nächste Aufgabe'] },
  { id: 'notes', label: 'Notizen', title: 'Eine Idee festhalten', view: 'notes',
    body: 'Lege eine Notiz an und öffne „Magic“. Wähle eine Checkliste und sieh dir die Vorschau an. Über „Inhalt“ kannst du die Notiz mit einer Aufgabe verbinden.',
    sample: ['## Packliste\n- [x] Kamera\n- [ ] Ladegerät', 'Packliste\n☑ Kamera\n☐ Ladegerät', 'Vorschau'] },
  { id: 'tasks', label: 'Aufgaben', title: 'Eine Aufgabe abschließen', view: 'tasks',
    body: 'Tippe eine Aufgabe an, um Frist, Priorität und Teilaufgaben zu ändern. Unter „Kontext & Zeit“ kannst du Notizen oder Canvas-Karten verknüpfen.',
    sample: ['Offen · Fahrkarten kaufen', 'Erledigt · Fahrkarten gekauft', 'Abhaken'] },
  { id: 'calendar', label: 'Agenda', title: 'Zeit reservieren', view: 'calendar',
    body: 'Suche in der Woche eine freie Zeit. Wechsle zu „Tag“ und tippe auf die Uhrzeit. Mit einem Arbeitsblock reservierst du Zeit für eine Aufgabe.',
    sample: ['14:00 – 14:30 · Frei', '14:00 – 14:30 · Route planen', 'Block einplanen'] },
  { id: 'reminders', label: 'Erinnerungen', title: 'Später daran denken', view: 'reminders',
    body: 'Erstelle eine Erinnerung mit Datum und Uhrzeit. Lege eine Wiederholung fest oder verschiebe einen einzelnen Hinweis. Prüfe für Benachrichtigungen die Rechte auf dem Gerät.',
    sample: ['16:00 · Einchecken', '16:15 · Einchecken', '15 Min. später'] },
  { id: 'files', label: 'Dateien', title: 'Ein Projekt mitnehmen', view: 'files',
    body: 'Tippe unter „Dateien“ auf die beiden Pfeile und exportiere runtime.json. In Main oder Mobile kannst du vor dem Import prüfen, welche Inhalte übernommen werden.',
    sample: ['Reise · 2 Notizen und 1 Termin', 'runtime.json · 2 Notizen und 1 Termin', 'Inhalt prüfen'] },
  { id: 'canvas', label: 'Canvas', title: 'Ideen verbinden', view: 'canvas',
    body: 'Lege zwei Karten an. Wähle die erste, tippe auf das Kettensymbol und dann auf die zweite Karte. Mit zwei Fingern zoomst du.',
    sample: ['Anreise     Hotel', 'Anreise   →   Hotel', 'Karten verbinden'] },
  { id: 'flux', label: 'Flux', title: 'Blockaden erkennen', view: 'flux',
    body: 'Öffne in Flux einen Hinweis. Prüfe, worauf eine Aufgabe wartet, und kläre die Voraussetzung direkt an der verknüpften Aufgabe.',
    sample: ['Hotel buchen · Blockiert', 'Zuerst · Reisedatum festlegen', 'Grund anzeigen'] },
  { id: 'code', label: 'Code-Archiv', title: 'Quelltext nachschlagen', view: 'code',
    body: 'Suche eine ältere Datei im Code-Archiv. Tippe sie zum Lesen an und kopiere den Text oder exportiere die Datei für Nexus Code.',
    sample: ['route.ts', 'const ziel = "Lissabon"', 'Datei lesen'] },
  { id: 'dots', label: 'ChatGPT Dots', title: 'Deinem Dot einen Auftrag geben', action: 'dots',
    body: 'Tippe auf die Sterne im Kopfbereich von „Heute“. Wähle nur die benötigten Inhalte aus. Prüfe die Vorschau, bevor du den Auftrag kopierst, teilst oder mit Dotmail versendest.',
    sample: ['Auswahl · Packliste', 'Auftrag · Was fehlt auf meiner Packliste?', 'Vorschau'] },
  { id: 'settings', label: 'Einstellungen', title: 'Nexus anpassen', view: 'settings',
    body: 'Passe Schrift, Kontrast und Bewegung an. Auf dem iPhone und iPad kannst du Termine und Aufgaben unter „Apple Kalender & Erinnerungen“ an Apple übertragen.',
    sample: ['Darstellung · Dunkel', 'Darstellung · Hell', 'Hell testen'] },
  { id: 'info', label: 'Hilfe', title: 'Beispiele ausprobieren', view: 'info',
    body: 'Suche in der Hilfe nach „Markdown“ oder „Magic“. Öffne ein Beispiel, prüfe die Vorschau und kopiere den Text in deine Notiz.',
    sample: ['**Anreise** mit dem Zug', 'Anreise mit dem Zug', 'Vorschau'] },
  { id: 'spotlight', label: 'Spotlight', title: 'Wiederfinden statt blättern', action: 'search',
    body: 'Tippe auf die Lupe in der Leiste. Gib einen Titel, ein Wort oder einen Tag ein. Mit „task: Unterkunft suchen“ kannst du eine Aufgabe vorbereiten. Über die Hilfe kannst du diese Tour jederzeit erneut öffnen.',
    sample: ['Suche · Reise', 'Reise · Notiz\nReisedatum · Aufgabe', 'Treffer zeigen'] },
]

export type Progress = { current: string; seen: string[]; tried: string[]; finished: boolean }
export const initialProgress = (): Progress => ({ current: 'welcome', seen: [], tried: [], finished: false })
export function readProgress(raw: string | null): Progress {
  try {
    const data = JSON.parse(raw || '{}')
    const valid = (field: unknown) => chapters.flatMap(item => Array.isArray(field) && field.includes(item.id) ? [item.id] : [])
    return {
      current: chapters.find(item => item.id === data.current)?.id || 'welcome',
      seen: valid(data.seen), tried: valid(data.tried), finished: data.finished === true,
    }
  } catch { return initialProgress() }
}
export function visit(previous: Progress, id: string): Progress {
  return { ...previous, current: id, finished: false, seen: Array.from(new Set([...previous.seen, previous.current])) }
}
export function toggleExercise(previous: Progress, id: string): Progress {
  return { ...previous, tried: previous.tried.includes(id) ? previous.tried.filter(item => item !== id) : [...previous.tried, id] }
}
