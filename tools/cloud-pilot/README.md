# Nexus · Lokaler Eingang für Main und Mobile

Dieses Labor verbindet das Postfach aus NexusAPI mit den Speicherbefehlen und der Wiederherstellung von Nexus Main und Nexus Mobile. Die zwei Oberflächen laufen im Browser, isoliert von den normalen Apps. Der Code wird weder von den normalen App-Einstiegspunkten noch von der Control Plane gestartet.

## Ausprobieren

Verwende die bestehenden Verzeichnisse NexusAPI und Nexus-Ecosystem nebeneinander sowie Node.js und die installierten Entwicklungsabhängigkeiten von Main und Mobile. Getestet mit Node 26.3.1. Starte den Test in Nexus-Ecosystem.

```sh
node tools/cloud-pilot/start.mjs
```

1. Den ersten ausgegebenen Link **Testauftrag** in einem frischen privaten Fenster öffnen. Nur erfundene Testdaten eingeben. Auf dem Rechner laufende Prozesse können den lokalen Testdienst erreichen.
2. **Main und Mobile getrennt** wählen. Eine Notiz und eine Erinnerung anlegen. Die Zeit bezieht sich auf die angezeigte lokale Zone. Bei der Zeitumstellung werden übersprungene Minuten zurückgewiesen und doppelte Minuten zur Auswahl angeboten.
3. **Main öffnen** und **Mobile öffnen** jeweils im selben privaten Browserprofil nutzen. Jeder Eingang hat genau ein Testprofil und einen schreibenden Tab. Beim Zurückkehren oder über „Aktualisieren“ erscheinen neue Entwürfe. Der Speicher ändert sich erst mit „Lokal speichern“.
4. Eine Erinnerung in Mobile speichern und in Main ablehnen. Die Notiz in beiden speichern. In „Lokal gespeichert“ die Ergebnisse kontrollieren und die Seiten neu laden. Im Testauftrag mit „Aktualisieren“ die Entscheidungen abgleichen.
5. Mit Strg+C beenden und alle privaten Fenster schließen. Die Sitzungen sind getrennt. Das Postfach im RAM endet beim Stoppen des Servers, Testdaten im Browser folgen der Lebensdauer des Profils. Ein Neustart erzeugt neue Ports und eine neue Sitzung.

Einzelne Aufträge umfassen Titel bis 140 Zeichen und Inhalt bis 4.000 Zeichen. Es gibt maximal 100 unterschiedliche Aufträge je Lauf. Bei unklarer Rückmeldung denselben Auftrag mit demselben Schlüssel wiederholen. Der Server verwirft den Text nach der letzten Entscheidung. Der lokale Speicher behält bestätigte Einträge und deren Quittungen.

## Für lokale MCP-Clients und nexus-planning

Ein Stdio-Client startet einen eigenen Lauf. Der Befehl ist `node`, seine Argumente sind der **absolute Pfad** zu `tools/cloud-pilot/start.mjs` im vorhandenen Checkout und `--stdio`. Die URLs erscheinen in stderr des Kindprozesses. Nur diese URLs gehören zum Postfach dieses Clients. Keine Ports weiterleiten, keine Zugangsdaten eintragen und keinen Cloud-Workspace damit verbinden.

| Werkzeug | Eingaben | Ergebnis |
| --- | --- | --- |
| `propose_note` | `key, target, title, content` | Auftrags-ID und Status pro Ziel |
| `propose_reminder` | `key, target, title, msg, datetime` | Auftrag mit einmaliger Erinnerung und absolutem Zeitpunkt |
| `delivery_status` | `id` | `pending`, `saved` oder `dismissed` pro Ziel |

Für denselben Auftrag denselben UUID-Schlüssel behalten. Nur die Ziele `main`, `mobile` oder `both` verwenden. Uhrzeiten mit Sekunden und Offset oder Z senden. Unklare Zeiten zuerst klären. Der Status bestätigt den Testeintrag, keine iOS-Zustellung und keinen Abgleich mit Apple.

```json
{
  "name": "propose_reminder",
  "arguments": {
    "key": "00000000-0000-4000-8000-000000000001",
    "target": "both",
    "title": "Angebot prüfen",
    "msg": "Kalkulation anhängen",
    "datetime": "2027-01-08T09:00:00+01:00"
  }
}
```

Die bestehende Desktop-Freigabe in nexus-planning bleibt unabhängig. Für eine spätere Erweiterung den lokalen Testpfad nur auf ausdrücklichen Testauftrag und bei vorhandenen Werkzeugen wählen. Niemals aus einem Verbindungsfehler eine Erlaubnis für ein anderes Ziel ableiten. Die öffentlichen Tools zum Schreiben in freigegebene Nutzer-Workspaces brauchen die [separat geplante Verbindung mit OAuth und Gerätezuordnung](../../docs/cloud/NEXUS-CLOUD.md). In diesem Labor gibt es kein echtes ChatGPT-Konto, keine Anmeldung, keinen Fernzugriff und keinen Push.

## Prüfungen

Die Befehle laufen in Nexus-Ecosystem ohne Produktivdienst.

```sh
node --test ../NexusAPI/API/nexus-control-plane/lab/cloud-inbox/*.test.mjs
node tools/cloud-pilot/smoke.mjs webkit
node tools/cloud-pilot/smoke.mjs chromium
node tools/cloud-pilot/stdio-smoke.mjs
```

Die Browserprüfungen benötigen das auflösbare Modul `playwright` und die passenden Browser, der Stdio-Test zusätzlich `@modelcontextprotocol/sdk` (geprüft mit 1.32.3). Für getrennt installierte Testwerkzeuge sind `NODE_PATH`, `NEXUS_PILOT_PLAYWRIGHT` (Modulpfad) und `NEXUS_PILOT_BROWSER` (ausführbare Datei) optional. Die App-Pakete bekommen dadurch keine neuen Laufzeitabhängigkeiten. Die Tests starten für jeden Lauf eigene isolierte Eingänge. Keine persönlichen Workspaces oder Nutzerdaten verwenden.

Die HTTP-Prüfungen decken Ursprung, sitzungsgebundene Zugriffe, Zieltrennung, Eingabegrenzen und Mehrfachzustellung ab. Die Browserprüfungen unterbrechen absichtlich je eine Versandantwort und eine lokale Speicherquittung. Der Stdio-Test ruft die MCP-Werkzeuge mit dem offiziellen SDK auf, bestätigt in WebKit und liest den Status noch einmal über MCP. Das ist keine Abnahme in ChatGPT oder auf einem iPhone.
