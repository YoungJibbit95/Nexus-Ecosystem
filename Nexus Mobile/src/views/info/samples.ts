// Short, editable examples for narrow previews. Template IDs link back to
// the shared catalog so new Main packs still receive the default renderer.
export const markdownSamples = [
  { title: 'Überschriften', syntax: '# Ausflug\n## Route\n### Treffpunkt', use: 'Gliedere eine lange Notiz in Kapitel und Abschnitte.' },
  { title: 'Betonung', syntax: '**Wichtig** · *Idee* · ~~gestrichen~~ · `Wert`', use: 'Hebe einzelne Wörter oder Änderungen hervor.' },
  { title: 'Listen', syntax: '1. Zug wählen\n2. Tickets buchen\n   - Hinfahrt\n   - Rückfahrt', use: 'Ordne Schritte und ergänze Unterpunkte.' },
  { title: 'Aufgabenliste', syntax: '- [x] Termin finden\n- [ ] Einladung senden', use: 'Für eine lokale Checkliste im Text. Nutze Magic für verknüpfte Aufgaben.' },
  { title: 'Links & Bilder', syntax: '[Nexus](https://nexusproject.dev)\n![Lageplan](https://example.test/plan.png)', use: 'Ersetze die Bildadresse durch deine eigene. Die Vorschau lädt keine Bilder.' },
  { title: 'Wikilinks', syntax: 'Siehe [[Reiseplanung]] für weitere Ideen.', use: 'Verweise auf eine andere Notiz mit ihrem Titel.' },
  { title: 'Zitat', syntax: '> Wir treffen uns am Haupteingang.', use: 'Halte eine wichtige Aussage im Wortlaut fest.' },
  { title: 'Codeblock', syntax: '```ts\nconst ziel = "Hamburg"\n```', use: 'Zeige mehrere Zeilen Code mit der passenden Sprache.' },
  { title: 'Tabelle (GFM)', syntax: '| Zug | Abfahrt |\n| --- | --- |\n| ICE | 09:20 |\n| RE | 09:45 |', use: 'Vergleiche einige Werte in kurzen Spalten.' },
  { title: 'Trennlinie', syntax: 'Vormittag\n\n---\n\nNachmittag', use: 'Trenne zwei Abschnitte optisch voneinander.' },
]

function template(title: string, detail: string, ...lines: string[]) {
  return { title, detail, code: ['# ' + title, '', ...lines].join('\n') }
}
export const templateNotes: Record<string, ReturnType<typeof template>> = {
  'notes-daily-focus': template('Tagesfokus', 'Lege fest, was heute gelingen soll.', '## Mein Ziel', '', '## Wichtigste Schritte', '- [ ] ', '- [ ] ', '- [ ] ', '', '## Was hat geholfen?'),
  'notes-meeting-brief': template('Besprechung', 'Von der Tagesordnung zu konkreten Absprachen.', '## Teilnehmende', '', '## Themen', '- ', '', '## Entscheidungen', '- ', '', '## Wer erledigt was bis wann?', '- [ ] '),
  'notes-project-brief': template('Projektauftrag', 'Halte Ziel, Umfang und Grenzen fest.', '## Ziel und Zielgruppe', '', '## Umfang', '', '## Ausgeschlossen', '', '## Meilensteine', '- [ ] ', '', '## Risiken'),
  'notes-release-notes': template('Versionshinweise', 'Erkläre die wichtigsten Änderungen.', '## Neu', '- ', '', '## Behoben', '- ', '', '## Umstieg', '', '## Bekannte Einschränkungen'),
  'tasks-sprint-board': template('Sprint', 'Sortiere die Arbeit für den nächsten Sprint.', '## Offen', '- [ ] ', '', '## In Arbeit', '- [ ] ', '', '## In Prüfung', '- [ ] ', '', '## Erledigt', '- [x] '),
  'tasks-bugfix-triage': template('Fehlerbericht', 'Erfasse Auswirkung und Schritte zur Reproduktion.', '## Gerät und Version', '', '## Auswirkung', '', '## Schritte', '1. ', '', '## Erwartet', '', '## Beobachtet', '', '- [ ] Korrektur geprüft'),
  'tasks-launch-checklist': template('Vor dem Start', 'Prüfe, was zur Veröffentlichung noch fehlt.', '- [ ] Anleitung prüfen', '- [ ] Installation testen', '- [ ] Downloads öffnen', '- [ ] Freigabe bestätigen'),
  'canvas-project-hub': template('Projektübersicht', 'Sammle die Inhalte für ein Projektboard.', '## Ziel', '', '## Material', '- [[Projektnotizen]]', '', '## Meilensteine', '- [ ] ', '', '## Entscheidungen'),
  'canvas-risk-matrix': template('Risiken', 'Ordne offene Risiken nach ihren Folgen.', '## Risiko', '', '**Eintrittswahrscheinlichkeit**', '', '**Auswirkung**', '', '## Gegenmaßnahme', '- [ ] '),
  'canvas-decision-flow': template('Entscheidung', 'Vergleiche zwei Wege und halte die Begründung fest.', '## Frage', '', '## Möglichkeit A', '', '## Möglichkeit B', '', '## Wahl und Begründung', '', '## Nächster Schritt'),
  'code-fetch-smoke': template('API-Prüfung', 'Dokumentiere einen kurzen Funktionstest.', '## Anfrage', '', '## Erwartete Antwort', '', '## Tatsächliche Antwort', '', '- [ ] Fehlerfall geprüft'),
  'code-ui-component-scratch': template('UI-Komponente', 'Plane die Zustände und Bedienung eines Elements.', '## Zweck', '', '## Eingabe und Ausgabe', '', '- [ ] Leerzustand', '- [ ] Laden', '- [ ] Fehler', '- [ ] Touch und Tastatur'),
  'code-release-script-checklist': template('Build prüfen', 'Verfolge die Schritte bis zum fertigen Paket.', '- [ ] Versionsnummer prüfen', '- [ ] Paket bauen', '- [ ] Dateinamen prüfen', '- [ ] Signatur bestätigen', '- [ ] Installation testen'),
  'flux-morning-triage': template('Morgenüberblick', 'Finde den ersten sinnvollen Schritt.', '## Überfällig', '- ', '', '## Heute fällig', '- ', '', '## Erste Aktion', '- [ ] '),
  'flux-release-ops': template('Freigabestatus', 'Sammle Belege für eine Freigabe.', '## Offene Probleme', '- ', '', '## Testberichte', '- ', '', '## Restrisiko', '', '## Entscheidung'),
  'flux-bottleneck-hunt': template('Engpässe', 'Finde wiederkehrende Hindernisse.', '## Was wartet worauf?', '', '## Häufigste Ursache', '', '## Nächster Versuch', '- [ ] ', '', '## Ergebnis'),
}
