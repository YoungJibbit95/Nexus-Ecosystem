# Nexus auf dem eigenen iPhone

Im aktuellen Nexus-Ecosystem-Ordner auf dem Mac `bash Nexus-iPhone.command` starten. Du brauchst Xcode mit iOS-Unterstützung, Node.js 24 und CocoaPods. Die Einrichtung lädt die gesperrten npm-Abhängigkeiten und erstellt ein lokales Xcode-Projekt. Die App heißt auf dem Gerät **Nexus Daily**. Die Kennung `com.youngjibbit95.nexus.clouddaily` bleibt für Updates gleich.

1. Das entsperrte iPhone per USB verbinden und dem Mac vertrauen. Falls iOS dazu auffordert, den Entwicklermodus aktivieren.
2. Beim ersten Start in Xcode den eigenen Apple Account hinzufügen, unter **App → Signing & Capabilities** dein Personal Team auswählen, das iPhone als Ziel einstellen und ⌘R drücken. Keine Store-Veröffentlichung.
3. Mit demselben Nexus-Konto wie am PC anmelden. Falls nötig das neue Gerät in Control bestätigen und dann in der App erneut anmelden. Den bestehenden Testworkspace auswählen. Die Cloud prüft die Rolle auf dem Server. Nur Developer, Admin und Owner sind freigeschaltet.
4. Eine Testnotiz am iPhone bearbeiten und am PC prüfen. Bei bestehender ChatGPT-Kopplung ist keine neue Freigabe am Telefon nötig. Für eine neue Kopplung in ChatGPT unter Plugins die eigene private App öffnen. Einmalcodes nur im Nexus-Dialog auf `nexus-api.cloud` eingeben.

Für einen vorhandenen lokalen Workspace **Lokale Workspaces öffnen** wählen.
Ohne automatischen Abgleich bleiben dessen Inhalte auf dem iPhone. Beim ersten Öffnen
oder später im Konto kann die Synchronisierung für dieses Projekt aktiviert werden.
Auf dem PC anschließend den entstandenen Cloud-Workspace öffnen. Zum Wechseln
zwischen lokalen und entfernten Projekten die Workspace-Auswahl verwenden.

Unter **Mehr → Cloud & Agent** können Admins, Owner und freigeschaltete
Abonnenten die Verbindung einrichten. Für neue Freigaben entweder **Gesamter
Workspace** oder **Einzelne Notizen und Rechte** wählen. Nach der Bestätigung
**Agentenchat öffnen**. [Berechtigungen, Speicher und Widerruf](../docs/cloud/NEXUS-CLOUD.md).

Nach einem Update oder für eine neue Signierung das Skript erneut starten. Es baut die aktuellen Webdateien und fragt bei genau einem erkannten iPhone vor der Installation nach. Bei einem geänderten nativen Projekt in Xcode erneut dasselbe Team auswählen. Die vorhandene App bis zum vollständigen Abgleich installiert lassen. Das generierte Projekt unter `Nexus Mobile/.nexus-iphone-…` bleibt lokal.
