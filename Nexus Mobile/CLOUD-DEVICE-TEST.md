# Nexus Cloud · Interne Beta

Die folgenden Schritte sind ausschließlich für synthetische Konten im abgeschotteten Labor vorgesehen. Die reguläre Release-App bleibt gesperrt. Die Profile `.cloudbeta` und `.cloudtest` besitzen getrennte App-Daten. Die Beta verwendet die reguläre NexusAPI-Anmeldung. Der manuelle Test-Bearer des älteren Abnahmeprofils wird dort nicht angenommen.

## Gemeinsame Voraussetzungen

- Control und Cloud hinter demselben lokalen TLS-Endpunkt `https://127.0.0.1:8443` bereitstellen. Die API bedient `/auth/login`, `/auth/logout` und `/api/v1/session`. Die Cloud bedient `/api/cloud/v1/`. Beide müssen dasselbe synthetische Konto verwenden.
- Das Zertifikat muss für die IP-Adresse 127.0.0.1 gelten. Nur dem öffentlichen Laborzertifikat im dedizierten Testprofil vertrauen. Größen- und Zeitlimits, TLS-Prüfung sowie die Weiterleitungssperre bleiben aktiv. Bei einer nicht vertrauenswürdigen Zertifikatskette abbrechen.
- Node.js 24, lokale Projektabhängigkeiten und für Android JDK 21, SDK 35 sowie einen gefüllten Gradle-Cache verwenden. Keine echten Benutzerdaten, produktiven Konten oder persönlichen Kalender einrichten.

## Nexus Main

Im Ordner `Nexus Main` die lokale Weboberfläche bauen und die reguläre Electron-App im separaten Beta-Profil starten. Der normale Entwicklungsserver wird nicht verwendet.

```sh
npm run build:cloud-beta
npm run start -- --cloud-beta
```

Der Electron-Hauptprozess benötigt eine vertrauenswürdige Zertifikatskette. Falls erforderlich vor dem Start `NODE_EXTRA_CA_CERTS` auf das öffentliche CA-Zertifikat setzen. Ein nicht unterstützter oder nicht entsperrter OS-Schlüsselbund blockiert die Anmeldung.

## iPhone-Simulator auf dem Mac

Xcode 26, eine iOS-Laufzeit ab iOS 15 sowie CocoaPods werden benötigt. Im Ordner `Nexus Mobile` ausführen.

```sh
npm run ios:simulator -- --cloud-beta
```

Das Skript setzt `NEXUS_MOBILE_BUILD=cloud-beta`, baut die App, synchronisiert Capacitor und startet ausschließlich das geprüfte Bundle `com.youngjibbit95.nexus.cloudbeta`. Der Simulator benötigt lokales Vertrauen in das TLS-Labor. Die Beta wird nicht für physische iPhones oder Store-Builds aktiviert.

## Android auf einem Testgerät ab API 34

Nur ein dediziertes Testgerät verbinden. Für die Sitzung den vollständigen Pfad zum öffentlichen lab.crt aus dem Laborverzeichnis bereithalten. Nur dieses Zertifikat wird für 127.0.0.1 in die Debug-App eingebunden. Der private Schlüssel bleibt im Labor. Bei einem neuen Zertifikat erneut bauen. Im Ordner `Nexus Mobile` unter PowerShell arbeiten. Bei jedem Fehler abbrechen.

```powershell
$env:NEXUS_MOBILE_BUILD = 'cloud-beta'
npm.cmd run build:cloud-beta
npx.cmd --no-install cap sync android
adb reverse tcp:8443 tcp:8443
Set-Location android
$labCert = Read-Host 'Absoluter Pfad zur öffentlichen lab.crt'
.\gradlew.bat --offline -PnexusCloudBeta=true "-PnexusCloudLabCertificate=$labCert" :app:installDebug
adb shell am start -n com.youngjibbit95.nexus.cloudbeta/com.youngjibbit95.nexus.MainActivity
```

Nach dem Test die Weiterleitung mit `adb reverse --remove tcp:8443` schließen und die Shell-Variable zurücknehmen. Vor späteren normalen Builds Webdateien und Capacitor-Konfiguration für den regulären Build neu erzeugen.

## Anmeldung und Gerätewechsel

