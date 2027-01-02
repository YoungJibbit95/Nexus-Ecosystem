// Run from the repository root with node tools/browser-smoke/viewRegression.mjs.
// Uses the clients' Vite dependencies and Playwright from tools/cerebri-engine.
// Assets stay in memory. All external network requests are blocked.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { verifyMobile } from './dailyRegression.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const { chromium, webkit } = createRequire(new URL('../cerebri-engine/package.json', import.meta.url))('playwright')
const origin = 'http://127.0.0.1:48239'

// Use the real Main host for notes, calendar and dashboard. The Mobile run uses its complete boot path.
const mainFixture = `
  import React from 'react'
  import { createRoot } from 'react-dom/client'
  import './index.css'
  import './app/workspaceControls.css'
  import { MainViewHost } from './app/mainViewHost'
  import { useApp } from './store/appStore'
  // Hydration seeds the handbook in fresh profiles and can change the active note.
  if (!useApp.persist.hasHydrated()) {
    await new Promise(resolve => {
      const stop = useApp.persist.onFinishHydration(() => { stop(); resolve() })
    })
  }
  const now = new Date().toISOString()
  const note = { id: 'm04', title: 'Prüfnotiz', content: 'Start', tags: [], created: now, updated: now }
  useApp.setState({ notes: [note], activeNoteId: note.id, openNoteIds: [note.id] })
  const initial = location.search === '?calendar' ? 'calendar' : location.search === '?scroll' ? 'dashboard' : 'notes'
  const views = initial === 'dashboard' ? ['dashboard', 'tasks'] : [initial]
  const noop = () => {}
  function Fixture() {
    const [view, setView] = React.useState(initial)
    return <div className="nx-app-shell" data-nx-color-mode="dark" style={{ height:'100%', display:'flex', flexDirection:'column' }}>
      {initial === 'dashboard' && <nav>{views.map(id =>
        <button key={id} onClick={() => setView(id)}>{id}</button>
      )}</nav>}
      <MainViewHost view={view} mountedViews={views} availableViews={views} reducedMotion={false}
        onRequestViewChange={setView} onPrefetchView={noop} onOpenWalkthrough={noop} />
    </div>
  }
  createRoot(document.getElementById('root')).render(<Fixture/>)
`

async function bundle(mobile) {
  const client = path.join(root, mobile ? 'Nexus Mobile' : 'Nexus Main')
  const require = createRequire(path.join(client, 'package.json'))
  const { build } = await import(pathToFileURL(require.resolve('vite')))
  const { default: react } = await import(pathToFileURL(require.resolve('@vitejs/plugin-react')))
  const mainEntry = path.resolve(client, 'src/main.tsx')
  const output = await build({
    root: client, configFile: false, publicDir: false, envDir: false, logLevel: 'error',
    mode: mobile ? 'cloud-beta' : 'production',
    plugins: [react(), !mobile && {
      name: 'main-notes-fixture', enforce: 'pre',
      load(id) { if (path.resolve(id) === mainEntry) return mainFixture },
    }],
    resolve: { dedupe: ['react','react-dom'], alias: {
      '@nexus/core': path.join(root, 'packages/nexus-core/src'),
      '@nexus/api': path.join(root, 'packages/nexus-core/src/api'),
      '@': path.join(client, 'src'),
      'remotion/no-react': path.join(client, 'node_modules/remotion/dist/esm/no-react.mjs'),
      react: path.join(client, 'node_modules/react'),
      'react-dom': path.join(client, 'node_modules/react-dom'),
    } },
    build: { write: false, minify: false },
  })
  return new Map(output.output.map(file => ['/' + file.fileName, file.type === 'chunk' ? file.code : file.source]))
}

