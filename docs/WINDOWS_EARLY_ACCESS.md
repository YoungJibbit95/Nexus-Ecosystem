# Windows Early Access · 13. Dezember 2026

**Nur für den manuellen Download unter Windows x64. Beide EXE-Dateien sind nicht mit Authenticode signiert.** Windows kann einen unbekannten Herausgeber anzeigen. Microsoft Defender SmartScreen kann warnen oder die Ausführung blockieren. Windows-Schutzfunktionen und Richtlinien bleiben eingeschaltet. Bei Warnungen, unklarer Herkunft oder abweichender Prüfsumme die Installation abbrechen.

Diese einmalige Freigabe gilt ausschließlich für die folgenden Dateien aus dem Build `309cff782c8d748e04c94e2e2fecd5e615970b2d`. Bereits installierte Versionen wurden nicht im Rahmen eines signierten Upgrades geprüft. Vor der Installation vorhandene Arbeitsbereiche sichern.

| Datei | SHA-256 |
|---|---|
| `Nexus_Main_User_Setup_6.0.0.exe` | `f7eaeb945bd4b031cfc65127e6cfe35b2fc7f3a507d72fed3d9cfa38f7e68ff6` |
| `Nexus_Code_User_Setup_1.0.0.exe` | `20f29878c8aa2398c66bc07273849cdf74e06581dfd46e5453f1f970044dda66` |

## Geltungsbereich

Die Ausnahme umfasst nur diese beiden Paket-Hashes unter dem Vorab-Tag `desktop-ea-2026.12.13-1`. Die Auslieferung erfolgt über die GitHub-Release-Dateien. Die automatisch erzeugten Quellarchive des Tags dokumentieren den Vertriebsstand. Maßgeblich für die Installer sind der Build-Commit und die signierten Hashes im Manifest.

Die stabile Veröffentlichung setzt weiterhin die reguläre Plattformsignatur, die geschützte Freigabe und den geprüften Pakettransfer voraus. Für diese Vorabversion gibt es keinen Eintrag im automatischen Update-Feed und keine Änderung der bisherigen Update-Verifikation. Die Ausnahme gilt weder für neue Paketbytes noch für weitere Versionen oder Plattformen.

## Integrität

In PowerShell im Downloadordner die Prüfsumme der heruntergeladenen Datei ermitteln und vollständig mit der Tabelle oben vergleichen.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\Nexus_Main_User_Setup_6.0.0.exe
Get-FileHash -Algorithm SHA256 -LiteralPath .\Nexus_Code_User_Setup_1.0.0.exe
```

Die beiden Prüfsummenlisten und `Nexus-Windows-Early-Access.json` haben jeweils eine gleichnamige Datei mit der Endung `.sig`. Diese Signaturen schützen die Nachweise. Sie bestätigen keine Microsoft-Zertifizierung und keine Vertrauensstellung des Herausgebers in Windows.

Für die unabhängige Prüfung mit Node.js den öffentlichen Schlüssel, das Manifest, die beiden Prüfsummenlisten, alle drei Signaturen und die beiden Installer im selben Ordner ablegen. Vorher den Fingerabdruck des öffentlichen Schlüssels mit einer vertrauenswürdigen Kopie vergleichen. SHA-256 des DER-kodierten SPKI von `nexus-installer-checksums-p256-v1` ist `b032253492dcd13a4e1f172d3976792d022f4ca0f1a20acd6827655ac79377bf`.

```javascript
const fs = require('node:fs')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const hash = data => crypto.createHash('sha256').update(data).digest('hex')
const key = crypto.createPublicKey(fs.readFileSync('nexus-installer-checksums-p256-v1.public.pem'))
assert.equal(hash(key.export({ type: 'spki', format: 'der' })), 'b032253492dcd13a4e1f172d3976792d022f4ca0f1a20acd6827655ac79377bf')
function verified(name) {
  const data = fs.readFileSync(name)
  const sig = Buffer.from(fs.readFileSync(name + '.sig', 'ascii').trim(), 'base64url')
  assert(crypto.verify('sha256', data, key, sig))
  return data
}
const release = JSON.parse(verified('Nexus-Windows-Early-Access.json'))
assert.equal(release.tag, 'desktop-ea-2026.12.13-1')
assert.equal(release.packages.length, 2)
for (const p of release.packages) {
  assert.equal(verified(p.checksumList).toString(), p.sha256 + '  ' + p.filename + '\n')
  assert.equal(hash(fs.readFileSync(p.filename)), p.sha256)
  console.log(p.filename, 'OK')
}
```
