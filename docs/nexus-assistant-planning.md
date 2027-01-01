# Planen mit ChatGPT und Codex

In Nexus Main findest du unter **Einstellungen → Sichern und Zurücksetzen → Planen mit ChatGPT oder Codex** die Vorlage, den Kontext-Export und den Entwurfsimport.

## Plan in ChatGPT erstellen

1. Wähle **ChatGPT-Vorlage kopieren**. Füge die Vorlage in einen Chat ein und beschreibe den gewünschten Plan.
2. Wenn ChatGPT vorhandene Nexus-Daten berücksichtigen soll, öffne **Kontext auswählen**, markiere die passenden Einträge und hänge die exportierte JSON-Datei an. Die Auswahl enthält die Inhalte der markierten Einträge und bildet den Kalender nur teilweise ab.
3. Lade die erstellte `.nexus-plan.json` in Nexus. Wähle die Bibliothek oder einen Workspace als Ziel, prüfe die Vorschau und bestätige die Übernahme. Kalendertermine und Arbeitsblöcke erscheinen in der gemeinsamen Agenda.

Beispielauftrag für ChatGPT oder Codex

> Plane die nächste einwöchige Website-Überarbeitung für Europe/Berlin. Erstelle eine Briefing-Notiz mit Notes-Magic-Checkliste, Aufgaben mit Abhängigkeiten, ein Canvas mit Meilensteinen und eine Erinnerung zum Review. Der Kick-off ist am Montag von 10 bis 10:30 Uhr. Lass andere Arbeitszeiten offen, bis ich dir einen Kalenderzeitraum gebe.

## Mit Codex in der laufenden App arbeiten

Starte die aktualisierte Nexus Main Desktop-App. Für einen einzigen Workspace öffne **Dateien → Agent verbinden**. Um Codex selbstständig Workspaces anlegen und öffnen zu lassen, wähle auf dem Startbildschirm **Agenten-Ordner freigeben**. Gib dafür einen eigenen Projektordner frei. Solange die Freigabe aktiv ist, können lokale Programme unter deinem Benutzerkonto das Ziel lesen und bearbeiten. **Agent trennen** beendet den Zugriff. Bei einem manuellen Workspace-Wechsel ist eine neue Freigabe erforderlich.

> $nexus-planning Erstelle im freigegebenen Ordner den Workspace Atlas und öffne ihn. Lies dieses Repository. Lege unter Entwicklung/Planung eine Übersicht und einen Entwicklungsplan mit verknüpften Aufgaben an. Zeige mir anschließend die Übersicht.

> $nexus-planning Aktualisiere die Übersicht im offenen Workspace anhand meiner letzten Änderungen. Lass die aktuelle Ansicht geöffnet.

Prüfe mit `node tools/nexus-desktop-client.mjs status`, ob die lokale Sitzung das richtige Projekt erreicht. Bei Erfolg müssen Workspace-ID und Name zum Auftrag passen. Eine Cloud-Freigabe ersetzt die lokale Verbindung nicht.

| JSON-Feld `reason` | Nächster Schritt |
| --- | --- |
| `local_session_missing` | Für `status` und das offene Projekt unter **Dateien → Agent verbinden** den lokalen Zugriff freigeben. |
| `local_session_invalid` | Die lokale Sitzung neu verbinden. |
| `local_session_unreadable` | Den lokalen Dateizugriff des Benutzerkontos prüfen. |
| `local_session_unreachable` | Die Sitzung ist eingetragen, antwortet aber schon beim Verbindungsaufbau nicht. Nexus Main prüfen und bei Bedarf neu verbinden. |
| `local_response_missing` | Die Verbindung kam zustande. Vor einer Wiederholung den Speicherstand prüfen, da der Auftrag bereits ausgeführt sein kann. |

