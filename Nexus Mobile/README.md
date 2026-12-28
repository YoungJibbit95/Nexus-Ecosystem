# Nexus Mobile

[![Platform](https://img.shields.io/badge/platform-android%20%2F%20ios-16a34a)](./README.md)
[![Framework](https://img.shields.io/badge/stack-capacitor%20%2B%20react-111827)](./README.md)
[![Runtime](https://img.shields.io/badge/runtime-@nexus%2Fcore-14b8a6)](../packages/nexus-core/README.md)

Nexus Mobile ist die mobile Workspace-App im Nexus Ecosystem.
Sie bildet die Main-Workflows mobil ab, mit eigener Navigation und mobile-spezifischer Runtime-Steuerung.

## Nutzung

Nutze die für dein Gerät sichtbare Navigation für Dashboard, Notes, Tasks/Reminders, Canvas und Files. Native Funktionen und Navigation unterscheiden sich von Desktop; vollständige Parität ist nicht zugesagt. Der [User Guide](../docs/USER_GUIDE.md) beschreibt die Bedienung, der [Developer Guide](../docs/DEVELOPER_GUIDE.md) die Entwicklung.

**Code ist ein Archiv:** Suche vorhandene Code-Dateien nach Namen, lies den Quelltext und lade einzelne Dateien oder Code- und Ordnerdaten als JSON herunter. Der Export löscht die bestehenden Daten nicht; Code-Daten bleiben auch in unterstützten Workspace-Snapshots erhalten. Das Archiv bearbeitet oder startet keine Programme. Archiv-JSON ist kein automatischer Projektimport in Nexus Code.

Editing belongs in the separate desktop Nexus Code app: CodeMirror, local files and a simple stdio runner. The quoted absolute Windows-path regression is corrected and covered by actual IPC probes. PTY, connected debugging and executable marketplace support remain unqualified; language servers and GitHub need external prerequisites. The desktop app requires a validated compatible account.

## View Overview

### Manual agenda and workspace transfer

Open **Agenda** (`calendar`) to choose a day and IANA timezone, capture a task or fixed event, and explicitly schedule or move a work block. Planning preserves the task deadline. Unknown duration must be entered; unknown coverage and overlaps stay visible and require explicit consent. Dashboard and Flux use the same task, commitment and reminder projection as Main.

Shell and Dashboard capture open shared unsaved forms. Confirm to save; a cancelled form creates nothing. Note/Canvas promotion retains its source and reuses the canonical task on repetition. Broken context links stay visible for explicit repair.

The ICS preview preserves original text and unsupported recurrence/exception/alarm/timezone semantics as raw provenance. It does not execute a recurrence or turn an event into a reminder series. Complete workspace exports/backups use Runtime V2 for planning and portable reminder occurrence state; local native notification IDs are not transferred. The separate legacy V1 downgrade reports omitted planning/history. No automatic migration or native device-delivery acceptance follows from these browser workflows.

Cerebri production assistance remains disabled; manual Agenda works independently. See the [User Guide](../docs/USER_GUIDE.md#manual-agenda-and-capture), [Developer Guide](../docs/DEVELOPER_GUIDE.md#planning-and-workspace-contracts) and [shared planning contract](../packages/nexus-core/src/planning/README.md).

| View | Purpose | Highlights |
| --- | --- | --- |
| `dashboard` | mobile workspace center | Today context, quick capture, workspace confidence |
| `calendar` | local manual Agenda | day selection, distinct deadlines/events/blocks, explicit schedule/move and ICS preview |
| `notes` | markdown workflow | editor/preview, templates, linking helpers |
| `tasks` | planning execution | kanban + focus workflows on touch surfaces |
| `reminders` | schedule control | native reminder service integration + fallback states |
| `canvas` | visual planning | mobile board interactions, templates, inspector flows |
| `files` | workspace handoff | runtime snapshot import/export + workspace controls |
| `code` | compatibility archive | read/search/export existing code files; no embedded editing or execution |
| `devtools` | local diagnostics | performance and development helpers |
| `settings` | personalization/system | appearance and runtime controls |
| `info` | in-app docs | architecture, diagnostics, guides |

## Navigation auf dem Smartphone

Öffne über **Mehr** alle verfügbaren Bereiche und passe die Leiste an. Auf dem Smartphone bleiben „Heute“ und bis zu drei Favoriten direkt erreichbar. Tippe auf **Heute** im Seitenkopf oder auf **Mehr → Workspace**, um den lokalen Arbeitsbereich zu wechseln. Alle bisher lokal gespeicherten Inhalte bleiben unter „Auf diesem Gerät“ erreichbar. Beim Wechsel werden gespeicherte Änderungen gesichert und die App neu geladen. Schließe offene Formulare vorher ab.

Die Lupe öffnet **Spotlight**. Suche nach Inhalten und Bereichen, hefte Aktionen an oder beginne mit `notiz:`, `aufgabe:`, `rem:`, `termin:` oder `canvas:`. Mit `>` bereitest du einen Befehl für das Nexus-Terminal vor. Die Eingabe wird dort vor der Ausführung angezeigt. Das Terminal bietet auch Verlauf, Suche und Makros. Über **Hilfe** kannst du die Tour erneut starten.

### Nexus-Konto

Melde dich beim Start mit deinem Nexus-Konto an oder wähle **Lokal fortfahren**. Unter **Einstellungen → Nexus-Konto** kannst du dich auch später anmelden, den Kontostatus sehen und dich abmelden. Die Anmeldung verbindet die aktuelle App-Sitzung mit Nexus Cloud. Die lokalen Workspaces bleiben auf diesem Gerät erreichbar.

### Kalender und Erinnerungen unter iOS

Unter **Einstellungen → Apple Kalender & Erinnerungen** lässt sich jedes Ziel für den aktuellen Workspace separat aktivieren. Vorhandene Inhalte werden nur auf Wunsch übertragen. Nexus aktualisiert seine eigenen Einträge in den Apple-Standardzielen. Änderungen laufen von Nexus zu Apple. Beim Löschen in Nexus oder Ausschalten der Freigabe bleiben exportierte Einträge in Apple erhalten.

- Aufgaben mit Zeitblöcken erhalten im Kalender die Blockzeiten. Sonst gilt die Fälligkeit, bei reinen Datumsangaben ganztägig. Aufgaben ohne Zeit lassen sich in die Erinnerungs-App übertragen.
- Eine Nexus-Erinnerung belegt im Kalender 15 Minuten. Wiederholungen verwenden die Nexus-Zeitbasis in UTC. Bei mehrfach aktivierten Hinweisen können mehrere Apps benachrichtigen.
- Manuelle Termine werden berücksichtigt. Importierte ICS-Termine und die Beispielaufgaben der Startansicht werden übersprungen.
- Wenn ein Apple-Eintrag verschoben wurde oder die Zuordnung fehlt, prüfe die Meldung in den Einstellungen. Nexus überschreibt keine fremden Einträge.

### ChatGPT Dots

Öffne das Funkensymbol, formuliere einen Auftrag und wähle bis zu acht Inhalte aus. Notiztexte, Unteraufgaben und Kartentitel sind optional. Prüfe den vollständigen Entwurf vor der Übergabe. Kopiere ihn in [deinen Dot-Chat](https://chatgpt.com/dots) oder nutze das Teilen-Menü, sofern verfügbar.

Für Mailentwürfe hinterlegst du unter **Einstellungen → ChatGPT Dots** die Dotmail-Adresse für diesen Workspace. Sende den Entwurf manuell aus dem mit ChatGPT verbundenen Konto. Die Adresse bleibt auf dem Gerät. Bei langen Aufträgen nutze die Kopierfunktion. [Kontakt zu deinem Dot einrichten](https://learn.chatgpt.com/docs/dots/channels).

Im Reiter **Antwort** kannst du eine Antwort einfügen, prüfen und als Notiz speichern oder als Aufgabe mit Zeit und optionaler Erinnerung vorbereiten. Nexus liest keine Nachrichten aus deinem ChatGPT-Konto. Die Entwürfe bestehen nur im offenen Dialog.

Unterstützt der Browser WebMCP, kannst du die aktuelle Vorschau drei Minuten lang über das Lesewerkzeug `read_nexus_request` freigeben. Die Freigabe gilt für kompatible Browserassistenten in diesem Tab. Sie endet beim Bearbeiten, Verlassen der Vorschau oder manuell. Sie erteilt keinen Zugriff auf die übrigen App-Daten. [OpenAI beschreibt den Browserablauf](https://developers.openai.com/blog/webmcp-with-dots).

#### Vom Dot in den iPhone-Eingang

1. Installiere auf demselben iPhone im Profil des Dots unter **Customize → Plugins** das [Plugin Apple Reminders](https://learn.chatgpt.com/docs/dots/computers-and-apps), sofern es für dein Konto verfügbar ist.
2. Wähle in Nexus Mobile **Einstellungen → ChatGPT Dots → Eingang einrichten**. Erlaube den Zugriff auf Apple Erinnerungen. Der Eingang ist eine eigene Liste für diesen lokalen Workspace. Halte sie privat. Auch andere Personen mit Schreibzugriff auf diese Liste könnten Einträge erzeugen.
3. Verwende den Listennamen, den Nexus anzeigt. Beispiel für den [Anruf oder Chat](https://learn.chatgpt.com/docs/dots/channels) mit deinem Dot „Lege morgen um neun in Apple Erinnerungen in der Liste Nexus Eingang einen Eintrag mit dem Titel Rückruf an.“ Falls sich die Liste im Dot nicht auswählen lässt, verschiebe den Eintrag in Apple Erinnerungen selbst.
4. Öffne den Workspace oder tippe auf **Jetzt prüfen**. Ein Titel wie `Notiz: Projektidee` übernimmt den Notiztext, `Aufgabe: Unterlagen holen` erstellt eine Aufgabe. Ohne Präfix entstehen bei einer Uhrzeit Erinnerungen, sonst Aufgaben. Eine explizite `Erinnerung:` braucht eine Uhrzeit.

Nexus übernimmt offene Einzeltermine dieser Liste einmalig. Die Apple-Originale bleiben erhalten und spätere Änderungen werden nicht übernommen. Wiederholungen werden übersprungen. Doppelte Hinweise sind möglich. **Trennen** stoppt die Übernahme. Der Apple-Export und der Eingang lassen sich unabhängig schalten.

#### Pläne aus Nexus Planning

Wenn dein Dot den Plan selbst entwerfen soll, aktiviere unter **Auftrag** die Option **Nexus-Plan anfordern**. Die Vorschau enthält eine Vorlage und deine Zeitzone.

Öffne **Mehr → Dots → Plan** und wähle eine lokale `.nexus-plan.json` aus Nexus Planning oder füge den JSON-Text ein. Entwürfe der Version 1 bis 4 MiB unterstützen Notizen, Aufgaben, Erinnerungen, Termine, Zeitblöcke und Canvas. Prüfe Ziel, Verknüpfungen und Konflikte in der Vorschau. Erst nach Bestätigung legt Nexus neue Einträge an. Die App übernimmt keine direkten Befehle aus dem Chat. Sie öffnet weder eine Verbindung zum Desktop-Workspace noch einen Fernzugriff auf dein Gerät.

Main shell modules:

- `src/app/MobileShellLayout.tsx`
- `src/app/mobileViewHost.tsx`
- `src/app/mobileAppConfig.ts`

## Developer reference: Render + Motion

Nexus Mobile uses the same core runtime principles as Main:

- shared render pipeline and effect budget model
- shared motion capability/degradation contracts
- low-power, reduced-motion, lag-aware fallbacks
- shared diagnostics foundation for parity checks

## Development

### Auf dem MacBook testen

Mit Node.js 24, Xcode 26 oder neuer, CocoaPods und einem eingerichteten iPhone-Simulator genügt im Ordner `Nexus Mobile` der Befehl `npm run ios:simulator`. Er installiert bei Bedarf die Abhängigkeiten, baut die App und öffnet sie im Simulator. Die [Einrichtung und Fehlerhilfe](./SETUP.md#auf-dem-macbook-im-iphone-simulator-starten) beschreibt den ersten Start.

### Weitere Entwicklungsbefehle

```bash
npm ci --prefix ../packages/nexus-core
npm ci
npm run dev:web
npm run cap:android
npm run cap:ios
```

## Build

```bash
npm run build
npm run cap:build:android
npm run cap:build:ios
```

## Script Reference

- `npm run dev`
- `npm run dev:web`
- `npm run dev:android`
- `npm run dev:ios`
- `npm run build`
- `npm run preview`
- `npm run cap:sync`
- `npm run cap:android`
- `npm run cap:ios`
- `npm run cap:build:android`
- `npm run cap:build:ios`
- `npm run ios:simulator`

## Important Paths

- `src/App.tsx`
- `src/render/renderRuntime.ts`
- `src/render/useRenderSurfaceBudget.ts`
- `src/render/useSurfaceMotionRuntime.ts`
- `src/lib/mobileReminderService.ts`
- `src/views/DashboardView.tsx`
- `src/views/CanvasView.tsx`
- `src/views/InfoView.tsx`
- `src/views/RenderDiagnosticsView.tsx` (dev only)
- `android/`
- `ios/`

## Environment

Client-side environment values are public configuration, not secrets.

Most Nexus Mobile development should work without production cloud credentials. Use local `.env.local` values only for non-secret public development hints; keep Nexus Cloud credentials, backend routes, signing material and deployment details outside this repository.

See `../docs/ENVIRONMENT.md`.

## Notes

- `npm run dev` defaults to Android Capacitor flow.
- Use `npm run dev:web` for browser-only iteration.
- Native reminder scheduling is preferred; fallback remains available.
- Without Nexus Cloud configuration, local-first workflows stay available and cloud-backed account features may be unavailable.
