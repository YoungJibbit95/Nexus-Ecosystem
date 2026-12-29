# Gemeinsamer Cloud-Client für Main und Mobile

`client.mts` stellt zwei getrennte Zugänge für `/api/cloud/v1` bereit. Der Import
startet keine Verbindung. Die Apps verwenden diesen Baustein noch nicht im
Produktbetrieb. Es gibt keine Abhängigkeiten, Speicherung oder Hintergrundjobs.

- `createAccountClient(request)` verwaltet Workspaces, Geräte und Freigaben.
  Nur `pairDevice` und `issueGrant` liefern das jeweilige Geheimnis einmalig.
- `createDeviceClient(request)` liest Vorschläge mit `inbox()`. Erst nach
  bestätigter lokaler Speicherung `resolve(id, 'saved')` aufrufen. Ablehnen
  erfolgt ausdrücklich über `resolve(id, 'dismissed')`.
- `pull(cursor, limit)` liest genau eine Seite, standardmäßig ab `'0'` mit
  25 Änderungen. Den Cursor unverändert mit den übernommenen Daten atomar
  lokal sichern. Die fachliche Prüfung der Inhalte bleibt Aufgabe der Apps.
  Ein `push(mutation)` bestätigt nur diesen Schreibvorgang.

Der vom Aufrufer bereitgestellte `Transport` erhält `{scope, method, path, body?}`
und liefert `{status, body}` mit bereits dekodiertem JSON. Pro Adapter genau
einen Berechtigungstyp zulassen. Der vertrauenswürdige native Host setzt Ziel,
Bearer-Header und Zeitlimit, lehnt Weiterleitungen ab und schützt Geheimnisse
vor dem Webview und Logs. Browserzugriffe mit Origin lehnt die API ab.

Fehler sind `CloudError` mit `code`. Bei `transport` oder `unavailable` kann die
App später denselben Auftrag mit unverändertem Schlüssel erneut senden.
Gerätekopplung und Freigabeerteilung bei unklarer Antwort über die Listen
prüfen. Bei `conflict` den Stand abgleichen und lokale Entwürfe behalten.
Bei `protocol` keine Daten oder Cursor übernehmen. Der Client führt weder
automatische Wiederholungen noch Konfliktauflösungen aus.

## Tests aus Nexus-Ecosystem mit Node 24 oder neuer

```sh
node --test tools/cloud-foundation/client.test.mjs
node "Nexus Main/node_modules/typescript/bin/tsc" --noEmit --strict --skipLibCheck --target es2022 --module nodenext tools/cloud-foundation/client.mts
```

Der optionale Test `node --test tools/cloud-foundation/loopback.test.mjs`
verwendet nur einen lokalen Testdienst. Dazu `NEXUS_CLOUD_TEST_ORIGIN` auf
`http://127.0.0.1:<Port>` und `NEXUS_CLOUD_TEST_BEARER` auf eine synthetische
Testsitzung setzen. Ohne beide Variablen wird er übersprungen. Nur mit
Wegwerf-Datenbank ausführen. Er widerruft beide Geräte und die Freigabe,
der Testworkspace und das Journal verbleiben in der Datenbank.
