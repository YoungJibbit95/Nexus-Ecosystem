#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export COCOAPODS_DISABLE_STATS=true npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false
umask 077
for bin in node npm xcodebuild pod; do
  command -v "$bin" >/dev/null || { echo "Bitte zuerst $bin einrichten."; exit 1; }
done
node -e 'if (Number(process.versions.node.split(".")[0]) < 24) process.exit(1)' || { echo 'Bitte Node.js 24 oder neuer installieren.'; exit 1; }
xcodebuild -version
echo 'Nexus für das iPhone vorbereiten …'
for package in packages/nexus-core 'Nexus Mobile'; do
  (cd "$package"
   fingerprint="$(shasum -a 256 package.json package-lock.json | shasum -a 256)"
   if [[ ! -f node_modules/.iphone-dependencies || "$(cat node_modules/.iphone-dependencies)" != "$fingerprint" ]]; then
     npm ci --include=dev
     printf '%s\n' "$fingerprint" > node_modules/.iphone-dependencies
   fi)
done
cd 'Nexus Mobile'
target="$(node scripts/ios-daily.mjs)"
[[ "$target" =~ ^\.nexus-iphone-[a-f0-9]{16}$ ]] || exit 1
export NEXUS_IOS_TARGET="$target" NEXUS_MOBILE_BUILD=cloud-beta
workspace="$target/App/App.xcworkspace"
project="$target/App/App.xcodeproj/project.pbxproj"
expected=com.youngjibbit95.nexus.clouddaily
./node_modules/.bin/tsc --noEmit -p tsconfig.json
./node_modules/.bin/vite build --mode cloud-beta --outDir "$target/web"
./node_modules/.bin/cap sync ios
node - "$target" <<'NODE'
const c = require('./' + process.argv[2] + '/App/App/capacitor.config.json')
if (c.appId !== 'com.youngjibbit95.nexus.clouddaily' || c.loggingBehavior !== 'none' ||
    c.server.iosScheme !== 'capacitor' || c.server.url || c.server.allowNavigation?.length) {
  throw Error('Unerwartetes iPhone-Profil')
}
NODE
[[ -f "$target/App/App/public/index.html" && -d "$workspace" ]] || exit 1
help_xcode() {
  printf '%s\n' "$1" 'In Xcode unter Signing & Capabilities dein Personal Team einstellen.' \
    'Das echte iPhone als Ziel wählen und ⌘R drücken. Gleiche App-ID und gleiches Team beibehalten.'
  open "$workspace"
  exit 0
}
[[ -f "$project" ]] || { echo 'Das Xcode-Projekt fehlt.'; exit 1; }
xcrun --find devicectl >/dev/null 2>&1 || help_xcode 'Für die automatische Installation wird devicectl benötigt.'
grep -Eq 'DEVELOPMENT_TEAM = [A-Z0-9]{10};' "$project" || help_xcode 'In diesem Projekt ist kein Entwicklungsteam gespeichert.'
scratch="$(mktemp -d "${TMPDIR:-/tmp}/nexus-daily.XXXXXXXX")"
trap 'rm -f -- "$scratch/devices.json"; rmdir "$scratch" 2>/dev/null || true' EXIT
xcrun devicectl list devices --json-output "$scratch/devices.json" >/dev/null 2>&1 || help_xcode 'Geräteliste konnte nicht gelesen werden.'
device="$(node - "$scratch/devices.json" <<'NODE'
const fs=require('node:fs')
const devices=JSON.parse(fs.readFileSync(process.argv[2],'utf8')).result.devices
const connected=devices.filter(d=>d.hardwareProperties?.deviceType==='iPhone' &&
 d.connectionProperties?.transportType==='wired' && d.connectionProperties?.pairingState==='paired')
if(connected.length===1 && /^[A-Fa-f0-9-]{16,50}$/.test(connected[0].hardwareProperties.udid))
 process.stdout.write(connected[0].hardwareProperties.udid)
NODE
)" || help_xcode 'Die angeschlossenen Geräte konnten nicht eindeutig erkannt werden.'
[[ -n "$device" ]] || help_xcode 'Bitte genau ein entsperrtes, vertrauenswürdiges iPhone per USB anschließen.'
echo "Nexus Daily auf iPhone …${device: -6} neu signieren und installieren?"
read -r -p 'Mit j bestätigen oder mit der Eingabetaste in Xcode öffnen. ' yes || yes=""
[[ "$yes" == j || "$yes" == J ]] || help_xcode 'Es wurde nichts installiert.'
build="$PWD/$target/DerivedData"
[[ ! -L "$build" ]] || exit 1
xcodebuild -workspace "$workspace" -scheme App -configuration Debug -destination "id=$device" \
  -derivedDataPath "$build" -allowProvisioningUpdates -quiet build || help_xcode 'Xcode benötigt deine Aufmerksamkeit für die Signierung.'
app="$build/Build/Products/Debug-iphoneos/App.app"
[[ -d "$app" && ! -L "$app" ]] || help_xcode 'Die erwartete App fehlt.'
[[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")" == "$expected" ]] || { echo 'Abweichende App-ID. Installation gestoppt.'; exit 1; }
[[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$app/Info.plist")" == 6 ]] || { echo 'Abweichender Build. Installation gestoppt.'; exit 1; }
codesign --verify --deep --strict "$app" || exit 1
xcrun devicectl device install app --device "$device" "$app" || help_xcode 'Installation nicht bestätigt. Bitte in Xcode prüfen.'
echo 'Nexus Daily wurde installiert. Die App auf dem iPhone öffnen und den Abgleich prüfen.'
