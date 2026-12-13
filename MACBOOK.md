# Nexus auf dem Mac testen und paketieren

Dieser Branch enthält den Stand von Main, Mobile und `packages/nexus-core` aus dem eingefrorenen RC `309cff782c8d`. Code und Code Mobile bleiben hier auf dem bisherigen GitHub-Stand. Für die Abnahme diesen Branch verwenden.

## Einmalig auf dem Mac

Git und Node.js 24 mit npm installieren. Für das iPhone braucht [Capacitor 8](https://capacitorjs.com/docs/v8/getting-started/environment-setup) Xcode ab 26. Xcode einmal öffnen, die iOS-Komponenten einrichten und unter **Settings → Locations** die Command Line Tools dieser Xcode-Version wählen. Das Projekt verwendet CocoaPods (bisher 1.16.2). Bei vorhandenem Homebrew lassen sich fehlende Werkzeuge mit `brew install node@24 cocoapods` installieren. Falls Node darüber installiert wurde, im Terminal `export PATH="$(brew --prefix node@24)/bin:$PATH"` ausführen.

```sh
git clone --branch rc/security-mac-309cff782c8d --single-branch https://github.com/YoungJibbit95/Nexus-Ecosystem.git
cd Nexus-Ecosystem
node mac.mjs --help
```

Alle folgenden Befehle im geklonten Ordner ausführen. Beim ersten Start lädt npm die jeweils benötigten Pakete gemäß Lockdateien. Bei einer Änderung von Architektur, Node-Version, Manifest oder Lockdatei wird die Installation erneuert. Für Apple Silicon am besten die native arm64-Version von Node nutzen.

## Main

```sh
node mac.mjs main
```

Die UI- und IPC-Prüfungen laufen vor dem Build. Electron öffnet die lokal gebaute App mit separatem RC-Profil. Zum erneuten Bauen die App schließen. Einstellungen, Notizen, Canvas-Zoom, schnelles Wechseln der Ansichten und den Neustart mit Testdaten prüfen.

```sh
node mac.mjs dmg
```

Dieser Befehl erzeugt ein **unsigniertes lokales Test-DMG** für die Architektur von Node. Die Paketprüfung vergleicht Dateiliste und Hashes mit dem Manifest. Finder öffnet den Ausgabeordner unter `~/Nexus-RC-*/Main-Test-DMG`. Falls macOS das Paket blockiert, die Schutzfunktionen aktiv lassen und für den Funktionstest den Startbefehl verwenden. Produktion erfordert den geschützten Signier- und Notarisierungsworkflow.

## Mobile auf dem iPhone

```sh
node mac.mjs mobile
```

Der Befehl baut Mobile, synchronisiert die lokalen Capacitor-Plugins mit CocoaPods und öffnet **App.xcworkspace**. Beim ersten Sync kann CocoaPods die bislang ältere `Podfile.lock` an die im npm-Lock gebundenen lokalen Pods anpassen.

1. In Xcode unter **Settings → Accounts** mit dem berechtigten Apple-Konto anmelden. Das iPhone verbinden und als Ziel auswählen.
2. Unter **App → Signing & Capabilities** das bestehende Team und die Bundle-ID `com.youngjibbit95.nexus` bestätigen. Für den Updatetest mit derselben Identität arbeiten. Vorhandene Nutzerdaten vorab sichern.
3. Mit **⌘R** starten. Mit einem Testprofil den Wechsel in den Hintergrund, eine lokale Notiz, das Wiederöffnen und die Darstellung mit eingeblendeter Tastatur prüfen.
4. Zum Paketieren **Product → Archive** wählen. Alternativ bei bereits konfigurierter Signatur den folgenden Befehl ausführen.

```sh
node mac.mjs archive
```

Das Release-Archiv liegt unter `~/Nexus-RC-*/Nexus-Mobile.xcarchive`. Xcode öffnet es für die manuelle Kontrolle. Ein Archiv ist noch keine exportierte IPA. Der Helfer lädt weder Artefakte noch Schlüssel hoch und registriert keine Geräte per Kommandozeile.

Für die Abnahme Commit (`git rev-parse HEAD`), Gerät, Betriebssystem, Architektur, getestete Vorversion, Buildnummer und Ergebnis festhalten. Keine Zugangsdaten, Profile oder Zertifikate ins Repository aufnehmen. Ein erfolgreicher lokaler Lauf allein erteilt keine Veröffentlichungsfreigabe.
