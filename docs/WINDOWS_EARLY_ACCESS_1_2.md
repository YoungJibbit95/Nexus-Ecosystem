# Windows Early Access · Nexus Main 6.0.1 und Nexus Code 1.0.1 · ohne Authenticode

Manuelle Vorabversion für Windows x64. Nexus Main enthält die integrierten Verbesserungen an Bedienung, Darstellung und Performance. Beide Apps berücksichtigen beim Abmelden, ob die API den Widerruf tatsächlich bestätigt. Bei einer fehlenden Bestätigung bleibt die serverseitige Abmeldung ungewiss.

**Die Windows-Installer sind nicht Authenticode-signiert.** Windows und Microsoft Defender SmartScreen können vor einem unbekannten Herausgeber warnen oder die Installation blockieren. Bei einer Warnung abbrechen. Keine Schutzfunktion deaktivieren. Das Manifest und beide Prüfsummenlisten sind separat mit P-256 signiert. Diese Signaturen sind keine Microsoft-Zertifizierung.

Vor der Aktualisierung die eigene Arbeit sichern. Im isolierten Test auf Windows Server Core blieben beim Wechsel von Main 6.0.0 und Code 1.0.0 auch nach der anschließenden Deinstallation je zehn synthetische Profildateien unverändert. Das Verhalten bestehender individueller Arbeitsbereiche im laufenden Editor ist damit nicht vollständig geprüft.

| Datei | SHA-256 |
|---|---|
| `Nexus_Main_User_Setup_6.0.1.exe` | `79c6623415b6bbf2aa32de189ac144cad0960a9f68f719233db944f18b09c376` |
| `Nexus_Code_User_Setup_1.0.1.exe` | `d2edf2fdff16958ffe88ab5e27241d47e69cbeb38e6e11be36ac5b8a86a1ad01` |

Quellstand `a36fd08c94710f93867cfc0fa6ee0abade5bdaf9`. Das Tag `desktop-ea-2026.12.20-1` dokumentiert den Vertriebsstand. Für die Dateien gilt das signierte Manifest. Beim Download die SHA-256-Prüfsumme mit `Get-FileHash -Algorithm SHA256` kontrollieren. Bei Abweichungen die Datei nicht starten.

Der öffentliche Schlüssel `nexus-installer-checksums-p256-v1` hat den SHA-256-Fingerabdruck `b032253492dcd13a4e1f172d3976792d022f4ca0f1a20acd6827655ac79377bf` im SPKI-Format. Die Ausnahme für die manuelle Vorabversion gilt nur für die beiden aufgeführten Paket-Hashes. Die automatische Updateprüfung bleibt unverändert. Keine Freigabe für den stabilen Kanal oder andere Anwendungen.

## Überprüfung der Dateien

In PowerShell die Prüfsumme der gewählten Datei mit der Tabelle oben vergleichen.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\Nexus_Main_User_Setup_6.0.1.exe
Get-FileHash -Algorithm SHA256 -LiteralPath .\Nexus_Code_User_Setup_1.0.1.exe
```

Die Prüfsummenlisten und das Manifest haben jeweils eine zugehörige Datei mit der Endung `.sig`. Die P-256-Signaturen verwenden SHA-256 und Base64url-kodierte DER-Signaturen. Sie bestätigen die Integrität der Nachweise. Eine Microsoft-Zertifizierung liegt nicht vor.