Wenn eine neue Freigabe nötig ist, gibt `scope` den benötigten Umfang an. Für den vorhandenen Workspace genügt `workspace`. Nur für `workspaces`, `create`, `open` und `home` wird `folder` mit **Agenten-Ordner freigeben** in der Workspace-Auswahl empfohlen. Eine fehlende Sitzung allein sagt weder etwas über den App-Start noch über den Cloud-Status aus.

Das Plugin verwendet Node.js und die [lokale Desktop-Verbindung](../.agents/skills/nexus-planning/references/desktop.md). Sie ist auf Windows eine Named Pipe und auf macOS und Linux ein Unix-Socket. Die App prüft die Workspace-ID und bei Bearbeitungen auch die Eintragsrevision. Die Vorschau für neue Pläne ist an Ziel, Entwurf, Ordner und Planungshinweise gebunden. Die Verbindung endet mit der App. Die Anbindung von Mobile, Dot oder einer Cloud erfordert eine eigene authentifizierte Verbindung und ist noch offen.

### Ordner und eigene Dateiformate

Unter **Dateien → Projektbaum** kannst du Ordner und Unterordner anlegen, Dokumente öffnen und verschieben. Neue Ordner-Workspaces speichern die Dateien in **Nexus Files**. Wähle bei vorhandenen Workspaces **Nexus Files aktivieren**. Notizen sind Markdown. Aufgaben, Erinnerungen, Canvas, Termine und Arbeitsblöcke sind eingerückte JSON-Dateien mit den Endungen `.nxtask`, `.nxreminder`, `.nxcanvas`, `.nxevent` und `.nxblock`. Das Feld `data` enthält die bearbeitbaren Eigenschaften. `format`, `version`, `id` und ggf. `context` sind von Nexus verwaltet. Verknüpfungen, Notizmetadaten und der vollständige Workspace bleiben in der Runtime erhalten.

Live-Änderungen aus dem Plugin werden direkt in der App gespeichert. Änderungen aus einem externen Editor liest **Dateien abgleichen** aus den bereits verwalteten Dateien ein. Dateien nur über Nexus verschieben. Neue lose Dateien werden nicht automatisch importiert, gelöschte Einträge entfernen keine Dateien. Den versteckten Dateiindex und die Runtime unverändert lassen. Bei einem Konflikt beide Fassungen prüfen. Die bisherige Exportfunktion in **Ordnerdateien** erzeugt weiterhin unabhängige Kopien.

## Plan als Datei mit Codex erstellen

Öffne `Nexus-Ecosystem` in Codex und verwende `$nexus-planning`. Du kannst dieselbe Kontextdatei mitgeben. Der Skill erstellt und validiert die Entwurfsdatei. Öffne sie anschließend in der Nexus-Vorschau.

## Nexus in Codex prüfen

> $nexus-planning Suche im angegebenen Workspace nach offenen Review-Aufgaben und prüfe meinen Entwurf in der Live-Vorschau auf Überschneidungen. Lass das Original unverändert.

Das Plugin kann die gespeicherte Runtime eines Ordner-Workspace lesen, gezielt durchsuchen und Änderungen der ausgewählten Übersicht verfolgen. Die Playwright-Sitzung verwendet eine Momentaufnahme im echten Nexus-Main-Renderer. Sie läuft in einem eigenen Browserprofil mit einem virtuellen Ordner. Ein Probeimport bleibt dort. Der ursprüngliche Desktop-Workspace und ungespeicherte Eingaben bleiben unberührt.

Vom Stamm von `Nexus-Ecosystem` aus funktionieren zum Beispiel diese Aufrufe mit passenden lokalen Pfaden.

```powershell
$nx = ".agents/skills/nexus-planning/scripts/nexus.mjs"
node $nx inspect "D:/Projekte/Website" --section tasks --query Review
node $nx watch "D:/Projekte/Website" --section tasks --seconds 60
node $nx live --workspace "D:/Projekte/Website" --draft "entwurf.nexus-plan.json"
node $nx session --workspace "D:/Projekte/Website" --headed
```

