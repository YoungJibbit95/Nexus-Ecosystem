# Nexus Cloud für Main und Mobile

## Konto, Workspace und Agent in der Cloud-Ausgabe

Die private Main-Ausgabe mit integrierter Cloud und [Nexus Daily auf dem iPhone](../../Nexus%20Mobile/IPHONE-BETA.md)
können einen lokalen Workspace mit einem neuen Cloud-Projekt verknüpfen.
Bei einem noch nicht verknüpften Projekt fragt Nexus einmal nach. Wer lokal
bleibt, kann die Wahl später unter **Konto & Cloud** ändern. Der Upload startet
erst nach Bestätigung von Konto und Projekt. Gleiche Namen führen nie zu einer
automatischen Zusammenführung. Auf dem zweiten Gerät das bereits erstellte
Cloud-Projekt öffnen. Bei einer vorhandenen lokalen Zuordnung kehrt Nexus zum
ursprünglichen Projekt zurück. Ein pausierter Abgleich erfordert eine Bestätigung.

**Cloud & Agent** öffnet die Übersicht auch ohne abgeschlossene ChatGPT-Kopplung.
Der Einstieg ist für Admins, Owner und berechtigte Abonnenten vorgesehen.
Die private Cloud prüft außerdem Sitzung, aktivierte Cloud-Rolle
(Developer, Admin oder Owner), Gerätefreigabe und Workspace-Zugehörigkeit.
Ein gewöhnlicher Client ohne native Cloud-Anbindung kann keine Daten übertragen.
Die Speicheranzeige zählt alle Versionen im Änderungsjournal. Es gelten
1 GiB pro Konto, 256 MiB und 10.000 Änderungen pro Workspace sowie 32 KiB pro Änderung.

1. Unter **ChatGPT** zwischen einzelnen Rechten und **Gesamter Workspace** wählen.
   Letzteres umfasst aktuelle und zukünftige synchronisierte Inhalte einschließlich Code.
   Den Einmalcode ausschließlich in der Nexus-Autorisierung eingeben und dort bestätigen.
   Eine bestehende Einzelfreigabe erweitert sich nie automatisch.
2. ChatGPT kann Projektinhalte suchen und lesen sowie Notizen erstellen und bearbeiten.
   Planungsänderungen, Umbenennungen von Ordnern, Sammlungen und Canvases sowie
   Änderungen der Sammlungsbeschreibung benötigen eine Bestätigung in Nexus.
   Betriebssystem, externe Dateien, Kontoverwaltung und die Ausführung von Code
   gehören nicht zur Freigabe.
3. **Agentenchat öffnen** zeigt nur den Verlauf der gewählten aktiven Verbindung.
   Eine Nachricht löst keinen Modellaufruf aus. In ChatGPT bei aktivem Nexus-Plugin
   um Abruf und Antwort bitten. Eine kopierbare Anweisung erscheint nach dem Senden.
4. Zum Widerrufen unter **Freigaben** die Verbindung trennen. Der Cloud-Schalter
   beendet nur den Abgleich auf diesem Gerät. Bereits gespeicherte Inhalte und
   Freigaben bleiben erhalten.

## Historischer Pilot

Stand 27.12.2026 · Die folgenden Abschnitte dokumentieren den damaligen Plan und die lokale Pilotphase.

[Lokalen Pilot starten und testen](../../tools/cloud-pilot/README.md)

## Phase 2 · Cloud-Dienst und gemeinsamer Client

Der separate Dienst unter `NexusAPI/API/nexus-cloud` und der
[gemeinsame TypeScript-Client](../../tools/cloud-foundation/README.md) setzen
den lokalen Teil der Stufe „Testserver“ und die Grundlage des Änderungsjournals
um. Der ursprüngliche Pilot läuft unabhängig weiter. Main und Mobile senden
weiterhin keine persönlichen Daten an den neuen Dienst.

1. Über eine verifizierte Nexus-Sitzung einen Workspace registrieren. Die
   zweite App wählt dieselbe ID aus der Liste desselben Kontos. Geräte
   werden pro Installation gekoppelt und können einzeln widerrufen werden.
2. Der Entwurfseingang akzeptiert Notizen und einmalige Erinnerungen.
   Eine zeitlich begrenzte Freigabe darf nur eigene Aufträge einreichen
   und deren Status prüfen. Für ChatGPT und Dots fehlen noch Einwilligung,
   OAuth, der entfernte MCP-Adapter und Tests auf den jeweiligen Plattformen.
