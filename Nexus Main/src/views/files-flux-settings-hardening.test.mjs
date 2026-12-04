import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('Files only reads the active workspace and uses its bound folder for edits', async () => {
  const [view, folder, css] = await Promise.all([
    read('./FilesView.tsx'),
    read('./files/WorkspaceFolderView.tsx'),
    read('./files/WorkspaceFiles.css'),
  ])

  assert.match(view, /useContext\(WorkspaceSessionContext\)/)
  assert.match(view, /<WorkspaceFolderView[^>]*root=\{session.directory\}/)
  assert.doesNotMatch(view, /Gesamte Bibliothek|setWorkspaceRoot|selectWorkspaceRoot/)
  assert.match(folder, /fs.readDir\(directory, false\)/)
  assert.match(folder, /fs.writeWorkspaceFile\(path, text, revision\)/)
  assert.match(css, /@media \(max-width: 850px\)/)
})

test('Flux exposes source-backed low-activity states without bulk auto-resolution', async () => {
  const [view, css] = await Promise.all([
    read('./FluxView.tsx'),
    read('./product/productOverview.css'),
  ])

  assert.match(view, /useProductOverview/)
  assert.match(view, /Lokale Quellen: Notes, Code, Tasks, Reminder und Systemereignisse/)
  assert.match(view, /Keine Einträge für diese Filter/)
  assert.match(view, /openApplicationCapture/)
  assert.match(view, /getApplicationCapture/)
  assert.doesNotMatch(view, /doneRem|moveTask|addTask|addRem\(/)
  assert.doesNotMatch(view, /resolveUrgentNow/)
  assert.doesNotMatch(view, /startTopPriorityTasks/)
  assert.match(css, /@container \(max-width: 850px\)/)
  assert.match(css, /:focus-visible/)
})

test('Settings separates accessibility and keeps details progressive on small screens', async () => {
  const [constants, panels, shell, css] = await Promise.all([
    read('./settings/settingsConstants.tsx'),
    read('./settings/SettingsModulePanels.tsx'),
    read('./settings/SettingsShell.tsx'),
    read('./settings/SettingsPolish.css'),
  ])

  assert.match(constants, /id: "accessibility"/)
  assert.match(panels, /module === "accessibility"/)
  assert.match(panels, /showAdvancedSettings \? \(/)
  assert.doesNotMatch(panels, /label="Hilfetexte anzeigen"/)
  assert.doesNotMatch(panels, /label="Farben automatisch lesbar halten"/)
  assert.doesNotMatch(panels, /label="Schnellaktionen anzeigen"/)
  assert.match(shell, /aria-current=\{active \? "page" : undefined\}/)
  assert.match(css, /position: sticky/)
  assert.match(css, /@media \(max-width: 1120px\)/)
  assert.match(css, /max-width: 460px/)
})

test('Main keeps renderer credentials out of production bundles and labels titlebar controls', async () => {
  const [app, titlebar] = await Promise.all([
    read('../App.tsx'),
    read('../components/TitleBar.tsx'),
  ])

  assert.doesNotMatch(app, /VITE_NEXUS_CONTROL_INGEST_KEY/)
  assert.match(app, /Session-Token bleibt nur bis zum Schliessen/)
  assert.match(titlebar, /Fenster schliessen/)
  assert.match(titlebar, /aria-label=\{action\.label\}/)
  assert.match(titlebar, /aria-label="Suche oeffnen"/)
})
