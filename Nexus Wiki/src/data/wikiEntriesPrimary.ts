import type { WikiEntry } from './wikiData'

export const wikiEntriesPrimary: WikiEntry[] = [
  {
    "id": "ecosystem-overview",
    "title": "Nexus Ecosystem: Apps nutzen",
    "summary": "Main und Mobile organisieren lokale Arbeit; die separate App Nexus Code bearbeitet Projektdateien. Cloud-Verfügbarkeit ist eine eigene Voraussetzung.",
    "guide": [
      {
        "title": "1. App wählen",
        "detail": "Main für Desktop-Arbeit, Mobile für Touch-Workflows und Nexus Code für Dateibearbeitung wählen."
      },
      {
        "title": "2. Lokal arbeiten",
        "detail": "Notes, Tasks, Reminders, Canvas und Files über die sichtbare Navigation öffnen."
      },
      {
        "title": "3. Grenzen beachten",
        "detail": "Code in Main/Mobile liest und exportiert alte Dateien. Account- und Cloud-Zugriff folgen der angezeigten Verfügbarkeit."
      }
    ],
    "points": [
      "Desktop und Mobile haben unterschiedliche Navigation und native Funktionen.",
      "Nexus Code benötigt einen validierten kompatiblen Account.",
      "Entwickler-Setup und Betrieb stehen in eigenen Wiki-Bereichen."
    ],
    "app": "ecosystem",
    "category": "overview",
    "audience": "user",
    "commands": [],
    "tags": [
      "usage",
      "ecosystem",
      "capability"
    ],
    "sources": [
      "docs/USER_GUIDE.md",
      "README.md"
    ]
  },
  {
    id: "ecosystem-cloud-guide",
    app: "ecosystem",
    category: "workflow",
    title: "Nexus Cloud und ChatGPT in der internen Beta",
    summary: "Die öffentlichen Windows-Installer enthalten die Cloud-Beta nicht. Du brauchst die interne Ausgabe, ein freigeschaltetes Konto und ein bestätigtes Gerät.",
    guide: [
      {
        title: "1. Workspace auswählen",
        detail: "Du kannst lokal bleiben. Zum Synchronisieren wählst du unter „Konto & Cloud“ den Workspace und bestätigst Konto und Projekt vor dem Upload."
      },
      {
        title: "2. Zweites Gerät verbinden",
        detail: "Öffne dort dasselbe Cloud-Projekt. Gleiche Namen führen lokale Projekte nicht zusammen. Prüfe bei pausiertem Abgleich den angezeigten Hinweis."
      },
      {
        title: "3. ChatGPT separat freigeben",
        detail: "Prüfe unter „Cloud & Agent“ die Inhalte und Aktionen. Gib für eine einzelne Frage möglichst nur die betreffende Notiz frei."
      }
    ],
    points: [
      "„Gesamter Workspace“ umfasst auch künftig synchronisierte Inhalte.",
      "Mit Schreibrecht kann ChatGPT freigegebene Notizen direkt ändern. Vorschläge für Aufgaben, Erinnerungen und Termine bestätigst du in Nexus.",
      "Für den Agentenchat brauchst du eine weitere Freischaltung. Eine Antwort setzt voraus, dass ChatGPT die Nachricht abruft."
    ],
    commands: [],
    tags: [
      "cloud",
      "sync",
      "chatgpt",
      "freigaben",
      "agent",
      "mobile"
    ],
    sources: [
      "docs/cloud/NEXUS-CLOUD.md",
      "docs/USER_GUIDE.md"
    ]
  },
  {
    id: 'ecosystem-setup-dev',
    title: 'Setup und Entwicklung im Ecosystem',
    app: 'ecosystem',
    category: 'ops',
    summary:
      'Das Root-Repo stellt orchestrierte Scripts fuer Setup, Build, Dev-Starts und Quality Gates bereit.',
    guide: [
      { title: '1. Setup', detail: 'Mit npm run setup werden App-Abhaengigkeiten installiert und lokale Defaults vorbereitet.' },
      { title: '2. API Quelle pruefen', detail: 'Mit npm run api:source wird angezeigt, gegen welche Hosted API/Client-Layer gearbeitet wird.' },
      { title: '3. Zielgerichtet starten', detail: 'Nutze dev:main, dev:code, dev:mobile:* oder dev:code-mobile:* je nach Surface.' },
    ],
    points: [
      'dev:all startet Main + Code als Core-Stack, optional mit private admin workspace.',
      'Mobile Apps laufen nativ ueber Capacitor Workflows.',
      'Build-Pipelines koennen optional Hosted-API-Healthchecks erzwingen.',
    ],
    commands: [
      'npm run dev:all',
      'npm run dev:all:with-control-ui',
      'npm run build:ecosystem:with-healthcheck',
    ],
    tags: ['setup', 'scripts', 'dev', 'build'],
    sources: ['package.json', 'README.md', 'docs/ENVIRONMENT.md'],
  },
  {
    id: 'runtime-live-sync-v2',
    title: 'Runtime cloud availability',
    app: 'runtime',
    category: 'runtime',
    summary:
      'cloud availability steuert Feature-Freigaben und Layout-Profile zentral ueber feature availability, layout profile und release state.',
    guide: [
      { title: '1. Feature implementieren', detail: 'Neue View-/Feature-Logik wird in App-Code umgesetzt und in VIEW_FEATURE_MAP gemappt.' },
      { title: '2. feature and layout drafts pflegen', detail: 'Im Control cloud availability Tab werden Feature- und Layout-Entwürfe gespeichert und validiert.' },
      { title: '3. release handoff', detail: 'Nach Verify und Build wird der Entwurf als Release freigegeben.' },
    ],
    points: [
      'Shared Core orchestriert effektive Views pro App.',
      'Layout-Profile steuern mobile/desktop Verhalten wie density und navigation.',
      'Compatibility Checks blockieren inkompatible Client-Versionen.',
      'Nexus Main trennt Stable, Canary und Dev im Runtime Channel und zeigt den aktiven Channel im Boot-/Release-Health-Kontext.',
    ],
    commands: ['Public client checks'],
    tags: ['live-sync', 'feature list', 'layout profile', 'release handoff', 'runtime-channel'],
    sources: ['README.md', 'docs/DEVELOPER_GUIDE.md', 'packages/nexus-core/src/liveSync.ts', 'Nexus Main/src/app/mainAppConfig.ts'],
  },
  {
    id: 'runtime-compatibility',
    title: 'Compatibility und Version Gates',
    app: 'runtime',
    category: 'runtime',
    summary:
      'Runtime validiert minClientVersion und compatMatrix pro App, bevor unsafe Views freigegeben werden.',
    guide: [
      { title: '1. Versionen setzen', detail: 'layout profile muss minClientVersion und kompatible Versionen je App korrekt pflegen.' },
      { title: '2. Builds validieren', detail: 'Vor release handoff alle App-Builds ausfuehren.' },
      { title: '3. Laufzeit pruefen', detail: 'Bei Inkompatibilitaet muessen Apps klare Hinweise und sichere Fallbacks zeigen.' },
    ],
    points: [
      'Compatibility wird nicht nur im UI, sondern in Runtime-Resolution geprueft.',
      'release handoff ohne parity-validierte Versionen erzeugt Drift-Risiko.',
      'Unsafe Views bleiben bei Konflikten gesperrt.',
    ],
    commands: ['npm run verify:ecosystem', 'npm --prefix "./Nexus Main" run build'],
    tags: ['compatibility', 'versioning', 'gates'],
    sources: ['docs/DEVELOPER_GUIDE.md', 'docs/USER_GUIDE.md'],
  },
  {
    id: 'runtime-core-view-v2',
    title: 'Core View Runtime v2',
    app: 'runtime',
    category: 'runtime',
    summary:
      'Core View Runtime v2 definiert Layout layout profile, Panel Engine und Command Registry als gemeinsame Grundlage fuer Nexus-v6-Surfaces.',
    guide: [
      { title: '1. Manifest pflegen', detail: 'Neue Views zuerst in NEXUS_VIEW_MANIFESTS mit Actions, Panels, Modes und Statussignalen modellieren.' },
      { title: '2. Layout aufloesen', detail: 'resolveNexusViewLayout und buildNexusPanelEngine liefern Shell, Inspector und Responsive-Regeln.' },
      { title: '3. Commands anbinden', detail: 'resolveNexusViewCommandRegistry liefert Enabled/Disabled-State; echte View-Handler werden pro Surface registriert.' },
    ],
    points: [
      'Layout layout profile v2 macht Desktop, Tablet und Mobile vergleichbar.',
      'Panel Engine trennt Rail, Sheet, Inline und Inspector Panels.',
      'Command Execution bleibt sicher, weil Core Disabled-State und Handler-Aufloesung zentral prueft.',
      'Nexus Main nutzt diese Runtime bereits in der NexusV6ViewShell.',
      'Main View Registry v2 speist Sidebar, Preload und Boot-Prioritaeten aus einer Quelle.',
      'Erste Shell Commands erzeugen Notes, Tasks und Reminders direkt aus der v6-Shell.',
    ],
    commands: [
      'npm --prefix "packages/nexus-core" run build',
      'npm --prefix "Nexus Main" run build',
    ],
    tags: ['runtime', 'view-manifest', 'layout-layout profile', 'commands', 'panels'],
    sources: [
      'docs/CORE_VIEW_RUNTIME_V2.md',
      'docs/MAIN_VIEW_REGISTRY_V2.md',
      'packages/nexus-core/src/views.ts',
      'Nexus Main/src/app/mainViewRegistry.ts',
    ],
  },
  {
    id: 'security-owner-signatures',
    title: 'Security Governance und Zugriffsschutz',
    app: 'control',
    category: 'security',
    summary:
      'Der Zugriff auf kritische Verwaltungsfunktionen folgt klaren Rollen- und Freigaberegeln.',
    guide: [
      { title: '1. Rollenmodell pruefen', detail: 'Administrative Rechte nur an wirklich benoetigte Accounts vergeben.' },
      { title: '2. Sicherheitsregeln aktiv halten', detail: 'Kritische Aktionen nur innerhalb definierter Governance-Access settings erlauben.' },
      { title: '3. Regelmaessig kontrollieren', detail: 'Zugriffe und Aenderungen im Security-Betrieb laufend verifizieren.' },
    ],
    points: [
      'Sicherheitsentscheidungen werden zentral und konsistent verwaltet.',
      'Least-Privilege reduziert Risiko bei Fehlkonfigurationen.',
      'Regelmaessige Reviews halten den Betrieb stabil und nachvollziehbar.',
    ],
    commands: ['Public client checks'],
    tags: ['security', 'governance', 'access-control'],
    sources: ['docs/SECURITY.md', 'docs/ENVIRONMENT.md'],
  },
  {
    id: 'security-paywall-account feature access',
    title: 'Account features und account feature access',
    app: 'control',
    category: 'security',
    summary:
      'Premium-Funktionen folgen einem klaren Account- und Tier-Modell mit Login/Upgrade-Flow.',
    guide: [
      { title: '1. Konto und Login', detail: 'Website/App fordert Login fuer Premium-Features an.' },
      { title: '2. Planstatus pruefen', detail: 'Nur berechtigte Konten erhalten Zugriff auf Premium-Bereiche.' },
      { title: '3. View-Freigabe', detail: 'Nur erlaubte Views/Funktionen werden freigeschaltet, sonst klarer Hinweis im Client.' },
    ],
    points: [
      'Die Website steuert primär den UX-Flow fuer Login und Upgrade.',
      'Autorisierung liegt in den geschuetzten Backend-Systemen.',
      'Control Account features Tab pflegt Tier-Views und User-Templates.',
      'Clients muessen Blockierungszustand sauber darstellen.',
    ],
    commands: ['Public client checks'],
    tags: ['paywall', 'tier', 'account feature access', 'access-control'],
    sources: ['docs/USER_GUIDE.md'],
  },
  {
    id: 'control-hosting-migration',
    title: 'Control Hosting Migration',
    app: 'control',
    category: 'ops',
    summary:
      'private admin workspace laeuft auf der verwalteten Infrastruktur; GitHub Pages wird fuer das oeffentliche Produktwiki genutzt.',
    guide: [
      { title: '1. Build', detail: 'private admin workspace ueber npm --prefix "private admin workspace" run build erzeugen.' },
      { title: '2. Deploy', detail: 'dist statisch unter /control ausliefern.' },
      { title: '3. Release checken', detail: 'Nach Deployment den UI-Start und die Kernnavigation validieren.' },
    ],
    points: [
      'Oeffentliche Seiten zeigen nur dokumentationsrelevante Inhalte.',
      'Interne Infrastruktur-Details bleiben in privaten Betriebsdokumenten.',
      'Deployment-Checks sind Pflicht vor Freigabe.',
    ],
    commands: ['Public client checks'],
    tags: ['hosting', 'control-ui', 'deploy'],
    sources: ['docs/CONTROL_PANEL_HOSTED_SETUP.md', 'README.md'],
  },
  {
    id: 'release-gates',
    title: 'Release Gates und release handoff Checkliste',
    app: 'ecosystem',
    category: 'ops',
    summary:
      'Vor release handoff sind Verify + Build Checks ueber alle App-Surfaces Pflicht.',
    guide: [
      { title: '1. Contracts pruefen', detail: 'verify:ecosystem muss clean laufen.' },
      { title: '2. Alle Targets bauen', detail: 'Main, Mobile, Code, Code Mobile und private admin workspace bauen.' },
      { title: '3. Erst dann freigeben', detail: 'public release handoff erst nach bestandenen Gates.' },
    ],
    points: [
      'Dieser Flow verhindert Contract Drift und Runtime-Brueche.',
      'Kompatibilitaet wird als Releasebedingung behandelt.',
      'Cross-App Paritaet ist Teil des Zielkriteriums.',
      'Die Release Ready Checklist ist der operative Startpunkt fuer RC-Freigaben.',
    ],
    commands: [
      'npm run release:gate -- --fast',
      'npm run release:gate',
      'npm run verify:ecosystem',
      'npm --prefix "./Nexus Main" run build',
      'npm --prefix "./Nexus Mobile" run build',
      'npm --prefix "./Nexus Code" run build',
      'npm --prefix "./Nexus Code Mobile" run build',
      'docs/RELEASE_READY_CHECKLIST.md',
    ],
    tags: ['release', 'verify', 'build', 'release handoff'],
    sources: ['docs/DEVELOPER_GUIDE.md', 'docs/VIEW_SMOKE_MATRIX.md', 'docs/RELEASE_READY_CHECKLIST.md'],
  },
  {
    id: 'release-view-smoke-matrix',
    title: 'Release View-Smoke-Matrix',
    app: 'ecosystem',
    category: 'ops',
    summary:
      'Die View-Smoke-Matrix dokumentiert pro Nexus-v6-View, welche UI-Flows vor einem RC sichtbar bestaetigt werden muessen.',
    guide: [
      { title: '1. Gate starten', detail: 'Zuerst release:gate ausfuehren, damit Build-, Contract- und Encoding-Basis gruen ist.' },
      { title: '2. Views smoke-testen', detail: 'Danach jede Pflichtview auf Desktop Main und Mobile anhand der Matrix oeffnen, bedienen und neu laden.' },
      { title: '3. Evidence sichern', detail: 'Screenshots oder kurze Videos pro View im RC-Evidence-Ordner ablegen und offene Risiken verlinken.' },
    ],
    points: [
      'Open, Create/Edit, Persist/Reload, Offline/API-Fallback und Touch/Keyboard sind Pflichtspalten.',
      'Animierte UI darf aktive Klickziele nicht verschieben.',
      'Premium-, Admin- und DevTools-Flaechen muessen sichtbar gegated sein.',
      'Die Matrix beweist Bedienbarkeit; sie ersetzt keine API Contract oder Attack Tests.',
    ],
    commands: [
      'npm run release:gate -- --fast',
      'npm run release:gate',
      'npm run release:gate -- --with-api-contract',
      'docs/VIEW_SMOKE_MATRIX.md',
    ],
    tags: ['release', 'smoke', 'view-qa', 'rc'],
    sources: ['docs/VIEW_SMOKE_MATRIX.md', 'docs/NEXUS_COMPLETION_PLAN.md'],
  },
  {
    id: 'release-ready-checklist',
    title: 'Release Ready Checklist',
    app: 'ecosystem',
    category: 'ops',
    summary:
      'Die Release Ready Checklist ist der zentrale RC-Ablauf fuer lokale Validierung, Installer, API-Daten, Visual Evidence, Public Docs und Security Gates.',
    guide: [
      { title: '1. Lokal validieren', detail: 'Builds, verify:ecosystem, release:gate und Wiki build:ci ausfuehren, bevor Artefakte oder Deployments freigegeben werden.' },
      { title: '2. Daten und Installer pruefen', detail: 'API-Datenhygiene, Download-Pfade, Checksums und OS-spezifische Installer-Regeln abgleichen.' },
      { title: '3. Security + Public Story abnehmen', detail: 'Admin-Gates, Remember-Me, account feature access, Website-Texte und Wiki-Links pruefen.' },
    ],
    points: [
      'Die Checkliste verbindet Build, Deploy, Security, Website und Wiki in einem Ablauf.',
      'API Contract/Attack Tests sind fuer einen public RC Pflicht.',
      'Known Issues werden bewusst neben den Gates gepflegt, damit Risiken sichtbar bleiben.',
      'Visual Evidence ist Teil der RC-Definition, nicht nur optionales Marketingmaterial.',
    ],
    commands: [
      'npm run release:gate -- --fast',
      'npm run release:gate -- --with-api-contract',
      'npm --prefix "Nexus Wiki" run build:ci',
      'docs/RELEASE_READY_CHECKLIST.md',
    ],
    tags: ['release-checklist', 'rc', 'validation', 'security', 'downloads'],
    sources: ['docs/RELEASE_READY_CHECKLIST.md', 'docs/KNOWN_ISSUES.md', 'docs/RELEASE_EVIDENCE_GUIDE.md'],
  },
  {
    id: 'release-known-issues',
    title: 'Known Issues und RC-Risiken',
    app: 'ecosystem',
    category: 'ops',
    summary:
      'Known Issues dokumentiert harte Blocker, akzeptierte interne RC-Einschraenkungen und Regeln fuer offene Risiken.',
    guide: [
      { title: '1. Blocker pruefen', detail: 'API-Datenhygiene, Contract/Attack Tests, View Evidence und Signing zuerst bewerten.' },
      { title: '2. Einschraenkungen markieren', detail: 'Interne RC-Ausnahmen wie Linux Packaging auf Windows oder Live-Payment-E2E klar benennen.' },
      { title: '3. Risiken verlinken', detail: 'Jede offene Abweichung bekommt Repro, Evidence, Owner und Akzeptanzstatus.' },
    ],
    points: [
      'Keine bekannte Luecke bleibt nur im Chat oder in lokalen Notizen.',
      'Public Release darf keine harten Known-Issue-Blocker offen haben.',
      'Secrets und private Betriebswerte werden nicht in Known Issues dokumentiert.',
      'Das Dokument ist bewusst kurz genug, um vor jedem RC wirklich gelesen zu werden.',
    ],
    commands: ['docs/KNOWN_ISSUES.md', 'docs/VIEW_SMOKE_MATRIX.md', 'docs/RELEASE_READY_CHECKLIST.md'],
    tags: ['known-issues', 'risk', 'rc', 'release-readiness'],
    sources: ['docs/KNOWN_ISSUES.md', 'docs/NEXUS_COMPLETION_PLAN.md'],
  },
  {
    id: 'release-signing-notarization',
    title: 'Signing und Notarization Runbook',
    app: 'ecosystem',
    category: 'ops',
    summary:
      'Das Signing Runbook trennt interne unsigned RCs von public Releases mit Zertifikaten, macOS Notarization und SHA256SUMS.',
    guide: [
      { title: '1. RC-Modus waehlen', detail: 'Interne RCs duerfen warnend laufen; Public Releases setzen signing_required=true und notarize_macos=true.' },
      { title: '2. Secrets pruefen', detail: 'macOS, Windows und Android Secrets vor dem Installer-Build ueber verify-signing-env validieren.' },
      { title: '3. Evidence speichern', detail: 'GitHub Run, SHA256SUMS, Notarytool Log und Signatur-Smoke im Release Evidence Ordner ablegen.' },
    ],
    points: [
      'Main und Code nutzen macOS Hardened Runtime mit account feature access.',
      'macOS DMGs koennen per notarytool eingereicht und danach gestapled werden.',
      'Windows und Android Signing bleiben secret-gated statt hardcoded.',
      'Checksums werden mit den Installer-Artefakten hochgeladen.',
    ],
    commands: [
      'npm run verify:signing',
      'npm run verify:signing:required',
      'npm run release:gate -- --signing-required',
      'docs/SIGNING_AND_NOTARIZATION.md',
    ],
    tags: ['signing', 'notarization', 'installers', 'release', 'checksums'],
    sources: ['docs/SIGNING_AND_NOTARIZATION.md', 'docs/RELEASE_READY_CHECKLIST.md'],
  },
  {
    id: 'release-visual-evidence-guide',
    title: 'Visual Evidence Guide fuer Main, Mobile, Code und Control',
    app: 'ecosystem',
    category: 'ops',
    summary:
      'Der Visual Evidence Guide definiert, welche Screenshots und kurzen Videos pro Surface gesammelt werden, damit UI-Qualitaet beweisbar bleibt.',
    guide: [
      { title: '1. Surface-Set abdecken', detail: 'Main, Mobile, Code, Code Mobile, Control, Website und Wiki bekommen eigene Evidence-Ordner.' },
      { title: '2. Pflichtbilder aufnehmen', detail: 'Dashboard/Notes/Tasks/Canvas, Mobile Login/Settings, Code Editor/Problems und Control cloud availability/Account features dokumentieren.' },
      { title: '3. Quality Bar anwenden', detail: 'Content-Space, stabile Klickziele, Light Theme Kontrast, Empty/Error States und Secret-Freiheit pruefen.' },
    ],
    points: [
      'Screenshots sind Release-Beweise und duerfen lesbar gross sein.',
      'Videos sind sinnvoll fuer Canvas Move/Zoom, Drag/Drop, Mobile Navigation und Terminal/Run-Loops.',
      'Evidence folgt einer festen Ordner- und Dateinamensstruktur.',
      'Jedes Bild wird vor Public Upload auf private Daten und Tokens geprueft.',
    ],
    commands: ['docs/RELEASE_EVIDENCE_GUIDE.md', 'docs/release-evidence/<version>/rc-log.md'],
    tags: ['visual-evidence', 'screenshots', 'qa', 'main', 'mobile', 'code', 'control'],
    sources: ['docs/RELEASE_EVIDENCE_GUIDE.md', 'docs/VIEW_SMOKE_MATRIX.md'],
  },
  {
    id: 'release-completion-plan',
    title: 'Completion Plan und Release Roadmap',
    app: 'ecosystem',
    category: 'ops',
    summary:
      'Der Completion Plan bleibt die grosse Arbeitsliste fuer UI, API, Packaging, Security und Public Docs bis zum Nexus v6 RC.',
    guide: [
      { title: '1. Status lesen', detail: 'Ampel, Blocker, Phase-Liste und Naechste-konkrete-Arbeitsliste zeigen den echten Release-Stand.' },
      { title: '2. Arbeitspaket waehlen', detail: 'Grosse Schritte bevorzugen: Datenhygiene, Contract Tests, View-Smokes, Signing oder UI-Shell-Extraktion.' },
      { title: '3. Nach Umsetzung streichen', detail: 'Erledigte Punkte im Completion Plan markieren und passende Wiki-/Checklist-Links aktualisieren.' },
    ],
    points: [
      'Der Plan ersetzt kein Issue-Board, gibt aber den aktuellen Release-Pfad vor.',
      'Wiki, Website und InfoView muessen nach groesseren Feature-Schritten synchron bleiben.',
      'Definition of Done bleibt: Builds, Gates, Secrets, Smokes, Signing und ehrliche Public Docs.',
    ],
    commands: ['docs/NEXUS_COMPLETION_PLAN.md', 'docs/RELEASE_READY_CHECKLIST.md', 'docs/KNOWN_ISSUES.md'],
    tags: ['completion-plan', 'roadmap', 'release', 'todo'],
    sources: ['docs/NEXUS_COMPLETION_PLAN.md'],
  },
  {
    id: "main-dashboard-guide",
    app: "main",
    category: "view",
    title: "Dein Tag im Dashboard",
    summary: "Sieh nach, welche Aufgabe als Nächstes ansteht und wann du Zeit dafür hast.",
    guide: [
      {
        title: "1. Nächsten Schritt prüfen",
        detail: "Unter „Nächster Schritt“ siehst du einen Vorschlag, wenn passende Aufgaben vorliegen. Im leeren Workspace kannst du mit „Neue Notiz“ beginnen."
      },
      {
        title: "2. Agenda öffnen",
        detail: "Unter „Als Nächstes“ führt „Heutige Agenda“ zum Tagesplan. Prüfe dort Arbeitsblöcke und Termine."
      },
      {
        title: "3. Widgets anpassen",
        detail: "Wähle „Widgets anpassen“ und blende die Übersichten ein, die du im Alltag brauchst."
      }
    ],
    points: [
      "Eine Aufgabe kann bis Freitag fällig sein, auch wenn du schon am Mittwoch daran arbeitest.",
      "Die Zahlen in den Widgets beziehen sich auf den geöffneten Workspace."
    ],
    commands: [],
    tags: [
      "dashboard",
      "today layer",
      "widgets"
    ],
    sources: [
      "Nexus Main/src/views/DashboardView.tsx",
      "docs/USER_GUIDE.md"
    ]
  },
  {
    id: "main-notes-guide",
    app: "main",
    category: "view",
    title: "Von der Projektnotiz zur Aufgabe",
    summary: "Halte Entscheidungen und offene Fragen zusammen. Die Aufgabe führt dich später zur ursprünglichen Notiz zurück.",
    guide: [
      {
        title: "1. Notiz öffnen",
        detail: "Wähle „Notizen“ und suche nach dem Projekttitel. Mit „Neue Notiz“ beginnst du eine eigene Gliederung."
      },
      {
        title: "2. Fortschritt darstellen",
        detail: "Öffne „Magic“ und wähle den Fortschrittsblock. Gib jedem Eintrag einen Namen und einen Wert. Prüfe die Balken in der Vorschau."
      },
      {
        title: "3. Aufgabe ableiten",
        detail: "Prüfe, welche Notiz geöffnet ist. „Aufgabe aus Notiz“ in der Werkzeugleiste legt die Aufgabe mit Bezug zu dieser Quelle an."
      }
    ],
    points: [
      "Die Balken zeigen die Werte aus der Notiz. Sie sagen nichts über den Entwicklungsstand von Nexus aus.",
      "In der Aufgabe kannst du über die Quelle nachlesen, warum der Schritt nötig ist.",
      "Über „Ansicht“ wechselst du zwischen Bearbeitung und Vorschau."
    ],
    commands: [
      "Ctrl+S",
      "Ctrl+B",
      "Ctrl+I",
      "Ctrl+K",
      "Ctrl+Z",
      "Ctrl+Y",
      "Tab"
    ],
    tags: [
      "notes",
      "editor",
      "preview",
      "autosave",
      "tags",
      "magic",
      "markdown",
      "fortschritt"
    ],
    sources: [
      "Nexus Main/src/views/NotesView.tsx",
      "docs/USER_GUIDE.md"
    ]
  },
  {
    id: 'main-notes-magic-menu-guide',
    title: 'Nexus Main: Notes Magic Menue Guide',
    app: 'main',
    category: 'view',
    summary:
      'Das Magic Menue erzeugt strukturierte Markdown Snippets (List, Alert, Progress, Timeline, Grid, Card, Details, Badge) per UI.',
    guide: [
      { title: '1. Cursorposition sichern', detail: 'Im Editor den Zielbereich markieren, dann Magic Button klicken.' },
      { title: '2. Element waehlen', detail: 'Typ links auswaehlen und Felder im Formular fuellen.' },
      { title: '3. Vorschau pruefen und einfuegen', detail: 'Snippet Preview kontrollieren, dann in die Notiz einfuegen.' },
    ],
    points: [
      'Modal laedt lazy fuer bessere Initialperformance.',
      'Selection wird vor dem Oeffnen gespeichert und nach Insert wiederhergestellt.',
      'Badge nutzt Inline Syntax fuer schnelle Hervorhebungen.',
      'Details/Toggle nutzt `nexus-details`, damit im Editor kein rohes HTML landet.',
    ],
    commands: ['Magic Button in Notes Toolbar', 'ESC zum Schliessen'],
    tags: ['magic-menu', 'widgets', 'markdown-builder'],
    sources: ['Nexus Main/src/views/notes/NotesMagicModal.tsx', 'Nexus Main/src/views/NotesView.tsx'],
    markdownSnippets: [
      {
        label: 'nexus-list',
        description: 'Label/Detail Zeilen',
        snippet: '```nexus-list\nAlpha | Erster Punkt\nBeta | Zweiter Punkt\n```',
      },
      {
        label: 'nexus-alert',
        description: 'info/success/warning/error',
        snippet: '```nexus-alert\nwarning\nWichtige Warnung fuer das Team.\n```',
      },
      {
        label: 'badge inline',
        description: 'Inline Badge Syntax',
        snippet: '`b:Nexus|magic`',
      },
      {
        label: 'nexus-details',
        description: 'Aufklappbare Details ohne HTML im Editor',
        snippet: '```nexus-details\nMehr anzeigen\nDetailtext, Links oder Checklisten hier ergaenzen.\n```',
      },
    ],
  },
  {
    id: 'main-notes-markdown-reference',
    title: 'Nexus Main: Notes Markdown Referenz',
    app: 'main',
    category: 'markdown',
    summary:
      'Notes unterstuetzt Standard Markdown (inkl. Tabellen) sowie Nexus Custom Renderer fuer Widgets und Inline Badges.',
    guide: [
      { title: '1. Basissyntax schreiben', detail: 'Headings, Listen, Tabellen, Zitate, Links und Code wie gewohnt nutzen.' },
      { title: '2. Nexus Blöcke nutzen', detail: 'Fenced code blocks mit language nexus-* fuer strukturierte Widgets verwenden.' },
      { title: '3. Preview validieren', detail: 'Im Split/Preview Modus Renderausgabe und Lesbarkeit pruefen.' },
    ],
    points: [
      'Toolbar erzeugt schnell H2, Bold, Italic, Strikethrough, Quote, List, Table und Horizontal Rule.',
      'Inline Code rendert special badge syntax b:label|variant.',
      'Widget Renderers: list, alert, progress, timeline, grid, card, details.',
      'Details/Toggle bleibt Markdown-only ueber `nexus-details` und rendert erst in Preview/Canvas als aufklappbarer Bereich.',
    ],
    commands: ['Ctrl/Cmd+B', 'Ctrl/Cmd+I', 'Ctrl/Cmd+K', 'Ctrl/Cmd+S', 'Ctrl/Cmd+Z', 'Ctrl/Cmd+Y', 'Tab'],
    tags: ['markdown', 'notes', 'syntax', 'widgets'],
    sources: ['Nexus Main/src/views/NotesView.tsx', 'Nexus Main/src/views/notes/NotesMagicRenderers.tsx'],
    markdownSnippets: [
      {
        label: 'Tabellen',
        description: 'GFM Tabellen',
        snippet: '| Feld | Wert |\n| --- | --- |\n| Status | aktiv |\n| Owner | Product |',
      },
      {
        label: 'nexus-list',
        description: 'Zweispaltige Label/Detail Liste',
        snippet: '```nexus-list\nScope | v2 rollout\nOwner | Product + Eng\nBudget | TBD\n```',
      },
      {
        label: 'nexus-alert',
        description: 'Hinweisboxen (info/success/warning/error/magic)',
        snippet: '```nexus-alert\ninfo\nControl release handoff nur nach verify + build ausfuehren.\n```',
      },
      {
        label: 'Progress',
        description: 'Mehrere Fortschrittsbalken',
        snippet: '```nexus-progress\nFrontend | 80\nBackend | 65\nTests | 40\n```',
      },
      {
        label: 'Timeline',
        description: 'Roadmap Verlauf',
        snippet: '```nexus-timeline\nW1 | Discovery\nW2 | Build\nW3 | QA\nW4 | Release\n```',
      },
      {
        label: 'nexus-grid',
        description: 'Mehrspaltiges Raster mit Zeileninhalten',
        snippet: '```nexus-grid\n2\nAPI\nUI\nQA\nRollout\n```',
      },
      {
        label: 'nexus-card',
        description: 'Card mit Bild URL, Titel, Beschreibung',
        snippet: '```nexus-card\nhttps://images.unsplash.com/photo-1462331940025-496dfbfc7564?w=1200 | Nexus Milestone | release readiness complete.\n```',
      },
      {
        label: 'nexus-details',
        description: 'Aufklappbarer Bereich fuer Zusatzinfos',
        snippet: '```nexus-details\nRelease Notes\n- Build geprueft\n- Smoke offen\n- Rollout nach API Health\n```',
      },
      {
        label: 'Inline Badge',
        description: 'Inline Marker fuer Statushinweise',
        snippet: '`b:Premium|success` und `b:Blocked|error`',
      },
      {
        label: 'Taskliste',
        description: 'Standard Markdown Task Checks',
        snippet: '- [x] Release Build\n- [ ] Control release handoff\n- [ ] Post-Deploy Smoke',
      },
    ],
  },
  {
    id: 'main-markdown-widget-atlas-v5',
    title: 'Markdown Widget Atlas v6: Notes + Canvas',
    app: 'main',
    category: 'markdown',
    summary:
      'Aktuelle Gesamtkarte fuer Standard-Markdown, Notes Magic Widgets und Canvas-spezifische Markdown Nodes inklusive nexus-kanban.',
    guide: [
      { title: '1. Surface waehlen', detail: 'Notes fuer lange Dokumente, Guides und Wissensseiten nutzen; Canvas fuer visuelle Projektknoten und Boards nutzen.' },
      { title: '2. Blocktyp bewusst setzen', detail: 'Fenced code blocks mit exakter Sprache nexus-* schreiben, damit der passende Nexus Renderer greift.' },
      { title: '3. Lesbarkeit pruefen', detail: 'Notes im Split/Preview Modus kontrollieren; Canvas Nodes mit Zoom/Fit und Node-Groesse gegenpruefen.' },
    ],
    points: [
      'Standard Markdown bleibt Basis: Headings, Tabellen, Tasklisten, Zitate, Links, Code und horizontale Trenner.',
      'Notes Magic Widgets: nexus-list, nexus-alert, nexus-progress, nexus-timeline, nexus-grid, nexus-card, nexus-details plus Inline Badge Syntax.',
      'Canvas ergaenzt diese Darstellung um kompakte PM-Nodes und nexus-kanban fuer Sprint- und Standup-Boards.',
      'Alle Widgets sind textbasiert, kopierbar und dadurch gut fuer README-, InfoView- und Wiki-Handoff geeignet.',
    ],
    commands: ['Notes Toolbar -> Magic', 'Notes View -> Split/Preview', 'Canvas -> Markdown Node', 'canvas template sprint'],
    tags: [
      'markdown-atlas',
      'notes-magic',
      'canvas-markdown',
      'nexus-list',
      'nexus-alert',
      'nexus-progress',
      'nexus-timeline',
      'nexus-grid',
      'nexus-card',
      'nexus-details',
      'nexus-kanban',
    ],
    sources: [
      'Nexus Main/src/views/NotesView.tsx',
      'Nexus Main/src/views/notes/NotesMagicRenderers.tsx',
      'packages/nexus-core/src/canvas/CanvasMagicRenderers.tsx',
      'Nexus Main/docs/GUIDES.md',
    ],
    markdownSnippets: [
      {
        label: 'Markdown Basis fuer Guides',
        description: 'Saubere Struktur fuer InfoView, Notes und Wiki-Content.',
        snippet: '# Mission\n\n> Warum diese Arbeit wichtig ist.\n\n## Checkliste\n- [x] Scope definiert\n- [ ] Review offen\n\n| Bereich | Status |\n| --- | --- |\n| Notes | aktiv |\n| Canvas | aktiv |',
      },
      {
        label: 'nexus-alert Varianten',
        description: 'Hinweise fuer Info, Erfolg, Warnung oder Risiko.',
        snippet: '```nexus-alert\nsuccess\nRelease Gate bestanden. Build, Verify und Smoke sind gruen.\n```',
      },
      {
        label: 'nexus-progress Statuspack',
        description: 'Mehrere Fortschritte fuer Sprint, Release oder Migration.',
        snippet: '```nexus-progress\nDesign | 90\nImplementation | 72\nQA | 48\nDocs | 65\n```',
      },
      {
        label: 'nexus-timeline Roadmap',
        description: 'Lineare Roadmap in Notes oder Canvas Nodes.',
        snippet: '```nexus-timeline\nNow | Stabilisierung\nNext | Mobile Parity\nLater | Release release handoff\n```',
      },
      {
        label: 'nexus-grid Feature Map',
        description: 'Kompaktes Raster fuer View-/Feature-Gruppen.',
        snippet: '```nexus-grid\n3\nDashboard\nNotes\nTasks\nReminders\nCanvas\nFiles\n```',
      },
      {
        label: 'nexus-card Produktbeleg',
        description: 'Card fuer Milestones, Decisions oder Produktbeweise.',
        snippet: '```nexus-card\nhttps://images.unsplash.com/photo-1446776811953-b23d57bd21aa?w=1200 | Render Pipeline | Measure, Resolve, Allocate, Commit, Cleanup.\n```',
      },
      {
        label: 'nexus-details Release Notizen',
        description: 'Aufklappbare Zusatzinfos ohne rohes HTML im Markdown.',
        snippet: '```nexus-details\nQA Details\n- Notes Enter Smoke bestanden\n- Toolbar Inserts pruefen\n- Preview und Canvas gegenlesen\n```',
      },
      {
        label: 'nexus-kanban Canvas Sprint',
        description: 'Canvas-spezifischer Board-Block fuer Sprint-/Standup-Nodes.',
        snippet: '```nexus-kanban\nTodo | Wiki Markdown Refresh\nDoing | Mobile Overflow Check\nReview | Build + Search Smoke\nDone | Push GitHub Pages\n```',
      },
      {
        label: 'Inline Badge',
        description: 'Kleine Statusmarker in laufendem Text.',
        snippet: '`b:Ready|success` `b:Blocked|error` `b:Review|warning` `b:Magic|magic`',
      },
    ],
  },
  {
    "id": "main-code-view-guide",
    "title": "Main / Mobile: Code-Archiv",
    "summary": "Vorhandene Code-Dateien durchsuchen, lesen und exportieren. Im Archiv gibt es keinen Editor und keine Ausführung.",
    "guide": [
      {
        "title": "1. Datei finden",
        "detail": "Nach Dateinamen suchen und den Quelltext aufklappen."
      },
      {
        "title": "2. Exportieren",
        "detail": "Eine Datei herunterladen oder das gesamte Archiv mit Code- und Ordnerdaten als JSON sichern."
      },
      {
        "title": "3. Separat bearbeiten",
        "detail": "Exportierte Einzeldateien in einen gewählten Ordner legen und diesen in Nexus Code öffnen; Archiv-JSON ist kein automatischer Projektimport."
      }
    ],
    "points": [
      "Der Export löscht vorhandene Daten nicht.",
      "Code-Daten bleiben in lokaler Speicherung und unterstützten Workspace-Snapshots/Backups enthalten.",
      "Nexus Code ist eine separate Desktop-App mit CodeMirror und einfachem Befehlsrunner.",
      "Das Archiv verspricht weder Run/Preview noch Sandbox oder Output-History."
    ],
    "app": "main",
    "category": "view",
    "audience": "user",
    "commands": [
      "Search file names",
      "Source preview",
      "Download file",
      "Export archive JSON"
    ],
    "tags": [
      "usage",
      "main",
      "capability"
    ],
    "sources": [
      "Nexus Main/src/views/CodeView.tsx",
      "Nexus Mobile/src/views/CodeView.tsx",
      "Nexus Main/src/views/codeArchive.ts",
      "docs/USER_GUIDE.md"
    ]
  },
  {
    id: "main-tasks-guide",
    app: "main",
    category: "view",
    title: "Eine Notiz im Aufgabenboard auswählen",
    summary: "Wenn du im Board beginnst, wählst du die Quelle selbst. Beim Ableiten aus einer Notiz übernimmt Nexus sie automatisch.",
    guide: [
      {
        title: "1. Spalte wählen",
        detail: "Öffne „Aufgaben“ und verwende das Plus in der Spalte „To Do“. Der Dialog „New Task“ öffnet sich."
      },
      {
        title: "2. Quelle auswählen",
        detail: "Gib der Aufgabe einen Titel. Wähle im Bereich „Details“ unter „Linked Note“ die passende Notiz aus."
      },
      {
        title: "3. Verbindung prüfen",
        detail: "Speichere mit „Create Task“. Öffne die Aufgabe erneut und prüfe, ob die Quelle zur richtigen Notiz führt."
      }
    ],
    points: [
      "„No linked note“ bedeutet, dass noch keine Quelle ausgewählt ist.",
      "„Neuer Task“ oberhalb des Boards öffnet in dieser Version den Planungseditor der Agenda.",
      "Aufgaben laufen im Board durch „To Do“, „In Progress“ und „Done“. Priorität, Tags und Teilaufgaben helfen beim Sortieren und Bearbeiten."
    ],
    commands: [],
    tags: [
      "tasks",
      "kanban",
      "subtasks",
      "deadlines",
      "linked note",
      "quelle"
    ],
    sources: [
      "Nexus Main/src/views/TasksView.tsx",
      "Nexus Main/src/views/planning/MainAgendaWorkspace.tsx",
      "docs/USER_GUIDE.md"
    ]
  },
  {
    id: "main-agenda-guide",
    app: "main",
    category: "workflow",
    title: "Zeit für eine Aufgabe einplanen",
    summary: "Die Frist ist Freitag. Du möchtest am Mittwoch eine halbe Stunde daran arbeiten. Dafür legst du einen Arbeitsblock an.",
    guide: [
      {
        title: "1. Agenda öffnen",
        detail: "Wähle im Kalender „Zeit einplanen“. Dafür brauchst du eine vorhandene Aufgabe."
      },
      {
        title: "2. Dauer und Beginn setzen",
        detail: "Wähle die Aufgabe, gib 30 Minuten ein und setze den Beginn auf Mittwoch. Prüfe den Tag und die Uhrzeit."
      },
      {
        title: "3. Plan prüfen",
        detail: "Prüfe mögliche Konflikte und Hinweise auf unvollständige Kalenderdaten. Wähle „Fokuszeit einplanen“ und kontrolliere anschließend den Tagesplan."
      }
    ],
    points: [
      "Das Verschieben eines Arbeitsblocks ändert die Aufgabenfrist nicht.",
      "Ein Termin ist eine feste Verpflichtung. Eine Erinnerung weist dich zu einer gewählten Zeit auf etwas hin."
    ],
    commands: [],
    tags: [
      "agenda",
      "kalender",
      "calendar",
      "planung",
      "arbeitsblock",
      "fokuszeit"
    ],
    sources: [
      "Nexus Main/src/views/planning/MainAgendaWorkspace.tsx",
      "docs/USER_GUIDE.md"
    ]
  },
  {
    id: 'main-reminders-guide',
    title: 'Nexus Main: RemindersView Guide',
    app: 'main',
    category: 'view',
    summary:
      'RemindersView organisiert zeitbasierte Erinnerungen mit Repeat, Snooze, Toast Alerts, Notes und Overdue Workflows.',
    guide: [
      { title: '1. Reminder anlegen', detail: 'Titel, Datum/Zeit und Repeat im Modal definieren.' },
      { title: '2. Quick Presets nutzen', detail: '+15m, +1h, +3h, Tomorrow und +1 week fuer schnellen Capture.' },
      { title: '3. Trigger bearbeiten', detail: 'Bei Ausloesung per Dismiss oder Snooze weiterfuehren.' },
    ],
    points: [
      'Checker prueft periodisch faellige Reminders.',
      'Toast Aktionen: Dismiss, Snooze 5m/15m/1h.',
      'Views/Filter fuer upcoming, soon, overdue, done, all.',
      'Repeat Modi: none, daily, weekly, monthly.',
      'Reminder Health fliesst in Today Layer und Workspace-Handoff als Fokus-/Risikosignal ein.',
    ],
    commands: ['Quick set buttons', 'Snooze aus Karte oder Toast', 'today'],
    tags: ['reminders', 'notifications', 'snooze', 'repeat', 'reminder-health'],
    sources: ['Nexus Main/src/views/RemindersView.tsx', 'Nexus Main/src/views/InfoView.tsx', 'packages/nexus-core/src/todayLayer.ts'],
  },
  {
    id: 'main-canvas-guide',
    title: 'Nexus Main: CanvasView Vollguide',
    app: 'main',
    category: 'view',
    summary:
      'Canvas 2.x ist ein Infinite Board mit Node-Widgets, Project-Management-Modus, Quick Packs, Minimap und Magic Builder Templates.',
    guide: [
      { title: '1. Board vorbereiten', detail: 'Canvas erstellen, Quick Add Menue nutzen und relevante Node-Typen fuer Scope/Delivery setzen.' },
      { title: '2. Struktur aufbauen', detail: 'Nodes verbinden, Snap/Grid nutzen, Layout-Mode anwenden und PM-Status/Faelligkeit pflegen.' },
      { title: '3. Navigieren und finalisieren', detail: 'Project Panel, Minimap, Focus/Fit und Magic Templates fuer Team-Readiness einsetzen.' },
    ],
    points: [
      'Node-Typen decken Content + PM-Struktur ab: project, goal, milestone, decision, risk, task, checklist u.v.m.',
      'Canvas rendert virtualisiert (visibleNodes/visibleConnections) fuer bessere Performance bei grossen Boards.',
      'Quick Packs: Starter Pack, Mindmap, Roadmap, Risk Matrix und Magic Templates.',
      'Project Panel bietet Status-Filter, Timeline, Owner/Priority/Progress und Fokusmodus.',
      'Terminal + Spotlight koennen Canvas-Commands direkt triggern (layout/template/focus).',
    ],
    commands: ['Space (hold pan)', 'Delete', 'Esc', 'Ctrl/Cmd+0', '+ / =', '-', 'G', 'F', 'P', 'Ctrl/Cmd+M'],
    tags: ['canvas', 'nodes', 'connections', 'auto-layout', 'project-brief'],
    sources: [
      'Nexus Main/src/views/CanvasView.tsx',
      'Nexus Main/src/views/canvas/components/CanvasTopBar.tsx',
      'Nexus Main/src/views/canvas/components/CanvasProjectPanel.tsx',
      'Nexus Main/src/views/canvas/components/CanvasQuickAddMenu.tsx',
      'Nexus Main/src/views/canvas/constants.ts',
    ],
  },
  {
    id: 'main-canvas-magic-menu-guide',
    title: 'Nexus Main: Canvas Magic Builder Guide',
    app: 'main',
    category: 'view',
    summary:
      'Der Canvas Magic Builder erzeugt brauchbare Projektstrukturen fuer Mindmap, Roadmap, Sprint, Risk Matrix, Decision Flow und Project Briefs.',
    guide: [
      { title: '1. Template waehlen', detail: 'Im Modal den passenden Strukturtyp auswaehlen.' },
      { title: '2. Parameter setzen', detail: 'Titel, includeNotes/includeTasks und bei Project Briefs Prompt + Depth setzen.' },
      { title: '3. Generierung ausfuehren', detail: 'Template erzeugen und anschliessend fit-view/layout anwenden.' },
    ],
    points: [
      'Template-Familien: mindmap, roadmap, sprint, risk-matrix, decision-flow und project-brief.',
      'Project Briefs nutzen Prompt + Depth (light/balanced/deep), um Goals, Milestones, Risiken und Tasks vorzustrukturieren.',
      'Auto-Layout Modi mindmap, timeline und board helfen nach der Generierung beim Aufraeumen.',
      'Project Briefs erzeugen Goals, Milestones, Risiken, Decision-Kontext und Delivery Tasks.',
      'Risk Matrix verteilt Nodes nach Impact/Wahrscheinlichkeit.',
      'Decision Flow erstellt Optionen, Tradeoff Risk und Expected Outcome.',
    ],
    commands: ['Canvas Toolbar -> Magic Builder', 'Terminal: canvas template <type> [name]'],
    tags: ['canvas-magic', 'templates', 'project-brief', 'pm'],
    sources: ['Nexus Main/src/views/canvas/CanvasMagicModal.tsx', 'Nexus Main/src/views/CanvasView.tsx'],
  },
  {
    id: 'main-canvas-markdown-reference',
    title: 'Nexus Main: Canvas Markdown Referenz',
    app: 'main',
    category: 'markdown',
    summary:
      'Markdown Nodes in Canvas rendern Nexus Blöcke fuer strukturierte Projektinformationen und Visualisierung direkt im Node.',
    guide: [
      { title: '1. Markdown Node erstellen', detail: 'Node type markdown oder Textfeld mit fenced blocks nutzen.' },
      { title: '2. Nexus Renderer einsetzen', detail: 'nexus-list/progress/alert/timeline/grid/card/details/kanban verwenden.' },
      { title: '3. Layout kombinieren', detail: 'Markdown Nodes mit goal/risk/decision nodes verbinden.' },
    ],
    points: [
      'Canvas hat eigene kompakte Renderer fuer dichte Karten.',
      'nexus-details haelt aufklappbaren Kontext auch in Projekt-Nodes lesbar.',
      'nexus-kanban ist fuer Sprint/Standup Flows verfuegbar.',
      'Ideal fuer Context Boards neben PM Nodes.',
    ],
    commands: ['canvas template sprint', 'canvas template decision'],
    tags: ['canvas', 'markdown', 'nexus-details', 'nexus-kanban', 'project-context'],
    sources: ['packages/nexus-core/src/canvas/CanvasMagicRenderers.tsx', 'Nexus Main/src/views/CanvasView.tsx'],
    markdownSnippets: [
      {
        label: 'Compact List',
        description: 'Owner/Kontext in dichten Nodes',
        snippet: '```nexus-list\nOwner | Product\nBudget | TBD\nDependencies | API, Design, QA\n```',
      },
      {
        label: 'Progress Board',
        description: 'Mehrere Delivery-Balken in einem Node',
        snippet: '```nexus-progress\nScope | 70\nReadiness | 55\nRisks mitigated | 40\n```',
      },
      {
        label: 'Timeline Board',
        description: 'Projektphasen als Node Timeline',
        snippet: '```nexus-timeline\nQ1 | Discovery\nQ2 | Build\nQ3 | QA\nQ4 | Rollout\n```',
      },
      {
        label: 'Kanban Mini',
        description: 'Standup/Flow innerhalb eines Nodes',
        snippet: '```nexus-kanban\nTodo | API Endpoint\nDoing | UI Flow\nReview | QA\n```',
      },
      {
        label: 'Risk Alert',
        description: 'Risiko-Hinweis im Node',
        snippet: '```nexus-alert\nwarning\nMitigation Owner pro kritischem Risiko definieren.\n```',
      },
      {
        label: 'Context Grid',
        description: 'Kontextfelder in Rasterform',
        snippet: '```nexus-grid\n2\nScope\nDependencies\nAssumptions\nKPIs\n```',
      },
      {
        label: 'Decision Card',
        description: 'Option inkl. Tradeoff-Meta',
        snippet: '```nexus-card\nOption A|Schneller Start|Mehr technisches Risiko\n```',
      },
      {
        label: 'Expandable Context',
        description: 'Dichte Notizen, die in einem Node lesbar bleiben',
        snippet: '```nexus-details\nDecision context\nUse this for rationale, links and follow-up checks.\n```',
      },
    ],
  },
  {
    id: 'main-files-guide',
    title: 'Nexus Main: FilesView Guide',
    app: 'main',
    category: 'view',
    summary:
      'FilesView ist die zentrale Datei- und Workspace-Ebene fuer Notes, Code, Tasks und Reminders inklusive Grid/List und Workspace Assignment.',
    guide: [
      { title: '1. Workspace strukturieren', detail: 'Workspaces mit Name/Icon/Farbe/Description anlegen.' },
      { title: '2. Items durchsuchen', detail: 'Search + Typfilter ueber alle Inhalte nutzen.' },
      { title: '3. Zuweisen und oeffnen', detail: 'Items Workspaces zuordnen und per Double Click direkt oeffnen.' },
    ],
    points: [
      'Workspace Modal unterstuetzt visuelle Icon/Farbwahl.',
      'Assign Modal erlaubt Zuordnung zu mehreren Workspaces.',
      'List und Grid Modus fuer unterschiedliche Arbeitsdichten.',
      'Workspace-Handoff verbindet Files, Dashboard und Mobile-Kontext fuer nahtlose Weiterarbeit.',
    ],
    commands: ['Double click item', 'Add to Workspace', 'Dashboard -> Handoff card'],
    tags: ['files', 'workspaces', 'search', 'assignment', 'workspace-handoff'],
    sources: ['Nexus Main/src/views/FilesView.tsx', 'Nexus Main/src/views/InfoView.tsx', 'Nexus Mobile/src/store/workspaceHandoffStore.ts'],
  },
  {
    id: 'main-flux-guide',
    title: 'Nexus Main: FluxView Guide',
    app: 'main',
    category: 'view',
    summary:
      'Flux Ops kombiniert Action Queue, Bottleneck Detection, Quick Create und Activity Stream fuer operatives Projektmanagement.',
    guide: [
      { title: '1. Queue priorisieren', detail: 'Severity/Time Sortierung und Queue-Filter auf aktuelle Engpaesse setzen.' },
      { title: '2. Ops Actions nutzen', detail: 'Resolve Urgent und Start Backlog fuer schnelle Entlastung ausfuehren.' },
      { title: '3. Stream auswerten', detail: 'Activity Filter + Search kombinieren und Trends ueber den Ops Score verfolgen.' },
    ],
    points: [
      'Action Queue fusioniert offene Tasks + Reminders und bewertet Severity dynamisch.',
      'Quick Actions erstellen Note/Code/Task/Reminder ohne View-Wechsel.',
      'Focus Mode filtert auf kritische Items und beschleunigt Incident-Handling.',
      'Activity Stream bleibt parallel filterbar (all/note/code/task/reminder).',
    ],
    commands: ['Ctrl/Cmd+F', 'Ctrl/Cmd+Shift+N/C/T/R', 'Ctrl/Cmd+Shift+D', 'Ctrl/Cmd+Shift+B', '1/2/3/4', '0', 'F', 'Esc'],
    tags: ['flux', 'ops', 'queue', 'activity-stream'],
    sources: ['Nexus Main/src/views/FluxView.tsx'],
  },
  {
    id: 'main-guided-onboarding',
    title: 'Nexus Main: Gefuehrtes Onboarding',
    app: 'main',
    category: 'workflow',
    summary:
      'Der First-Start-Walkthrough fuehrt neue Nutzer mit einer abhakbaren Setup-Checkliste durch Account, Login, Workspace, Import und die ersten Kernviews.',
    guide: [
      { title: '1. Account klaeren', detail: 'Website-Account oeffnen, Tier verstehen und anschliessend in Nexus Main anmelden.' },
      { title: '2. Workspace vorbereiten', detail: 'Files oeffnen, Workspace-Ordner festlegen und vorhandene Daten erst danach importieren.' },
      { title: '3. Erste Arbeit anlegen', detail: 'Eine Projekt-Note, eine Task/Reminder-Kombination und einen Canvas-Hub erstellen.' },
      { title: '4. Orientierung behalten', detail: 'InfoView als Handbuch merken und offene Setup-Punkte spaeter im Walkthrough nachholen.' },
    ],
    points: [
      'Die Setup-Checkliste speichert nur erledigte Task-IDs lokal, keine Accountdaten, Passwoerter, Dateipfade oder Inhalte.',
      'Jeder Checklistenpunkt kann direkt die passende View oder die Account-Seite oeffnen.',
      'Der Walkthrough bleibt bewusst freundlich und anfaengergeeignet: erst orientieren, dann arbeiten, dann polieren.',
      'Das Ecosystem-Gate prueft statisch, dass die gefuehrte Onboarding-Checkliste vorhanden bleibt.',
    ],
    commands: ['First Start', 'Settings/Info -> Walkthrough erneut oeffnen', 'localStorage: nx-main-walkthrough-setup-v1'],
    tags: ['onboarding', 'first-start', 'walkthrough', 'account', 'workspace'],
    sources: ['Nexus Main/src/components/WelcomeWalkthrough.tsx', 'docs/RELEASE_READY_CHECKLIST.md'],
  },
  {
    id: 'main-template-packs',
    title: 'Nexus Main: Template Packs',
    app: 'main',
    category: 'workflow',
    summary:
      'Template Packs sind die zentrale Starter-Kit-Schicht fuer Notes, Task Boards, Canvas Layouts, Code Snippets und Flux Workflows.',
    guide: [
      { title: '1. Kategorie waehlen', detail: 'In Info -> Template Packs zwischen Notes, Task Boards, Canvas Layouts, Code Snippets und Flux Workflows wechseln.' },
      { title: '2. Passenden Pack pruefen', detail: 'Summary, Ziel-View, Tier, Tags, Payload Preview und Quick Start lesen, bevor du kopierst.' },
      { title: '3. Markdown uebernehmen', detail: 'Copy Pack Markdown nutzen und den Starter in Notes, Tasks, Canvas, Code oder Flux als Arbeitsbasis einsetzen.' },
    ],
    points: [
      'Der Katalog liegt zentral in Nexus Main/src/app/nexusTemplatePacks.ts und ersetzt verstreute Beispieltexte durch kuratierte Startpunkte.',
      'InfoView zeigt Packs filterbar nach Kategorie und kopiert jeden Pack als Markdown.',
      'Die Packs decken Free-, Pro- und Lifetime-Pro-Kontexte ab, ohne Client-Sicherheit mit echten account feature access zu verwechseln.',
      'Der First-Start-Walkthrough verweist auf Template Packs, damit neue Nutzer schneller zu einem echten Workflow kommen.',
    ],
    commands: ['Info -> Template Packs', 'Copy pack Markdown', 'verify:ecosystem main-template-pack-feature list'],
    tags: ['templates', 'starter-kits', 'notes', 'tasks', 'canvas', 'code', 'flux'],
    sources: [
      'Nexus Main/src/app/nexusTemplatePacks.ts',
      'Nexus Main/src/views/InfoView.tsx',
      'Nexus Main/src/components/WelcomeWalkthrough.tsx',
    ],
  },
  {
    id: 'main-workspace-backup-restore',
    title: 'Nexus Main: Backup und Restore',
    app: 'main',
    category: 'workflow',
    summary:
      'Settings > Workspace enthaelt ein Backup/Restore Center fuer versionierte Workspace Snapshots mit Import Preview und Konfliktliste.',
    guide: [
      { title: '1. Backup erstellen', detail: 'Lokales Backup fuer schnelle Rollbacks speichern oder als JSON exportieren.' },
      { title: '2. Import pruefen', detail: 'Backup JSON importieren und erst Preview, Counts, neue IDs sowie Konflikte ansehen.' },
      { title: '3. Restore anwenden', detail: 'Vor dem Restore erzeugt Nexus automatisch ein before-restore Safety-Backup.' },
    ],
    points: [
      'Backups enthalten Notes, Code Files, Tasks, Reminders, Folders, Canvas Boards, Workspace Mapping, Terminal-Makros und Theme.',
      'Auth-Tokens, Passwoerter und API-Secrets werden nicht exportiert.',
      'Lokale Backups werden versioniert in IndexedDB abgelegt und auf die letzten acht Snapshots rotiert.',
      'Die Konfliktliste erkennt gleiche IDs mit geaendertem Inhalt vor dem Ersetzen lokaler Workspace-Daten.',
    ],
    commands: ['Settings -> Workspace -> Lokales Backup', 'Backup exportieren', 'Backup importieren', 'Restore anwenden'],
    tags: ['backup', 'restore', 'workspace', 'import-preview', 'indexeddb'],
    sources: [
      'Nexus Main/src/app/workspaceBackup.ts',
      'Nexus Main/src/views/settings/SettingsBackupRestorePanel.tsx',
      'Nexus Main/src/views/settings/SettingsWorkspaceModule.tsx',
    ],
  },
  {
    id: 'main-devtools-feature-flag-control',
    title: 'Nexus Main: Feature Flag Control Drafts',
    app: 'main',
    category: 'ops',
    summary:
      'DevTools enthaelt einen lokalen Feature-Flag Editor fuer feature list-Drafts, Layout-Validierung, Rollout-Planung und Audit-Vorbereitung.',
    guide: [
      { title: '1. Feature pruefen', detail: 'Im DevTools Feature-Flags-Tab ein Feature auswaehlen, Rollout, Risiko, Prozentwert und Notiz kontrollieren.' },
      { title: '2. layout profile validieren', detail: 'Layout layout profile JSON gegen Whitelist, Screens, Komponenten und minClientVersion pruefen.' },
      { title: '3. Report uebergeben', detail: 'Report exportieren oder kopieren und erst danach im optional Nexus Cloud produktiv freigeben.' },
    ],
    points: [
      'Der Editor ist lokal und sicher fuer Release-Vorbereitung, weil er keine release-Mutation ausfuehrt.',
      'feature availability, Layout Guard, Rollout-Stages und Audit Trail liegen in einem gemeinsamen Draft-State.',
      'release bleibt Server-Aufgabe mit Admin-Auth, Server-Audit und Rollback-Token.',
      'verify:ecosystem prueft die Core-Logik und den DevTools-Tab statisch mit.',
    ],
    commands: ['DevTools -> Feature Flags', 'Validate', 'Copy report', 'Export', 'Import'],
    tags: ['devtools', 'feature-flags', 'control', 'rollout', 'audit'],
    sources: [
      'Nexus Main/src/app/controlFeatureFlags.ts',
      'Nexus Main/src/views/devtools/FeatureFlagControlPanel.tsx',
      'Nexus Main/src/views/DevToolsView.tsx',
    ],
  },
  {
    id: 'main-devtools-guide',
    title: 'Nexus Main: DevTools Guide',
    app: 'main',
    category: 'view',
    summary:
      'DevTools kombiniert Visual Builder, FS-like Editor, UI Calculator, Release Health und Feature Flag Drafts fuer schnelle Frontend- und RC-Arbeit.',
    guide: [
      { title: '1. Struktur bauen', detail: 'HTML/CSS/JS Basis in integrierten Files bearbeiten.' },
      { title: '2. Styles iterieren', detail: 'Builder Controls fuer spacing, border, background, glow, blur und typo nutzen.' },
      { title: '3. Output uebernehmen', detail: 'CSS/Tailwind Snippets kopieren und in Zielprojekt einsetzen.' },
      { title: '4. Release pruefen', detail: 'Im Release-Tab Blocker, Required Checks, Evidence und Gate-Kommandos als fokussierten RC-Pass abarbeiten.' },
      { title: '5. Flags vorbereiten', detail: 'Im Feature-Flags-Tab lokale feature list-/Layout-Drafts validieren und als Report exportieren.' },
    ],
    points: [
      'Explorer erlaubt neue Dateien, Rename und Delete.',
      'Editor unterstuetzt Tab-Einrueckung und Language-spezifische Farben.',
      'Calculator deckt spacing/color/typography/layout/animation Berechnungen ab.',
      'Release Health zeigt API/Auth, View-Smokes, Packaging, Signing, Security und Evidence in einer persistenten Checkliste.',
      'Feature Flags liefert lokale Control-Drafts mit Layout Guard, Rollout Plan und Audit Trail.',
      'Support Diagnostics exportiert redigierte Runtime- und RC-Signale ohne Secrets, Inhalte, Dateipfade oder LocalStorage-Werte.',
    ],
    commands: ['Copy CSS', 'Copy Tailwind', 'New html/css/js file', 'Copy release report', 'Export release JSON', 'Feature Flags -> Validate', 'Export support diagnostics'],
    tags: ['devtools', 'builder', 'calculator', 'css', 'release-health', 'feature-flags', 'diagnostics'],
    sources: ['Nexus Main/src/views/DevToolsView.tsx', 'Nexus Main/src/views/devtools/ReleaseHealthDashboard.tsx', 'Nexus Main/src/views/devtools/FeatureFlagControlPanel.tsx', 'Nexus Main/src/views/InfoView.tsx'],
  },
  {
    id: 'main-info-view-guide',
    title: 'Nexus Main: InfoView Guide',
    app: 'main',
    category: 'view',
    summary:
      'InfoView ist das In-App-Handbuch fuer Nexus v6: App-Ueberblick, eigene View-Guide-Tabs, Changelog, Shortcuts und Release-Smokes.',
    guide: [
      { title: '1. Ueberblick lesen', detail: 'Oben klaert InfoView, was Nexus v6 ist, warum der API-Bootflow wichtig ist und wie die Shell gedacht ist.' },
      { title: '2. View-Tab oeffnen', detail: 'Jede Main-View hat einen eigenen Guide-Tab mit Bedienfolge, Qualitaetsgrenze, Release-Check und Wiki-Themen.' },
      { title: '3. Release-Check nutzen', detail: 'Vor Builds Changelog, Smoke-Check, Security-Hinweise und Copy/Paste-Referenz gegen den echten App-Stand pruefen.' },
    ],
    points: [
      'InfoView klingt absichtlich wie Produktdoku fuer Menschen, nicht wie generischer Marketingtext.',
      'Eigene Guide-Tabs decken Dashboard, Notes, Tasks, Reminders, Files, Canvas, Flux, Code, Settings, Info, DevTools und Render Diagnostics ab.',
      'Jeder Tab nennt Daily Flow, Features, Shortcuts, Qualitaetsgrenze, praktischen Tipp und passende Wiki-Themen.',
    ],
    commands: ['goto info', 'views', 'help'],
    tags: ['infoview', 'guides', 'changelog', 'shortcuts'],
    sources: ['Nexus Main/src/views/InfoView.tsx'],
  },
  {
    id: 'main-infoview-view-tabs-v6',
    title: 'Nexus Main: InfoView View-Guide-Tabs v6',
    app: 'main',
    category: 'view',
    summary:
      'Die InfoView enthaelt jetzt echte Guide-Tabs fuer jede einzelne Main-View statt nur allgemeiner Feature-Karten.',
    guide: [
      { title: '1. Tab auswaehlen', detail: 'Im Bereich View-Dokumentation die gewuenschte View anklicken: Dashboard, Notes, Tasks, Reminders, Files, Canvas, Flux, Code, Settings, Info, DevTools oder Render Diagnostics.' },
      { title: '2. Bedienfolge lesen', detail: 'Jeder Tab beschreibt die sinnvolle Reihenfolge fuer den Alltag, damit Nutzer nicht zwischen Code, Wiki und App springen muessen.' },
      { title: '3. Release-Reife pruefen', detail: 'Quality Bar und Release-Check zeigen, woran diese View vor einem RC konkret gemessen wird.' },
    ],
    points: [
      'View-Tabs sind horizontal scrollbar und bleiben kompakt.',
      'Texte sind kuerzer, direkter und handlungsnaeher geschrieben.',
      'Wiki-Themen verbinden InfoView mit den laengeren Nexus-Wiki-Eintraegen.',
      'Die Copy/Paste-Referenz bleibt fuer schnelle QA-Notizen erhalten.',
    ],
    commands: ['goto info', 'InfoView -> View Guide Tabs', 'docs search: infoview'],
    tags: ['infoview', 'view-tabs', 'docs-v6', 'release-docs'],
    sources: ['Nexus Main/src/views/InfoView.tsx', 'Nexus Wiki/src/data/wikiEntriesPrimary.ts'],
  },
  {
    id: 'main-keybind-matrix',
    title: 'Nexus Main: Keybind Matrix',
    app: 'main',
    category: 'workflow',
    summary:
      'Komplette Main-Keybind-Matrix fuer globale Navigation sowie Notes, Code, Canvas und Flux.',
    guide: [
      { title: '1. Global lernen', detail: 'Spotlight zuerst: Shift x2, Cmd/Ctrl+K, Esc.' },
      { title: '2. View-spezifisch trainieren', detail: 'Notes/Code/Canvas/Flux Keybinds pro Tagesworkflow festigen.' },
      { title: '3. Mit Terminal kombinieren', detail: 'Terminal/Spotlight als Shortcut-Bruecke zu Layouts, Templates und Quick Actions nutzen.' },
    ],
    points: [
      'Global: Shift x2 (toggle spotlight), Cmd/Ctrl+K (open), Esc (close/reset).',
      'Notes: Cmd/Ctrl+S, +B, +I, +K, +Z, +Y, Tab.',
      'Code-Archiv: Dateisuche, Quelltextansicht und Export; keine Run-/Save-Shortcuts.',
      'Canvas: Space, Delete, Esc, Cmd/Ctrl+0, +/=, -, G, F, P, Cmd/Ctrl+M.',
      'Flux: Cmd/Ctrl+F, Cmd/Ctrl+Shift+N/C/T/R, Cmd/Ctrl+Shift+D/B, 1/2/3/4, 0, F, Esc.',
      'DevTools: Tab (indent), Enter (confirm rename), Esc (cancel rename).',
      'Terminal Input: Enter execute, ArrowUp/Down history, Esc close, Ctrl+L clear.',
    ],
    commands: [
      'Shift x2',
      'Ctrl/Cmd+K',
      'Ctrl/Cmd+F',
      'Ctrl/Cmd+S',
      'Ctrl/Cmd+M',
      'Ctrl/Cmd+Shift+D',
      'Ctrl/Cmd+Shift+B',
    ],
    tags: ['keybinds', 'shortcuts', 'workflow', 'main'],
    sources: [
      'Nexus Main/src/components/NexusToolbar.tsx',
      'Nexus Main/src/views/NotesView.tsx',
      'Nexus Main/src/views/CodeView.tsx',
      'Nexus Main/src/views/CanvasView.tsx',
      'Nexus Main/src/views/FluxView.tsx',
      'Nexus Main/src/views/DevToolsView.tsx',
    ],
  },
  {
    id: 'main-settings-overview',
    title: 'Nexus Main: Settings Gesamtguide',
    app: 'main',
    category: 'settings',
    summary:
      'Settings ist der v6-Hub fuer Theme Library, Panel Backgrounds, App Backgrounds, Motion, Layout, Workspace, Editor und sicheren Theme-Import/Export.',
    guide: [
      { title: '1. Preset waehlen', detail: 'Erst ein Experience Preset oder ein Theme aus der Library anwenden, damit die Richtung stimmt.' },
      { title: '2. Sichtbar pruefen', detail: 'Panel Texture, App Background, Glow und Motion direkt in der Oberflaeche kontrollieren.' },
      { title: '3. Sicher sichern', detail: 'Theme als nexus-theme-v6.json exportieren oder importieren; layout profile-Guard und access list schuetzen eingefrorene Felder.' },
    ],
    points: [
      'Experience Presets: Focus, Balanced, Studio, Performance und Cinematic.',
      'Theme Library enthaelt deutlich abwechslungsreichere Looks wie Nexus Product Glow, Calm Linen, Obsidian Graph, Studio Neutral und High Contrast Focus.',
      'Panel Backgrounds haben echte Vorschau mit Basis-, Tint- und Pattern-Layer.',
      'Quick Toggles: reduced motion, high contrast, toolbar visibility.',
      'Workspace Reset Aktionen fuer Spotlight, Terminal und Dashboard bleiben bewusst getrennt.',
    ],
    commands: ['Save Theme', 'Export JSON', 'Import JSON'],
    tags: ['settings', 'theme', 'preview', 'profiles'],
    sources: ['Nexus Main/src/views/SettingsView.tsx', 'Nexus Main/src/views/InfoView.tsx'],
  },
  {
    id: 'main-settings-theme-glass',
    title: 'Nexus Main: Theme und Glass Tabs',
    app: 'main',
    category: 'settings',
    summary:
      'Theme Tab steuert Presets/Farben/Fonts, Glass Tab steuert Blur, Saturation, Tint, Border und Spezialeffekte.',
    guide: [
      { title: '1. Preset als Basis', detail: 'Ein Preset auswaehlen und danach gezielt Farben/Fonts anpassen.' },
      { title: '2. Glass Modus setzen', detail: 'default/frosted/crystal/neon/matte/mirror anhand Lesbarkeit und Tiefe waehlen.' },
      { title: '3. Feintuning', detail: 'Panel Blur, Border Opacity, Noise, Chromatic Aberration und Tint ausbalancieren.' },
    ],
    points: [
      'Global Font wirkt auf die gesamte App Typografie.',
      'Frosted Glass kann hohe Blur-Werte erzwingen.',
      'Border Glow und Noise Overlay sind separat steuerbar.',
    ],
    commands: ['Preset Buttons', 'Glass Mode Picker'],
    tags: ['theme', 'glass', 'blur', 'fonts'],
    sources: ['Nexus Main/src/views/SettingsView.tsx'],
  },
  {
    id: 'main-settings-glow-background',
    title: 'Nexus Main: Glow und Background Tabs',
    app: 'main',
    category: 'settings',
    summary:
      'Glow Tab steuert Leuchtverhalten (Mode/Farben/Intensitaet), Background Tab steuert App-Hintergrund, Panelmuster und Overlays.',
    guide: [
      { title: '1. Glow Basis setzen', detail: 'Glow mode, intensity, radius und spread passend zum Theme setzen.' },
      { title: '2. Farbverlauf definieren', detail: 'Glow Farbe 1/2 und Gradient Winkel abstimmen.' },
      { title: '3. Background Layering', detail: 'solid/gradient/mesh/aurora und Overlay Optionen wie vignette/scanlines kombinieren.' },
    ],
    points: [
      'Glow kann animated mit rotation speed laufen.',
      'Background kennt panelBgMode fuer Pattern-Layer.',
      'Overlay opacity hilft bei Kontrastkontrolle.',
    ],
    commands: ['Glow Modus Chips', 'Background Mode Chips'],
    tags: ['glow', 'background', 'vignette', 'mesh', 'aurora'],
    sources: ['Nexus Main/src/views/SettingsView.tsx'],
  },
  {
    id: 'main-settings-layout-workspace',
    title: 'Nexus Main: Layout und Workspace Tabs',
    app: 'main',
    category: 'settings',
    summary:
      'Layout Tab steuert Sidebar/Panel/Toolbar/Accessibility, Workspace Tab steuert Productivity Toggles und Reset Aktionen.',
    guide: [
      { title: '1. Sidebar konfigurieren', detail: 'Style, Width, Position, Labels und Accent Background setzen.' },
      { title: '2. UI Dichte abstimmen', detail: 'Panel Radius, Shadow Depth, spacing density und kompakt modus justieren.' },
      { title: '3. Workspace hygiene', detail: 'Spotlight Recents, Terminal History/Macros und Dashboard Layout bei Bedarf resetten.' },
    ],
    points: [
      'Toolbar kann mode, position, visible und height erhalten.',
      'High Contrast und Tooltips sind separat schaltbar.',
      'Workspace Tab bietet direkte Spotlight/Terminal Aktionen.',
    ],
    commands: ['Spotlight oeffnen', 'Terminal oeffnen/schliessen', 'Dashboard Layout zuruecksetzen'],
    tags: ['layout', 'workspace', 'sidebar', 'toolbar', 'qol'],
    sources: ['Nexus Main/src/views/SettingsView.tsx'],
  },
  {
    id: 'main-settings-motion-editor',
    title: 'Nexus Main: Motion und Editor Tabs',
    app: 'main',
    category: 'settings',
    summary:
      'Motion Tab steuert Animationstiefe und Accessibility, Editor Tab steuert Code- und Notes-Editor Verhalten bis zum kompletten Reset.',
    guide: [
      { title: '1. Motion Budget setzen', detail: 'Animation speed und entry style definieren.' },
      { title: '2. Effekte feinsteuern', detail: 'entry/page/hover/ripple/glow/float/border/particle toggles je nach Performanceprofil setzen.' },
      { title: '3. Editor Konsistenz sichern', detail: 'autosave, word wrap, line numbers, minimap, tab size und notes font zentral anpassen.' },
    ],
    points: [
      'Reduced Motion deaktiviert intensive Animationen.',
      'Autosave Interval ist im Editor Tab einstellbar.',
      'Settings Reset kann komplette Konfiguration auf Basiswerte bringen.',
    ],
    commands: ['Reset Settings Button'],
    tags: ['motion', 'editor', 'accessibility', 'performance'],
    sources: ['Nexus Main/src/views/SettingsView.tsx'],
  },
  {
    id: 'main-terminal-spotlight-guide',
    title: 'Nexus Main: Terminal und Spotlight Guide',
    app: 'main',
    category: 'workflow',
    summary:
      'Terminal ist eine command-driven Workflow-Schicht mit Macro-System, Undo/Redo, Canvas Integration und Spotlight Bridge.',
    guide: [
      { title: '1. Navigation', detail: 'help, views, goto und spotlight fuer schnelle App-Wechsel nutzen.' },
      { title: '2. Operative Aktionen', detail: 'new/search/stats/today/calc fuer taegliche Produktivitaet einsetzen.' },
      { title: '3. Automatisieren', detail: 'macro start/stop/run fuer wiederkehrende Kommando-Sequenzen nutzen.' },
    ],
    points: [
      'Canvas Kommandos triggern layout/template/focus Events direkt im View.',
      'Macro recursion guard blockiert Endlosschleifen.',
      'Undo/Redo verwaltet Command-Timeline separat.',
    ],
    commands: [
      'help',
      'goto <view>',
      'canvas template <type> [name]',
      'macro start <name>',
      'macro run <name>',
      'profile <focus|cinematic|compact|default>',
    ],
    tags: ['terminal', 'spotlight', 'macros', 'commands'],
    sources: ['Nexus Main/src/store/terminalStore.ts', 'Nexus Main/src/views/InfoView.tsx'],
  },
  {
    id: 'ecosystem-why-native-guide',
    title: 'Warum Nexus ruhig und konsistent wirkt',
    app: 'ecosystem',
    category: 'overview',
    summary:
      'Nexus fuehlt sich konsistent an, weil Render-, Motion- und Surface-Regeln zentral gepflegt und pro View gedrosselt werden koennen.',
    guide: [
      { title: '1. Gemeinsame Engine verstehen', detail: 'UI-Entscheidungen laufen ueber gemeinsame Render- und Motion-Bausteine statt pro View isoliert.' },
      { title: '2. Degradation statt Bruch', detail: 'Bei schwacher Hardware reduziert das System Komplexitaet qualitativ, nicht willkuerlich.' },
      { title: '3. Dokumentation synchron halten', detail: 'InfoView, Website und Wiki nutzen dieselben Begriffe und denselben Produktstand.' },
    ],
    points: [
      'Konsistenz entsteht aus Shared-Core-Regeln, nicht aus Copy/Paste-Styling.',
      'Budget- und Motion-Profile verhindern visuelle Uebersteuerung.',
      'Produkt- und Technikstory bleiben durch Docs-Sync nachvollziehbar.',
    ],
    commands: ['InfoView oeffnen', 'Render Diagnostics View pruefen', 'Wiki Suche: render / motion / diagnostics'],
    tags: ['native-feel', 'ui-engine', 'product-story'],
    sources: [
      'Nexus Main/src/views/InfoView.tsx',
      'packages/nexus-core/src/render/renderCoordinator.ts',
      'packages/nexus-core/src/motion/motionEngine.ts',
    ],
  },
  {
    id: 'runtime-render-pipeline-guide',
    title: 'Render Pipeline Guide',
    app: 'runtime',
    category: 'runtime',
    summary:
      'Die Render Pipeline verbindet Profile, Surface-Rezepte, Budget-Allokation und Commit-Diagnostics in einer festen Reihenfolge.',
    guide: [
      { title: '1. Profil aufloesen', detail: 'resolveRenderProfile bestimmt Tier, Frame-Budget und Surface-Limits pro Plattform.' },
      { title: '2. Surface-Rezept aufloesen', detail: 'resolveSurfaceRecipe kombiniert SurfaceClass + EffectClass mit Tier-Skalierung.' },
      { title: '3. Budget allokieren und committen', detail: 'allocateEffectBudget + RenderCoordinator priorisieren Dynamic/Shader/Burst und publizieren Diagnostics.' },
    ],
    points: [
      'Pipeline-Phasen: measure -> resolve -> allocate -> commit -> cleanup.',
      'Policy-State haelt Cooldowns und Stabilitaetsfenster ein.',
      'Invariants markieren Konflikte frueh, bevor UI-Zustaende driften.',
    ],
    commands: ['Render Diagnostics View', 'RenderDiagnosticsPanel (dev)'],
    tags: ['render-pipeline', 'tiers', 'budget', 'diagnostics'],
    sources: [
      'packages/nexus-core/src/render/renderProfile.ts',
      'packages/nexus-core/src/render/surfaceRecipes.ts',
      'packages/nexus-core/src/render/effectBudget.ts',
      'packages/nexus-core/src/render/renderCoordinator.ts',
    ],
  },
  {
    id: 'runtime-motion-engine-guide',
    title: 'Motion Engine Guide',
    app: 'runtime',
    category: 'runtime',
    summary:
      'Die Motion Engine steuert Motion Families, Choreografie und Degradation-Level fuer ruhige, absichtsvolle Interaktionen.',
    guide: [
      { title: '1. Motion Profile waehlen', detail: 'minimal/balanced/expressive/cinematic werden aus Theme + Runtime-Kontext aufgeloest.' },
      { title: '2. Families nutzen', detail: 'navigation, toolbar, sheet, command, status, micro, hero, content erhalten eigene Regeln.' },
      { title: '3. Degradation beachten', detail: 'full bis static-safe reduziert Intensitaet stufenweise statt abrupter Feature-Abschaltung.' },
    ],
    points: [
      'Interrupt-Access settings vermeiden hektisches Umschalten bei schnellen Interaktionen.',
      'Animation Complexity wird aus Surface-Modus und Runtime-Zustand abgeleitet.',
      'Niedriges Power- oder Reduced-Motion-Profil bleibt funktional, aber bewusst ruhiger.',
    ],
    commands: ['profile <focus|cinematic|compact|default>', 'Settings -> Motion Tab'],
    tags: ['motion-engine', 'families', 'degradation', 'animation-complexity'],
    sources: [
      'packages/nexus-core/src/motion/motionEngine.ts',
      'packages/nexus-core/src/render/effectBudget.ts',
      'Nexus Main/src/lib/motionEngine.ts',
    ],
  },
  {
    id: 'runtime-surface-effect-classes',
    title: 'Surface und Effect Classes',
    app: 'runtime',
    category: 'runtime',
    summary:
      'SurfaceClass und EffectClass bilden die technische Grammatik der Nexus UI Engine fuer Blur, Saturation und Dynamik-Capabilities.',
    guide: [
      { title: '1. SurfaceClass verstehen', detail: 'shell/panel/modal/toolbar/ios/liquid/hero/utility steuern Basisbudgets und Ladder-Wahl.' },
      { title: '2. EffectClass zuordnen', detail: 'static/backdrop/refractive-edge/liquid-interactive/shader-burst/status-highlight steuern Dynamikrechte.' },
      { title: '3. Tier-Skalierung anwenden', detail: 'Tier-spezifische Faktoren passen Blur/Saturation und Shader/Burst-Verfuegbarkeit an.' },
    ],
    points: [
      'Surface-Rezepte kapseln Budgetwerte reproduzierbar je Klasse.',
      'Effect-Capabilities sind an lowPower/reducedMotion Guardrails gebunden.',
      'Klassenwahl ist Produktentscheidung, nicht nur Stylingdetail.',
    ],
    commands: ['resolveSurfaceRecipe(surfaceClass, effectClass, profile)'],
    tags: ['surface-classes', 'effect-classes', 'ui-engine'],
    sources: [
      'packages/nexus-core/src/render/surfaceRecipes.ts',
      'packages/nexus-core/src/render/effectBudget.ts',
    ],
  },
  {
    id: 'main-render-diagnostics-guide',
    title: 'Nexus Main: Render Diagnostics View',
    app: 'main',
    category: 'view',
    summary:
      'Render Diagnostics zeigt Pipeline-Zustand, Budget-Metriken, Surface-Entscheidungen und Toolbar-Szenen-Matrix fuer gezieltes Tuning.',
    guide: [
      { title: '1. Diagnostics oeffnen', detail: 'Die diagnostics View zeigt Tier, Phase, Frame-Budget und Drop-Schaetzung in Echtzeit.' },
      { title: '2. Surface-Entscheidungen lesen', detail: 'Mode, motionCapability, animationComplexity, reason und priorityScore pro Surface analysieren.' },
      { title: '3. Ursachen eingrenzen', detail: 'Invariant Violations, Resolve/Allocate/Commit Dauer und Listener-Zeiten fuer Engpaesse nutzen.' },
    ],
    points: [
      'Dev-Panel bietet Surface Table und optionalen Bounds Overlay.',
      'Toolbar Preview Matrix simuliert Slot-Sichtbarkeit fuer mehrere Modi/Breiten.',
      'Diagnostics helfen, UI-Qualitaet auf Fakten statt Bauchgefuehl zu optimieren.',
    ],
    commands: ['goto diagnostics', 'RenderDiagnosticsPanel toggles'],
    tags: ['render-diagnostics', 'runtime-observability', 'ui-engine'],
    sources: [
      'Nexus Main/src/views/RenderDiagnosticsView.tsx',
      'Nexus Main/src/components/render/RenderDiagnosticsPanel.tsx',
      'Nexus Main/src/components/render/ToolbarPreviewMatrix.tsx',
    ],
  },
  {
    id: 'main-infoview-product-brain',
    title: 'Nexus Main: InfoView als App-Handbuch',
    app: 'main',
    category: 'view',
    summary:
      'InfoView ist die kompakte In-App Wissensschicht fuer View-Guides, Changelog, Keybinds, Release-Smokes und ehrliche Produktgrenzen.',
    guide: [
      { title: '1. Release-Kontext holen', detail: 'Changelog auf aktuelle Stabilitaets-, Performance- und UX-Aenderungen pruefen.' },
      { title: '2. View-Loop verstehen', detail: 'Guide-Tabs liefern pro Surface Kernnutzen, typische Schritte, Quality Bar und Shortcuts.' },
      { title: '3. In Workflow uebersetzen', detail: 'Terminal- und Spotlight-Kommandos direkt in den taeglichen Ablauf uebernehmen.' },
    ],
    points: [
      'InfoView bleibt bewusst dichter und handlungsnaeher als Website und Wiki.',
      'Section-Struktur und View-Tabs machen Produktwissen ohne Kontextwechsel in der App abrufbar.',
      'Guides, Keybinds, Release-Smokes und Changelog sind als zusammenhaengender Arbeitskontext aufgebaut.',
    ],
    commands: ['goto info', 'views', 'help', 'profile <focus|cinematic|compact|default>'],
    tags: ['infoview', 'product-brain', 'in-app-docs'],
    sources: ['Nexus Main/src/views/InfoView.tsx', 'Nexus Main/src/store/terminalStore.ts'],
  },
  {
    id: 'ecosystem-workflow-surface-philosophy',
    title: 'Today / Continue Workflow Surface Philosophie',
    app: 'ecosystem',
    category: 'workflow',
    summary:
      'Nexus priorisiert den naechsten sinnvollen Arbeitsschritt ueber Today Layer, Quick Capture und kommandogetriebene Continue-Flows.',
    guide: [
      { title: '1. Today Layer lesen', detail: 'Taskfristen, Verpflichtungen und Erinnerungspunkte bleiben getrennt; faellige und geplante Arbeit wird nicht doppelt gezaehlt.' },
      { title: '2. Agenda manuell verwenden', detail: 'In Main Calendar/Agenda oder Mobile Agenda Tag und Zeitzone waehlen. Arbeitsblock planen/verschieben erhaelt die Taskfrist; unbekannte Dauer wird eingegeben, unbekannte Abdeckung und Konflikte brauchen ausdrueckliche Entscheidung.' },
      { title: '3. Erfassen und Zustand uebergeben', detail: 'Shell, Dashboard und Palette oeffnen gemeinsame ungespeicherte Formulare. Bestaetigung folgt erst nach Speicherung. Vollstaendige Runtime-V2-Snapshots erhalten Planung und portable Reminder-Fakten; separater Legacy-V1-Downgrade zeigt Verluste.' },
    ],
    points: [
      'ICS-Vorschau erhaelt Original und Warnungen. Serien, Ausnahmen, Alarme und eingebettete Zeitzonen werden nicht ausgefuehrt; ein Serien-Basistermin braucht separate Zustimmung.',
      'Note-/Canvas-Kontext fokussiert bestehende Ziele; Promotion verwendet den bestehenden Task, fehlende Links bleiben zur Reparatur sichtbar.',
      'Cerebri-Produktion bleibt ausgeschaltet. Lokale Vorschauqualifikation aktiviert keinen Collector und keine automatische Planung.',
    ],
    commands: ['stats', 'today', 'new note [T]', 'new task [T]', 'new reminder [T]'],
    tags: ['today-layer', 'continue-flow', 'quick-capture', 'workspace-handoff'],
    sources: [
      'packages/nexus-core/src/planning/README.md',
      'docs/USER_GUIDE.md',
      'docs/DEVELOPER_GUIDE.md',
      'Nexus Mobile/src/store/workspaceHandoffStore.ts',
    ],
  },
  {
    id: 'ecosystem-documentation-map',
    title: 'Dokumentationslandkarte: README, InfoView, Website, Wiki',
    app: 'ecosystem',
    category: 'workflow',
    summary:
      'Die Doku ist absichtlich geschichtet: README fuer Setup, InfoView fuer In-App-Handlung, Website fuer Produktstory, Wiki fuer technische Tiefe.',
    guide: [
      { title: '1. README fuer Start und Scope', detail: 'Repo-Setup, Builds, Betriebsgrenzen und High-Level Architektur zuerst pruefen.' },
      { title: '2. InfoView fuer operative Nutzung', detail: 'In-App Guides und Keybinds fuer den unmittelbaren Workflow verwenden.' },
      { title: '3. Website + Wiki fuer Produktkontext', detail: 'Website liefert Story und Belege, Wiki liefert Referenz und Matrix-Detail.' },
    ],
    points: [
      'Alle Ebenen sollten denselben Begriffssatz fuer Views, Engine und Diagnostics verwenden.',
      'Wiki darf detaillierter sein; Website bleibt produktorientiert und beweisbar.',
      'InfoView bleibt kuerzer und handlungsnah fuer taegliche Anwendung.',
    ],
    commands: ['README lesen', 'InfoView oeffnen', 'Wiki Suche nutzen'],
    tags: ['docs-map', 'knowledge-system', 'product-intelligence'],
    sources: [
      'README.md',
      'Nexus Main/src/views/InfoView.tsx',
      'nexusproject.dev/src/App.tsx',
      'Nexus Wiki/src/pages/WikiPage.tsx',
    ],
  },
]