3. Beide Geräte können versionierte Änderungen schreiben und ab einem
   Cursor lesen. Ein veralteter Schreibversuch liefert einen Konflikt.
   Noch ausstehend sind der Einbau in die Apps, lokale Warteschlangen,
   fachliche Validierung, Konfliktansicht und sicherer Umgang mit Anhängen.
   Nach einer Wiederherstellung veraltete Cursor verwerfen und lokale
   Änderungen vor dem erneuten Einlesen sichern.

Der Integrationstest verwendet ausschließlich synthetische Konten und eine
lokale Testdatenbank. Nach der Einrichtung gemäß der README des Dienstes
im Ordner `NexusAPI/API/nexus-cloud` den Befehl `npm run test:clients`
ausführen. Er startet temporäre Dienste für die Tests beider Repositories.
Für die manuelle Abnahme am Mac oder iPhone muss die native Anbindung noch
implementiert werden. Ein geschlossener Staging-Betrieb braucht eine separate
Freigabe.

## Was der Nutzer erleben soll

In Nexus einmal anmelden, „ChatGPT verbinden“ wählen und den gewünschten Workspace freigeben. Vorgabe ist nur „Entwürfe senden“. Das Lesen vorhandener Inhalte, Änderungen und Löschen bleiben gesperrt. Die erste Verbindung zeigt einen Testauftrag und erklärt, wie man sie trennt. Der Nutzer sieht das konkrete Ziel und kann die Freigabe widerrufen. Den Browser für die Einwilligung nach Möglichkeit über einen verifizierten Link öffnen. Ohne passende ChatGPT-Oberfläche bleibt der Import über den vorhandenen Entwurf zugänglich.

Ein Beispiel für einen Auftrag an den Dot wäre „Erinnere mich morgen um neun an das Angebot, mit dem Hinweis, die Kalkulation anzuhängen.“ Rückfragen klären unbestimmte Zeit oder fehlende Zeitzone. Der Eingang zeigt Titel, Hinweis, Datum und Ziel. „Eingegangen“ bedeutet Annahme durch den Dienst. „Gespeichert“ erfordert die lokale Speicherbestätigung. Apple-Erinnerungen und Kalender bleiben eine eigene, optionale Projektion auf iOS. Zustellung an zwei getrennte Kopien im Pilot ist ausdrücklich noch kein Datenabgleich.

## Beobachteter Stand