async function verifyCalendarDraft(page, url) {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto(url + '/?calendar')
  await page.locator('.nx-calendar-dayplan-button:visible').click()
  const input = page.locator('.nx-calendar-dayplan-title-input:visible')
  const types = page.locator('.nx-calendar-dayplan-entry-type-switch:visible')
  const draft = 'QA · angefangener Eintrag'
  const composer = page.locator('.nx-calendar-dayplan-composer:visible')
  const checkLayout = async () => {
    await composer.evaluate(async el => {
      await document.fonts.ready
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    const layout = await composer.evaluate(form => {
      const button = form.querySelector('button[type=submit]')
      const dialog = form.closest('.nx-calendar-dayplan-window')
      const box = form.getBoundingClientRect()
      const rect = button.getBoundingClientRect()
      const controls = Array.from(form.children, node => node.getBoundingClientRect())
      // Desktop intentionally reuses the title columns on the second row.
      const timeInput = form.querySelector('.nx-calendar-time-input')
      const time = timeInput.getBoundingClientRect()
      const split = Array.from(form.children).indexOf(timeInput)
      const separate = controls.every((r, i) => controls.slice(i+1).every(other =>
        r.bottom <= other.top + 1 || other.bottom <= r.top + 1 ||
        r.right <= other.left + 1 || other.right <= r.left + 1))
      const twoRows = split > 0 && controls.slice(0, split).every(r => r.top < controls[0].bottom && r.bottom > controls[0].top && r.bottom <= time.top + 1) &&
        controls.slice(split).every(r => r.top < time.bottom && r.bottom > time.top)
      return { separate, twoRows, form:form.clientWidth, overflow:form.scrollWidth-form.clientWidth,
        dialogOverflow:dialog.scrollWidth-dialog.clientWidth, width:rect.width,
        clipped:button.scrollWidth > button.clientWidth + 1,
        visible:rect.left >= 0 && rect.right <= innerWidth+1 &&
          button.contains(document.elementFromPoint(rect.x+rect.width/2, rect.y+rect.height/2)),
        contained:controls.every(r => r.width > 0 && r.left >= box.left-1 && r.right <= box.right+1) }
    })
    assert.ok(layout.separate && (layout.form <= 730 || layout.twoRows), JSON.stringify(layout))
    assert.ok(layout.width >= 96 && layout.visible && !layout.clipped && layout.contained &&
      layout.overflow <= 1 && layout.dialogOverflow <= 1, JSON.stringify(layout))
  }
  for (const width of [1424, 1101, 960, 760, 560, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await checkLayout()
    await input.fill(draft)
    for (const name of ['Erinnerung', 'Aufgabe', 'Aufgabe']) {
      await types.getByRole('button', { name, exact: true }).click()
      assert.equal(await input.getAttribute('aria-label'), name + ' Titel')
      assert.equal(await input.inputValue(), draft)
      await checkLayout()
      assert.ok(await input.evaluate(el => document.activeElement === el))
    }
    await page.locator('.nx-calendar-dayplan-clear-button:visible').click()
    assert.equal(await input.inputValue(), '')
    console.log('Calendar draft, focus, layout and clear', width)
  }
}

async function verifyDashboardScroll(page, url) {
  await page.setViewportSize({ width: 1440, height: 450 })
  await page.goto(url + '/?scroll')
  const panel = page.locator('[data-view=dashboard][data-active=true] .nx-dashboard-v6')
  const switchTo = id => page.locator('nav').getByRole('button', { name: id, exact: true }).click()
  const afterPaint = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await panel.locator('.nx-dashboard-widget-grid').waitFor()
  // WebKit can adjust the scroll anchor as fonts and widget rows first settle.
  await panel.evaluate(async el => {
    await document.fonts.ready
    let height = 0, stable = 0
    for (let frame = 0; frame < 60 && stable < 4; frame++) {
      await new Promise(resolve => requestAnimationFrame(resolve))
      stable = height === el.scrollHeight ? stable + 1 : 0
      height = el.scrollHeight
    }
  })
  // Returning to zero after 120 catches a stale saved offset. The two
  // nonzero positions catch an accidental reset to the default on every visit.
  for (const top of [120, 0, 64]) {
    assert.notEqual(await panel.evaluate(el => el.scrollTop), top, 'fixture must change position')
    await panel.evaluate((el, y) => { el.scrollTop = y }, top)
    await afterPaint()
    assert.equal(await panel.evaluate(el => el.scrollTop), top, 'fixture must actually scroll')
    await switchTo('tasks')
    await page.locator('[data-view=tasks][data-active=true]').waitFor()
    await panel.waitFor({ state: 'hidden' })
    await afterPaint()
    await switchTo('dashboard')
    await panel.waitFor()
    await afterPaint()
    assert.equal(await panel.evaluate(el => el.scrollTop), top, 'dashboard position lost on return')
  }
  console.log('M14 dashboard retained three scroll positions')
}

async function verifyNotes(page, url) {
  await page.goto(url)
  const host = page.locator('[data-view=notes][data-active=true]')
  await host.getByRole('button', { name: 'Schreiben', exact: true }).click()
  const editor = host.getByLabel('Markdown-Editor')
  assert.equal(await editor.inputValue(), 'Start')
  const menu = host.locator('summary[aria-label=Aktionen]')
  for (const width of [1400,1024,650,649,390]) {
    console.log('M04 notes at', width)
    await page.setViewportSize({ width, height: 824 })
    for (const [content, words, minutes] of [['','0 Wörter',0], ['eins','1 Wort',1], ['eins zwei','2 Wörter',1]]) {
      await editor.fill(content)
      await page.waitForFunction(([expected, min]) => {
        const wordCount = document.querySelector('.nx-notes-word-count')
        const r = wordCount?.getBoundingClientRect()
        return r && r.width > 0 && r.height > 0 && r.x >= 0 && r.y >= 0 &&
          r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 &&
          wordCount.textContent === expected && wordCount.title.includes(min + ' Min. Lesezeit')
      }, [words, minutes])
    }
    await menu.focus()
    await page.keyboard.press('Enter')
    assert.match(await host.locator('.nx-notes-infobox').innerText(), /2 Wörter/)
    await page.keyboard.press('Tab')
    assert.ok(await menu.evaluate(n => n.parentElement.contains(document.activeElement) && n !== document.activeElement))
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.activeElement?.matches('summary[aria-label=Aktionen]'))
    const save = host.locator('.nx-note-save')
    assert.ok(await save.evaluate(el => {
      const status = document.getElementById(el.getAttribute('aria-describedby'))
      return status?.getAttribute('role') === 'status' && !!status.textContent && !!el.getAttribute('aria-keyshortcuts')
    }))
    await save.click()
    await host.locator('.nx-note-save-group[data-state=saved]').waitFor()
    assert.equal(await editor.inputValue(), 'eins zwei')
  }
}

const mime = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html; charset=utf-8', '.svg':'image/svg+xml', '.wasm':'application/wasm' }
for (const mobile of [true,false]) {
  const assets = await bundle(mobile)
  for (const engine of [chromium,webkit]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1400, height: 844 }, hasTouch: mobile, serviceWorkers: 'block' })
      page.setDefaultTimeout(10000)
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      await page.route('**/*', route => {
        const url = new URL(route.request().url())
        const file = url.pathname === '/' ? '/index.html' : url.pathname
        if (url.origin !== origin || !assets.has(file)) return route.abort()
        return route.fulfill({ contentType: mime[path.extname(file)] || 'application/octet-stream', body: assets.get(file) })
      })
      await (mobile ? verifyMobile : verifyNotes)(page, origin)
      if (!mobile) {
        await verifyCalendarDraft(page, origin)
        await verifyDashboardScroll(page, origin)
      }
      assert.deepEqual(errors, [])
      console.log(engine.name(), mobile ? 'Mobile' : 'Notes', 'PASS')
    } finally { await browser.close() }
  }
}
