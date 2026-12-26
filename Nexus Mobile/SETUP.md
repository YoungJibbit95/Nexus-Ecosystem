# Nexus Mobile — Capacitor Setup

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
