# Nexus Cloud auf einem lokalen Testgerät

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

Nur ein dediziertes Testgerät verbinden. Im Ordner `Nexus Mobile` unter PowerShell ausführen. Nach jedem Fehler abbrechen.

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