1. Im nativen Anmeldedialog Benutzername und Passwort eines synthetischen Testkontos eingeben. Nur die vom Server bestätigten Rollen Developer, Admin und Owner erhalten Zugriff. Ein unbekanntes Gerät erfordert gegebenenfalls die Freigabe über das lokale Labor-Terminal. Danach erneut anmelden. Die App behält ihre eigene Geräte-ID.
2. Auf Main und Mobile verschiedene Sitzungen desselben Kontos verwenden. Auf beiden dasselbe Cloud-Projekt auswählen und die Kopplung bestätigen. Eine Notiz anlegen, auf dem zweiten Gerät bearbeiten und nach einer Offlinephase erneut abgleichen. Im Hintergrund läuft Desktop-Sync solange das Fenster geöffnet ist. Mobile darf vom Betriebssystem angehalten werden. Der Abgleich wird bei Rückkehr und bei erneuter Verbindung angestoßen.
3. Der ChatGPT-Verbindung nur gezielt ausgewählte Notizen und erforderliche Aktionen gewähren. Den kurzlebigen Einmalcode ausschließlich in der vorgesehenen Nexus-Autorisierung verwenden. Eine getrennte Verbindung darf keine weiteren Inhalte abrufen oder ändern. Das vollständige externe ChatGPT-Verfahren benötigt eine eigene Freigabe.
4. App neu starten und das Wiederaufnehmen der Sitzung prüfen. Rolle entziehen, Gerät widerrufen und Kontowechsel mit offenen Offlineänderungen prüfen. Beim Abmelden werden die lokalen Sitzungs- und Geräteschlüssel entfernt. Bei unbestätigter Remote-Abmeldung die verbleibende Testsitzung im lokalen Control-Dienst verwerfen.

---

## Früheres Profil für die isolierte Geräteabnahme


Das Profil `cloud-acceptance` nutzt eine eigene App-ID und ausschließlich Testdaten. Die normale App gibt die Cloud-Methoden nicht frei. Keine Store-Signatur und keine Änderung der produktiven Konfiguration erforderlich.

## Voraussetzungen

- Einen separaten iPhone-Simulator oder ein Android-Testgerät ab API 34 mit **leeren Testprofilen** verwenden. Ausgehende Internetverbindungen im Labor sperren. Keine echten Kalender oder Kontakte einrichten.
- Die lokalen Testdienste für Control und Cloud hinter einer gemeinsamen, nur lokal erreichbaren HTTPS-Adresse bereitstellen. `https://127.0.0.1:8443` muss `/api/v1/session` und `/auth/logout` an Control sowie `/api/cloud/v1/` an Cloud leiten. Cloud muss dieselbe Control-Instanz für die Sitzungsprüfung verwenden. Das Zertifikat muss für die IP-Adresse gültig und für das Testsystem vertrauenswürdig sein. Bei einem TLS-Fehler abbrechen.
- Über den lokalen Control-Anmeldeablauf eine kurzlebige Test-Sitzung für ein synthetisches, verifiziertes Admin- oder Owner-Konto mit freigegebenem Gerät erstellen. Die opake Konto-ID aus `session.userId` und den aktuellen Zugang getrennt halten. Für jedes Gerät eine eigene Sitzung verwenden.
- Installierte Projektabhängigkeiten und Node.js 24 verwenden. Für macOS sind außerdem Xcode 26, eine iOS-Laufzeit und CocoaPods erforderlich. Android benötigt das installierte Android SDK, JDK 21 und die lokalen Gradle-Abhängigkeiten.

## Lokaler Dienst

Unter macOS im vorbereiteten NexusAPI-Stand im Ordner `API/nexus-cloud` mit lokalem Node.js ab 24.2, PostgreSQL 17 (inklusive `initdb`, `pg_ctl`, `createdb`), OpenSSL und installiertem `pg` aus dem Lockfile ausführen.

    npm run test:device-lab

Der Befehl erzeugt einen temporären SCRAM-Cluster, prüft das lokale TLS-Routing vorab und beendet das Labor nach 30 Minuten oder per Strg+C. Das Terminal zeigt nur Dateipfade. Die getrennten synthetischen Testzugänge stehen in der privaten Datei `synthetic.json`. Das Testzertifikat nur im eigens dafür vorgesehenen Simulator vertrauen. Kein Zertifikat auf dem normalen Host installieren, keine TLS-Prüfung abschalten. Bei einem neuen Labor ein frisches lokales Testprofil verwenden.

Der Simulator und Android verwenden den gleichen Server über Loopback. Die beiden Einträge `ios` und `android` sind getrennte Test-Sitzungen desselben künstlichen Admin-Kontos. Einen Gerätewiderruf über die Testoberfläche ausdrücklich bestätigen. Abmeldung beim Server und lokales Schließen sind getrennte Vorgänge.

