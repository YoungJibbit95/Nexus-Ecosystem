Für die private Cloud-Beta auf deinem eigenen iPhone siehe [Einrichtung am Mac](./IPHONE-BETA.md).

# Nexus Mobile — Capacitor Setup

## Auf dem MacBook im iPhone-Simulator starten

Im vorhandenen Hauptordner `Nexus-Ecosystem` muss neben `Nexus Mobile` auch `packages/nexus-core` vorhanden sein. Nutze das Terminal im Ordner **Nexus Mobile**.

1. Node.js 24 mit npm und CocoaPods installieren. Mit Homebrew eignet sich `brew install cocoapods`. Prüfe `node -v` und `pod --version`.
2. [Xcode 26 oder neuer für Capacitor 8](https://capacitorjs.com/docs/v8/getting-started/environment-setup) installieren, einmal öffnen und die Ersteinrichtung abschließen. Unter **Xcode → Settings → Locations → Command Line Tools** die vollständige Xcode-Installation auswählen.
3. Unter **Xcode → Settings → Components** eine [iOS-Simulatorlaufzeit](https://developer.apple.com/documentation/xcode/downloading-and-installing-additional-xcode-components) installieren. Unter **Window → Devices and Simulators → Simulators** bei Bedarf über **+** ein iPhone anlegen.

Zum Starten oder nach Änderungen genügt im Ordner `Nexus Mobile` dieser Befehl.

```bash
npm run ios:simulator
```

Der erste Lauf braucht Internet für die Paketinstallation. Das Skript prüft die Voraussetzungen und wählt unter den verfügbaren iPhones die neueste installierte iOS-Version ab iOS 15. Auf dieser Version bevorzugt es ein bereits gestartetes Gerät. Es lädt weder Xcode noch Laufzeiten herunter.

Fehlende oder veraltete npm-Installationen richtet es je Paket mit `npm ci --include=dev` ein. Danach läuft `npm run cap:build:ios` inklusive Tests und Capacitor-Synchronisierung. Xcode baut das vorhandene `ios/App/App.xcworkspace` im Debug-Modus ohne Signatur. Der Build-Cache liegt im temporären Verzeichnis des Macs. Ein Apple-Entwicklerkonto ist für diesen Simulatorlauf nicht erforderlich.

Der Simulator öffnet Nexus auf dem im Terminal genannten iPhone. Ein erneuter Lauf ersetzt die installierte App und startet sie neu. Das Skript deinstalliert Nexus nicht und setzt das Gerät nicht zurück. Für getrennte Testdaten kannst du vorher ein eigenes Test-iPhone im Simulator starten. Speichere offene Entwürfe vor dem Neustart.

- **Kein iPhone verfügbar** — Prüfe mit `xcrun simctl list devices available` die verfügbaren Geräte und ergänze in Xcode die fehlende Laufzeit oder das iPhone.
- **Buildfehler** — Öffne nach der Synchronisierung `ios/App/App.xcworkspace` in Xcode, wähle das Scheme **App** und das im Terminal genannte iPhone.
- **Automatisierung** — `npm run ios:simulator -- --headless` installiert und startet Nexus ohne das Simulatorfenster zu öffnen. `node --test scripts/ios-simulator.test.mjs` prüft die Befehlsfolge mit Testdaten auch außerhalb von macOS.

## Darstellung und Leistung auf dem iPhone prüfen

Unter **Einstellungen → Layout & Hintergrund → Flächen & Glaseffekte** lassen sich der Lichtschein am aktiven Tab und die Unschärfe der Navigation ändern. Die Navigation begrenzt den Weichzeichner auf 8 Pixel. Animierte Hintergründe blenden beim Öffnen kurz ein und ruhen dann. Im Stromsparmodus, bei hoher Gerätetemperatur oder wiederholten langen Eingabeverzögerungen pausieren aufwendige Effekte. Nexus speichert diese Anpassungen nicht als Designänderung.

1. In Spotlight einen Suchtext eingeben. Unter **iOS → Bedienungshilfen → Bewegung** die Bewegung reduzieren, dann zu Nexus zurückkehren. Der Text bleibt erhalten, die Seitenwechsel laufen ohne Bewegung.
2. Unter **Bedienungshilfen → Anzeige & Textgröße** die Transparenz reduzieren. Navigation und Seitenhintergrund sollen deckend bleiben. Die beiden Einstellungen einzeln zurücksetzen.
3. Auf einem echten iPhone den Stromsparmodus ein- und ausschalten. Die Navigation wechselt ohne Neustart zwischen getönter und deckender Darstellung, sofern Glas aktiv ist. Eine größere Canvas öffnen, verschieben und mit zwei Fingern zoomen. Danach aus einer verknüpften Aufgabe zu einer Karte springen und die Markierung prüfen.
4. Für Messungen auf dem Gerät nach der Synchronisierung `ios/App/App.xcworkspace` öffnen, unter **Signing & Capabilities** das eigene Team auswählen und das iPhone als Ziel wählen. In **Product → Profile** mit Instruments Animation Hitches und CPU-Last bei denselben Gesten vergleichen. Simulatorzeiten sind kein Maß für die Akkulaufzeit oder die Bildrate auf dem iPhone.

Der [iOS-Workflow](../.github/workflows/mobile-ios.yml) startet Nexus auf einem frischen Simulator und speichert das Startbild für sieben Tage im Artefakt `nexus-iphone`. Der lokale Simulatorbefehl lädt keine Aufnahmen hoch.

## Build environment

Use Node.js 24 and npm from the Nexus Mobile directory. Keep the existing Android and iOS projects. They contain native code and permissions for the app.

```bash
npm ci --prefix ../packages/nexus-core
npm ci
npm run test:security-ui
npm run dev:web
```

- Android uses JDK 21, the Android SDK with platform 35, and the Gradle wrapper in `android`. Set `ANDROID_HOME` and `JAVA_HOME` for your machine. Run `npm run cap:build:android` and then `gradlew.bat :app:assembleDebug` from the Android directory on Windows.
- iOS uses macOS with Xcode and CocoaPods. Run `npm run cap:build:ios` and open `ios/App/App.xcworkspace`. The [iOS workflow](../.github/workflows/mobile-ios.yml) checks the unsigned simulator build. Distribution needs signing.
- Test Apple Calendar, Reminders, notifications and foreground updates on an actual device. Use a private test account. Start with both exports and the inbox disabled. Enable each separately, verify its destination and check a second launch for duplicates. Revoke access to verify the error and recovery paths.
- The web build exercises layouts and local workflows. Apple integration requires the iOS app.

## Optional Nexus Cloud

Nexus Mobile runs local-first during development. Cloud-backed account features
can be enabled by the shared Nexus Cloud environment variables used by the
ecosystem build, but client-side tier values are only UX hints; server-side
account checks remain authoritative.

## Building for Release

### Android
```bash
npm run build
npx cap sync android
# Then open in Android Studio:
npx cap open android
# Build > Generate Signed Bundle/APK
```

### iOS
```bash
npm run build
npx cap sync ios
# Then open in Xcode:
npx cap open ios
# Product > Archive
```

## Key Files
- `capacitor.config.ts` — Capacitor configuration
- `src/lib/useMobile.ts` — Mobile detection hook
- `src/components/MobileNav.tsx` — Bottom navigation bar
- `src/App.tsx` — Responsive layout (mobile vs desktop)

## Notes
- Code is a read-only archive with export support.
- Bottom navigation shows 4 primary views + a "More" drawer
- Safe area insets handled automatically for notch/home bar
- Haptic feedback available via `@capacitor/haptics`