- Vor dem Deployment Dienst, Datenverzeichnis und Zuständigkeit auf dem Zielsystem verifizieren. Messwerte und Sicherungspläne gehören in das private Betriebsprotokoll.
- Öffentliche Statusmeldungen belegen weder den verwendeten Datenbanktreiber noch eine erfolgreiche Wiederherstellung.
- [API-Verträge](https://github.com/YoungJibbit95/NexusAPI/blob/8837ba1/docs/NEXUS_API.md) und [SQL-Entwurf](https://github.com/YoungJibbit95/NexusAPI/blob/8837ba1/API/nexus-control-plane/deploy/sql/001_accounts_and_nexuscloud.postgres.sql) liefern Grundlagen. Live-Sync verteilt App-Konfiguration. Dateien, Versionen und Freigaben sind im Schema vorgesehen. Ein arbeitsfähiger Nutzer-Sync, OAuth-Freigaben für ChatGPT und ein MCP-Dienst sind auf diesem Stand nicht nachgewiesen. Das konfigurierte Body-Limit des Nginx-Beispiels beträgt 2 MB. Keine großen Workspace-Uploads über diesen Weg planen.
- Main und Mobile besitzen bereits gemeinsame Befehle mit Revisionsprüfung und Speicherquittungen. Das installierte nexus-planning arbeitet mit einer freigegebenen Desktop-App. Mobile kann Entwürfe prüfen und bietet Dotmail, Teilen und einen optionalen Apple-Eingang. Diese Wege bleiben erhalten.

## Grenzen von ChatGPT und Dots

Anrufe beim Dot sind in der ChatGPT-App vorgesehen. Welche Plugins in genau diesem Anruf funktionieren, muss mit der Ziel-App und dem echten Konto belegt werden. Eine eigene MCP-Verbindung ist laut OpenAI auf die Web-Oberfläche beschränkt und von Tarif und Workspace abhängig. Ein veröffentlichbares, für mobile Nutzung geeignetes Plugin ist ein eigener Arbeitsschritt. Die normale OpenAI-API wird hier nicht als Zugang zum persönlichen Dot oder zu dessen Gesprächen eingeplant.

- [Kontaktwege des Dot](https://learn.chatgpt.com/docs/dots/channels)
- [Plugins und Plattformen](https://learn.chatgpt.com/docs/plugins)
- [Eigene MCP-Verbindungen](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
- [OAuth für Plugins](https://developers.openai.com/plugins/build/auth)
- [Apple zu Hintergrundzustellung](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app)

## Arbeitspakete und Abnahme

| Stufe | Umfang | Fertig, wenn |
| --- | --- | --- |
| 0 · Lokal | Isoliertes Testkonto, drei MCP-Werkzeuge, Eingang und Speicherpfade in Main und Mobile. Nur neue Notizen und einmalige Erinnerungen. | Beide Clients können getrennt übernehmen oder ablehnen. Derselbe Auftrag und verlorene Quittungen erzeugen keine Duplikate. Fremde Ziele, ungültige Zeiten und zusätzliche Felder werden abgewiesen. |
| 1 · Testserver | Separater Dienst auf dem vorhandenen Server, explizite Betriebsfreigabe erforderlich. Vorhandene Konten über verifizierte Identität anbinden. Gemeinsame, stabile Workspace-ID, eigene Gerätezuordnungen und Rollen. PostgreSQL für Freigaben, Aufträge und Quittungen, sofern kein bereits betriebener kompatibler SQL-Dienst sinnvoller ist. | Zwei Konten sehen ausschließlich ihre eigenen Ziele. Widerruf, Ablauf, Replays, Quoten und Neustart sind getestet. Restore auf leerer Testinstanz und Rollback sind belegt. |
| 2 · ChatGPT | Remote MCP über HTTPS und Streamable HTTP. OAuth 2.1 mit PKCE, zweckgebundene Tokens, explizite Bereiche für Einreichen und Status. Keine Admin-, Ingest- oder Gerätegeheimnisse an ChatGPT. Im Web zuerst testen, danach Veröffentlichung und Abnahme für den Dot auf iOS. | Einwilligung, Verbindungsabbruch und Widerruf funktionieren. Die Web- und Anruftests sind getrennt dokumentiert. Bei fehlender Unterstützung gibt es eine ehrliche Alternative. |
| 3 · Gemeinsame Daten | Ein logischer Eintrag pro Workspace mit stabiler ID. Geräte lesen Änderungen über Cursor, lokale Outbox und Revisionen. Erst Notizen und Erinnerungen, danach Aufgaben, Termine, Notes Magic und Canvas. | Bei Offline-Änderungen gibt es sichtbare Konflikte, keine stillen Überschreibungen. Ein Gerät bestätigt den Auftrag, weitere synchronisieren denselben Eintrag. Keine doppelte Benachrichtigung je Quelle. |
| 4 · Dateien und Skalierung | Privater Objektspeicher für Anhänge, kurzlebige autorisierte Übertragungen, Speicherbudget, Löschfristen, Versionen und Wiederherstellung. Zusammenarbeit erst nach Rollen- und Konflikttests. | Wiederherstellung, Kosten pro aktivem Workspace, Latenz, Warteschlangentiefe und Engpässe sind gemessen. Erst bei Bedarf weitere Ressourcen buchen. |

## Betrieb und Datenschutz

- Lokale Nutzung bleibt ohne Konto möglich. Die Cloud ist standardmäßig aus. Der Pilot verwendet ausschließlich erfundene Inhalte. Für die spätere Produktfunktion verschlüsselte Übertragung, verschlüsselte Datenhaltung und Backup, Löschkonzept und Entscheidung über clientseitige Verschlüsselung vor dem ersten echten Workspace. Bei Ende-zu-Ende-Verschlüsselung muss die Freigabe von Klartext an ChatGPT gesondert sichtbar sein.
- Der Dienst leitet Nutzer und Workspace aus der Freigabe ab. Alle Abfragen müssen an dieses Paar gebunden sein. Eindeutigkeit von Aufträgen pro Freigabe und Schlüssel sowie Quittungen pro Zustellung transaktional sichern. Ausgaben und Betriebsprotokolle enthalten Status und Kennungen, keine Inhalte oder Tokens. Visuelle Vorschau als Text, keine Ausführung eingebetteter Inhalte.
- iOS holt ausstehende Änderungen beim Öffnen, bei Rückkehr in den Vordergrund und auf Wunsch ab. Push kann auf neue Änderungen hinweisen. Für pünktliche Erinnerungen muss das Gerät die lokale Planung rechtzeitig bestätigt haben. Ein schlafendes oder offline befindliches Gerät kann einen neuen Auftrag verpassen.
- Vor öffentlicher Freigabe Last mit synthetischen Konten auf einer getrennten Testumgebung steigern. API-Latenz, Datenbanklast, Speicherwachstum und Fehlerquote gegen den Ausgangszustand der bestehenden Dienste messen. Ein Server ist ein einzelner Ausfallpunkt. Tägliche Server-Sicherungen ersetzen keine getestete Wiederherstellung der Anwendungsdaten.