## MacBook

Im Ordner `Nexus Mobile` ausführen.

```sh
npm run test:ios-simulator
npm run ios:simulator -- --cloud-acceptance
```

Der zweite Befehl erzeugt den Test-Webbuild, synchronisiert Capacitor, prüft die Bundle-ID `com.youngjibbit95.nexus.cloudtest` und startet die Simulator-App. Er löscht kein Gerät. Bei unvollständigen Caches zuerst die Abhängigkeiten lokal bereitstellen. Die Keychain-Daten sind an das Testgerät gebunden und bei gesperrtem Gerät nicht lesbar.

## Android

Nur ein dediziertes Testgerät verbinden. Für die Sitzung den vollständigen Pfad zum öffentlichen lab.crt aus dem Laborverzeichnis bereithalten. Nur dieses Zertifikat wird für 127.0.0.1 in die Debug-App eingebunden. Der private Schlüssel bleibt im Labor. Bei einem neuen Zertifikat erneut bauen. Im Ordner `Nexus Mobile` unter PowerShell ausführen. Nach jedem Fehler abbrechen.

```powershell
npm.cmd run build -- --mode cloud-acceptance
npx.cmd --no-install cap sync android
adb reverse tcp:8443 tcp:8443
Set-Location android
.\gradlew.bat --offline -PnexusCloudAcceptance=true "-Pandroid.testInstrumentationRunnerArguments.class=com.youngjibbit95.nexus.CloudDeviceTest" :app:connectedDebugAndroidTest :app:installDebug
adb shell am start -n com.youngjibbit95.nexus.cloudtest/com.youngjibbit95.nexus.MainActivity
```

Die beiden Instrumentierungstests prüfen die Zustimmung, das erneute Öffnen des Keystores, den Sitzungswechsel, die Gerätegrenze und den Widerruf einer ungültigen Kopplung mit rein synthetischen Testantworten. Nach dem Test die Weiterleitung mit `adb reverse --remove tcp:8443` schließen.

## Main als zweites Testgerät

Nur in einem separaten, unpaketierten Testprofil verwenden. Im Verzeichnis Nexus Main den lokalen Vite-Build mit dem Modus `cloud-acceptance` erstellen. Den ausschließlich synthetischen Eintrag `main` aus der laufenden Testinstanz einem einzelnen Electron-Prozess als `NEXUS_SYNTHETIC_SESSION` mitgeben. Nur diesem Prozess das Testzertifikat über `NODE_EXTRA_CA_CERTS` zuweisen. Kein Token als Kommandozeilenargument. Mit `electron . --cloud-acceptance` starten. Ein abgemeldetes Testkonto erfordert einen neuen Testzugang und Prozess. Im normalen Installer wird die Brücke nicht registriert.

## Prüffolge

1. Einen separaten lokalen Testworkspace anlegen. Im Bereich **Cloud · Geräteabnahme** nur die synthetische Konto-ID eingeben. Den Testzugang ausschließlich im nativen Dialog ohne das Präfix `Bearer` eingeben. Keine Zugangsdaten protokollieren.
2. Einen Cloud-Testworkspace erstellen. Auf dem zweiten Gerät mit demselben Konto den vorhandenen Cloud-Workspace auswählen. Erst jetzt der Kopplung zustimmen.
3. Je eine synthetische Änderung pro Datenart zwischen den Geräten vergleichen. Die Verbindung unterbrechen, unterschiedliche Änderungen an demselben Eintrag speichern, wieder verbinden und die angezeigte Konfliktentscheidung auf beiden Geräten prüfen.
4. App schließen, mit derselben gültigen Testsitzung erneut öffnen und dieselbe Zuordnung bestätigen. Es darf keine zusätzliche Gerätebindung entstehen. Danach das Gerät widerrufen und den lokalen Bestand prüfen.
5. Mit einer neuen Test-Sitzung kontrollieren, dass die alte Kopplung nicht wiederverwendet wird. Die Sitzung während einer Übertragung beenden, ein anderes Testkonto verwenden und prüfen, dass keine alten Daten in das andere Konto gelangen. Eine Sitzung ohne erlaubte Rolle muss scheitern.
6. Beide Geräte abmelden. Bei unbestätigter Remote-Abmeldung die Test-Sitzung im lokalen Control-Dienst verwerfen. Vor einem normalen Build die regulären Web- und Capacitor-Buildbefehle erneut ausführen, damit die Test-Webdateien nicht weiterverwendet werden.