In einer Sitzung können mehrere Befehle nacheinander laufen, etwa `{"action":"view","view":"calendar"}` und `{"action":"close"}`. Mit `--build "Nexus Main/dist"` lässt sich ein bekannter, aktueller Build wiederverwenden. Für Voraussetzungen, Suchfilter, Screenshots und Export in einen neuen Ordner siehe [Live-Anleitung](../.agents/skills/nexus-planning/references/live.md).

## Schema und Entwurf prüfen

Die folgenden Befehle laufen vom Checkout-Stamm mit den vorhandenen Nexus-Core-Entwicklungsabhängigkeiten. Der erste gibt das Schema samt aktuellen Notes-Magic-Vorlagen aus. Der zweite prüft Struktur, Referenzen, Datum und Zeitzone. Überschneidungen mit der aktuellen Agenda werden in Nexus geprüft.

```powershell
node --import ./packages/nexus-core/node_modules/tsx/dist/esm/index.mjs ./tools/nexus-assistant-planning.mjs instructions
node --import ./packages/nexus-core/node_modules/tsx/dist/esm/index.mjs ./tools/nexus-assistant-planning.mjs validate "Pfad/zum/entwurf.nexus-plan.json"
```

## ChatGPT-Plugin für einen Workspace paketieren

Der Paketgenerator verwendet den [lokalen Skill](../.agents/skills/nexus-planning/SKILL.md) samt Runtime-Anleitung und Skripten. Er gleicht die gespeicherte Entwurfsreferenz mit der Ausgabe von `instructions` ab. Halte die Referenz bei Schemaänderungen aktuell. Die Tests verwenden neu angelegte Testdaten. Für den Playwright-Test setze `NEXUS_LIVE_TEST` wie unten gezeigt.

```powershell
$env:NEXUS_LIVE_TEST = "1"
node --test ./tools/nexus-planning-plugin.test.mjs
python ./tools/package-nexus-planning-plugin.py "Pfad/zum/nexus-planning.zip"
```

Wenn dein ChatGPT-Workspace Plugin-Uploads erlaubt, kann ein berechtigter Workspace-Admin das ZIP über **Admin Console → Plugins → Add → Upload plugin** hinzufügen. Die Vorlage aus Nexus ist auch ohne Plugin verwendbar. [OpenAI-Anleitung zum Plugin-Upload](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)

## Einträge und Verknüpfungen

| Bereich | Was der Entwurf anlegen kann |
| --- | --- |
| Notizen | Markdown, Tags und Vorlagen aus dem Notes-Magic-Registry. `noteKey` bei einer Aufgabe oder Erinnerung erzeugt den passenden interaktiven Link in der Notiz. |
| Aufgaben | Titel, Beschreibung, Status, Priorität, Frist, Aufwand, Tags, Abhängigkeiten und Unteraufgaben. |
| Erinnerungen | Zeitpunkt, Nachricht, Wiederholung, Notiz- und Aufgabenbezug. Nexus verwendet für Serien einen UTC-Rhythmus. |
| Kalender | Feste Termine einschließlich ganztägiger Einträge mit exklusivem Ende. Arbeitsblöcke reservieren Zeit für offene Aufgaben im selben Entwurf. |
| Canvas | Boards mit Projekt-, Ziel-, Meilenstein-, Entscheidungs- und Risikoknoten sowie Text, Markdown, Checklisten, Notiz-, Aufgaben- und Erinnerungslinks. Kanten können beschriftet werden. |

Der Austausch läuft über Dateien und legt neue Einträge an. Die Vorschau zeigt Kalenderüberschneidungen, fehlende Kalenderabdeckung und bereits fällige Erinnerungen. Die Übernahme speichert das Paket gemeinsam mit der Importquittung. Dieselbe Datei lässt sich danach als bereits übernommen erkennen.
