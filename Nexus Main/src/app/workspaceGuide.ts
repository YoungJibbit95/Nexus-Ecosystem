import type { View } from "./mainViewRegistry";

type Guide = {
  label: string;
  title: string;
  intro: string;
  topics: [string, string][];
  keys?: [string, string][];
};

// One explanation per feature. The tour shows a short selection and the
// searchable handbook includes all topics and the full keyboard reference.
export const guides = {
  dashboard: {
    label: "Dashboard", title: "Was steht gerade an?",
    intro: "Das Dashboard bündelt offene Arbeit, den nächsten Termin und deine eigenen Widgets.",
    topics: [
      ["Ein Gedanke zwischendurch", "Mit Neue Notiz, Aufgabe, Erinnerung oder Termin öffnest du einen Entwurf. Du kannst ihn prüfen, speichern oder verwerfen."],
      ["Jetzt und als Nächstes", "Die erste Karte schlägt eine offene Aufgabe vor. Daneben siehst du geplante Zeiten. Über „Zeit planen“ kannst du einer Aufgabe einen freien Zeitraum zuweisen."],
      ["Aufmerksamkeit", "Hier stehen Einträge, die bald fällig oder blockiert sind. Flux zeigt die Gründe und weitere Filter."],
      ["Deine Widgets", "Mit „Widgets anpassen“ kannst du die Reihenfolge durch Ziehen ändern, die Breite wählen und ausgeblendete Widgets zurückholen. „Layout fertig“ beendet die Bearbeitung."],
      ["Verlauf und Schnellzugriff", "Statistiken und Graphen zeigen Veränderungen. Über die Notizen, Aktivitäten oder die Aufgabenübersicht kommst du direkt zu deiner Arbeit."],
    ],
  },
  calendar: {
    label: "Kalender", title: "Wann hast du Zeit?",
    intro: "Ein Termin hat einen festen Platz. Eine Aufgabe kann eine Frist haben, auch wenn du noch keine Arbeitszeit dafür gewählt hast.",
    topics: [
      ["Agenda und Tagesplan", "Wähle ein Datum und sieh dir Termine, Fokuszeiten und Erinnerungen gemeinsam an. Unter „Noch zu planen“ findest du Aufgaben ohne Zeitblock für diesen Tag."],
      ["Zeit planen", "Wähle eine Aufgabe, Beginn und Dauer. Der Zeitblock lässt die Fälligkeit unverändert. Prüfe bei Überschneidungen, ob du die Zeit verschieben möchtest."],
      ["Tag, Woche und Monat", "Die Pfeile wechseln den Zeitraum. „Heute“ bringt dich zurück. Mit den Filtern bestimmst du, welche Einträge sichtbar sind."],
      ["Schnelleintrag", "Wähle Aufgabe oder Erinnerung und ergänze Titel und Uhrzeit. Für einen festen Termin gibt es in der Agenda „Neuer Termin“."],
      ["Verfügbarkeit und Zeitzone", "Lege deine Arbeitszeiten fest. Ein leerer Kalender sagt allein noch nichts über deine freie Zeit aus. Kontrolliere die Zeitzone beim Planen."],
      ["Kalender importieren", "Prüfe die Vorschau deiner ICS-Datei vor der Übernahme. Serien, eigene Zeitzonen und Alarme werden nicht vollständig ausgewertet."],
    ],
  },
  notes: {
    label: "Notizen", title: "Was möchtest du festhalten?",
    intro: "Eine Notiz kann ein Satz, eine Sammlung verknüpfter Ideen oder ein ganzes Projekttagebuch sein.",
    topics: [
      ["Schreiben und lesen", "In der Bearbeitung schreibst du Markdown. „Geteilt“ zeigt daneben die Vorschau. „Ansicht“ wechselt den Modus. Über „Format“ kannst du markierten Text gestalten."],
      ["Nexus Magic", "Wähle „Magic“, suche etwa nach einer Checkliste und prüfe die Vorschau vor dem Einfügen. Im Handbuch findest du die passenden Markdown-Blöcke zum Kopieren."],
      ["Navigation und Verweise", "Mit [[Titel]] verweist du auf eine andere Notiz. Rückverweise zeigen, wer hierher verlinkt. Die Gliederung führt zu den Überschriften im Dokument."],
      ["Bibliothek", "Suche nach Titeln, filtere über Tags und sortiere nach Datum oder Name. Angeheftete Notizen bleiben schnell erreichbar."],
      ["Aufgaben und Erinnerungen", "Mit „Aufgabe aus Notiz“ übernimmst du den Kontext. Magic-Blöcke für Aufgaben und Erinnerungen können explizit mit einem Eintrag verknüpft werden."],
      ["Vorlagen und Export", "Die Tagesvorlage gibt dir einen Ausgangspunkt. Im Notizmenü kannst du den Inhalt kopieren, als Markdown exportieren oder in den Fokusmodus wechseln."],
      ["Speichern und korrigieren", "Der Status am unteren Rand zeigt den Stand. Mit Speichern, Rückgängig und Wiederholen kannst du den Entwurf kontrollieren. Schrift und Zeilenhöhe findest du in den Einstellungen."],
    ],
    keys: [["Strg + P", "Zu einer Notiz springen"], ["Strg + F", "Bibliothek durchsuchen"], ["Strg + 1 / 2 / 3", "Vorschau, geteilt oder bearbeiten"], ["Strg + B / I", "Fett oder kursiv"], ["Strg + S", "Speichern"], ["Strg + Z / Y", "Rückgängig oder wiederholen"]],
  },
  tasks: {
    label: "Aufgaben", title: "Was möchtest du erledigen?",
    intro: "Auf dem Board hat jede Aufgabe eine Karte. Du kannst eine kleine Liste führen oder Abhängigkeiten über mehrere Projekte verfolgen.",
    topics: [
      ["Status ändern", "Ziehe eine Karte von Offen zu In Arbeit oder Erledigt. Ein Klick öffnet Details wie Beschreibung, Priorität, Tags und Frist."],
      ["Teilaufgaben und Blockaden", "Teile große Aufgaben in einzelne Schritte auf. Ist eine andere Aufgabe Voraussetzung, verknüpfe sie als Abhängigkeit. Unter „Blocked“ findest du die wartenden Aufgaben."],
      ["Fokus und Filter", "Wechsle vom gesamten Board zu deinem Tag, bald fälligen oder wichtigen Einträgen. Die Suche und Filter grenzen die Liste weiter ein."],
      ["Mehrere Aufgaben", "Im Modus „Batch“ kannst du mehrere Karten auswählen und gemeinsam ändern. Prüfe vor dem Anwenden die Anzahl der ausgewählten Aufgaben."],
      ["Notizen und Kalender", "Verknüpfe eine Notiz als Quelle oder ergänze eigene Details. Über das Kalendersymbol planst du Zeit für die Aufgabe ein."],
    ],
    keys: [["N", "Neue Aufgabe"], ["1 – 5", "Board, Fokus, bald fällig, hohe Priorität, blockiert"], ["B / H", "Mehrfachauswahl oder erledigte Aufgaben umschalten"], ["T / E / G", "Schnelleinstieg für heute, Fokus oder Fehler"], ["Strg + F", "Aufgaben suchen"]],
  },
  reminders: {
    label: "Erinnerungen", title: "Woran willst du erinnert werden?",
    intro: "Eine Erinnerung meldet sich zu einem Zeitpunkt. Du kannst sie allein verwenden oder mit einer Aufgabe oder Notiz verbinden.",
    topics: [
      ["Zeitpunkt und Wiederholung", "Lege Datum und Uhrzeit fest. Für Routinen kannst du die Erinnerung täglich, wöchentlich oder monatlich wiederholen."],
      ["Später erinnern", "Schlummern verschiebt den nächsten Hinweis. Mit Erledigen schließt du die Erinnerung ab. Die Filter zeigen anstehende, bald fällige, überfällige und erledigte Einträge."],
      ["Benachrichtigungen", "Im Kontrollzentrum siehst du, ob Hinweise eingerichtet sind. Für Systemmeldungen benötigt Nexus die Freigabe auf diesem Gerät."],
      ["Kontext behalten", "Im Formular kannst du eine Aufgabe und eine Notiz verknüpfen. In den Notizen zur Erinnerung ist Platz für zusätzliche Details."],
    ],
  },
  files: {
    label: "Dateien", title: "Wo liegen deine Inhalte?",
    intro: "Dateien bündelt die Inhalte des geöffneten Arbeitsbereichs und zeigt bei verbundenen Ordnern auch die Dateien auf deinem Gerät.",
    topics: [
      ["Nexus-Inhalte", "Finde Notizen, Aufgaben, Erinnerungen, Code und Canvas über die Suche. Wähle einen Typ oder Ordner, um die Liste einzugrenzen. Ein Klick führt zum Inhalt."],
      ["Ordnerdateien", "Wähle einen Projektordner auf deinem Gerät. Über den Verzeichnisbaum kannst du Dateien ansehen und unterstützte Texte bearbeiten. Prüfe vor dem Speichern den Pfad."],
      ["Arbeitsbereich wechseln", "Über „Workspace wechseln“ öffnest du ein anderes Projekt. Der Name und der angezeigte Speicherort verraten dir, woran du gerade arbeitest."],
      ["Speicherort und Sicherung", "Bei einem verbundenen Ordner speichert Nexus Projektinhalte dort und hält eine lokale Kopie. Für eine unabhängige Sicherung nutze den Backup-Export in den Einstellungen."],
    ],
  },
  canvas: {
    label: "Canvas", title: "Wie hängen deine Ideen zusammen?",
    intro: "Auf der freien Fläche kannst du kurze Gedanken, ganze Notizen und laufende Aufgaben nebeneinanderlegen und verbinden.",
    topics: [
      ["Karten einfügen", "Wähle eine Karte in der Werkzeugleiste. Unter „Alle“ findest du auch Bilder, Code, Ziele, Entscheidungen, Meilensteine und Risiken. „Magic“ stellt dir auf Wunsch eine Struktur zusammen."],
      ["Inspector und Stift", "Klicke auf eine Karte oder ihren Stift. Im Inspector änderst du Titel und Inhalt direkt. Status, Priorität, Zuständigkeit und Tags helfen bei der Planung."],
      ["Quelle oder eigener Inhalt", "Du kannst eine Notiz, Aufgabe, Erinnerung oder Code-Datei verknüpfen. Die Karte zeigt die Quelle. Den eigenen Text siehst du wieder, wenn du die Verknüpfung löst."],
      ["Größe und Farbe", "Die automatische Größe richtet sich nach dem Inhalt. Ziehe an einer Ecke für feste Maße oder aktiviere im Inspector wieder „Größe an Inhalt anpassen“."],
      ["Zoomen und verschieben", "Ziehe auf der freien Fläche. Mit Strg und Mausrad zoomst du am Zeiger. Bei 100 % siehst du Details, bei 55 % eine Zusammenfassung und bei 25 % die Namen. Die Minikarte hilft bei der Orientierung."],
      ["Verbindungen", "Starte eine Verbindung über das Kettensymbol der ersten Karte und wähle das Ziel. Mit Esc brichst du das Verbinden ab. Die Linien machen zum Beispiel Abhängigkeiten sichtbar."],
      ["Layout und Suche", "Die Suche findet Karten. In der Projektübersicht kannst du filtern und mehrere Karten auswählen. Mindmap, Zeitachse und Board ordnen deine Karten neu an. Mit Rückgängig kannst du Änderungen zurücknehmen."],
      ["Bibliothek und Export", "Wechsle in der Bibliothek zwischen deinen Canvas. Der Export in der Zoomleiste schreibt eine Kopie für die Weitergabe. Prüfe die enthaltenen Texte vor dem Teilen."],
    ],
    keys: [["F", "Auswahl fokussieren oder alles einpassen"], ["+ / −", "Zoomen"], ["Strg + 0", "Ansicht zurücksetzen"], ["Strg + P", "Karten suchen"], ["Strg + M", "Magic öffnen"], ["P / G", "Projektübersicht oder Raster wechseln"], ["1 / 2 / 3", "Mindmap, Zeitachse oder Board anwenden"], ["Strg + Z / Y", "Rückgängig oder wiederholen"], ["Entf", "Ausgewählte Karte löschen"]],
  },
  flux: {
    label: "Flux", title: "Was braucht Aufmerksamkeit?",
    intro: "Flux sammelt Hinweise aus Aufgaben, Erinnerungen und Planung. Bei jedem Eintrag steht, warum er hier erscheint.",
    topics: [
      ["Gründe verstehen", "„Blockiert“ weist auf eine offene Voraussetzung hin. Eine hohe Priorität oder ein fehlender Zeitblock können ebenfalls erklären, warum etwas erscheint."],
      ["Liste eingrenzen", "Suche nach Titel oder Grund. Ansicht, Quelle und Reihenfolge lassen sich kombinieren. „Handlungsfähig“ grenzt die Auswahl auf Einträge ein, die du jetzt angehen kannst."],
      ["Vom Hinweis zur Quelle", "„Öffnen“ bringt dich zum Eintrag. Über „Zeit planen“ wählst du einen Zeitraum. Verknüpfte Notizen und Canvas geben dir den Zusammenhang."],
    ],
  },
  code: {
    label: "Code", title: "Ein früheres Beispiel wiederfinden",
    intro: "Das Code-Archiv in Nexus Main bewahrt vorhandene Quelltexte und ihre Ordnerstruktur.",
    topics: [
      ["Datei lesen", "Suche nach einem Dateinamen und wähle das Ergebnis, um den Quelltext zu lesen. Für die Bearbeitung kannst du die Datei in einem Editor wie Nexus Code öffnen."],
      ["Archiv exportieren", "Lade eine einzelne Datei herunter oder exportiere das Archiv mit Ordnerdaten. Im Archiv selbst werden keine Programme gestartet."],
    ],
  },
  settings: {
    label: "Einstellungen", title: "Wie fühlt sich dein Arbeitsplatz an?",
    intro: "Probiere Farben, Schrift, Bewegung und Abstände unabhängig voneinander aus. Die Wirkung siehst du direkt in Nexus.",
    topics: [
      ["Darstellung und Lesbarkeit", "Wähle ein Theme oder stelle Akzentfarben, Schrift und Hell- oder Dunkelmodus ein. „Theme speichern“ hält deine Kombination fest. JSON überträgt das Design auf ein anderes Gerät."],
      ["Barrierefreiheit und Bewegung", "Passe Kontrast, Text und Animationen an. Reduzierte Bewegung ist besonders hilfreich, wenn dich Übergänge ablenken."],
      ["Fenster und Hintergrund", "Wähle Glasstil, Hintergrund und Sichtbarkeit. Unter Details findest du weitere Regler für Blur und Glow. Der Leistungscheck ist eine Schätzung."],
      ["Layout", "Lege Position und Breite der Seitenleiste fest. Für die Werkzeugleiste kannst du zwischen kompakter Insel, voller Breite und Spotlight wählen. Die Dichte verändert die Abstände."],
      ["Editor und Notizen", "Hier bestimmst du Schriftgröße und Zeilenhöhe deiner Notizen. Prüfe die Einstellungen zum Speichern und die Darstellung des Editors."],
      ["Backup und Wiederherstellung", "Unter „Sichern und Zurücksetzen“ kannst du eine lokale Sicherung anlegen oder exportieren. Prüfe beim Import die Vorschau, bevor du Daten ersetzt. Ein Theme-Export enthält keine Arbeitsinhalte."],
      ["Planen mit ChatGPT oder Codex", "Wähle die Inhalte, die du als Kontext weitergeben möchtest. Unter „Entwurf prüfen“ siehst du die geplanten Änderungen für den gewählten Arbeitsbereich, bevor du sie übernimmst."],
      ["Wartung", "Starte den Rundgang erneut, lösche bei Bedarf die Spotlight-Historie oder setze einzelne Einstellungen zurück. Lies vor dem Zurücksetzen, welche Daten betroffen sind."],
    ],
  },
  info: {
    label: "Handbuch", title: "Ein Beispiel zum Mitnehmen",
    intro: "Die Suche findet Bedienhilfen, Tastenkürzel und kopierbare Beispiele für deine Notizen.",
    topics: [
      ["Markdown ausprobieren", "Wähle im Handbuch „Markdown“ oder „Nexus Magic“. Kopiere ein Beispiel, füge es in die Bearbeitung einer Notiz ein und wechsle zur Vorschau."],
      ["Vorlagen anpassen", "Unter „Vorlagen“ findest du größere Beispiele für verschiedene Projekte. Kopiere eine Vorlage und ersetze die Beispieltexte durch eigene Inhalte."],
      ["Rundgang", "Du kannst jederzeit ein einzelnes Thema im Rundgang ansehen. Nur dein Lesestand bleibt auf diesem Gerät gespeichert."],
    ],
    keys: [["/", "Im Handbuch suchen"], ["Esc", "Suchtext löschen"]],
  },
} satisfies Partial<Record<View, Guide>>;

export type GuideId = keyof typeof guides;
export const guideIds = Object.keys(guides) as GuideId[];
export const guideFor = (id: GuideId): Guide => guides[id];
