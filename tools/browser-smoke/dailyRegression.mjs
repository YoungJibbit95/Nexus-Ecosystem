import assert from 'node:assert/strict'

// Hold the entry module back, as on a slow first WKWebView start. No workspace
// has loaded yet. The user must see progress before the app can accept input.
async function verifyColdStart(page, origin) {
  let resume
  const gate = new Promise(resolve => { resume = resolve })
  const scripts = /\/assets\/[^/]+\.js$/
  const pause = async route => { await gate; await route.fallback() }
  await page.route(scripts, pause)
  await page.clock.install()
  const loading = page.goto(origin)
  try {
    await page.locator('#root').waitFor({ state: 'attached' })
    const splash = page.getByRole('status').filter({ hasText: 'Nexus wird gestartet' })
    assert.ok(await splash.isVisible(), 'blank screen while waiting for the JS bundle')
    const retry = page.getByRole('button', { name: 'Start erneut versuchen' })
    assert.equal(await retry.count(), 0)
    await page.clock.fastForward(16000)
    await retry.waitFor()
  } finally {
    resume()
    await page.unroute(scripts, pause)
    await loading
  }
  await page.getByRole('button', { name: /Lokale Workspaces öffnen/ }).waitFor()
  assert.equal(await page.locator('#nx-start:visible').count(), 0)
  assert.equal(await page.locator('#nx-start-retry').count(), 0)
  console.log('D04 visible before JS, no recovery action during workspace initialization')
}

export async function verifyMobile(page, origin) {
  await page.addInitScript(() => {
    window.CapacitorCustomPlatform = { name: 'ios' }
    window.Capacitor = {
      PluginHeaders: [
        { name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }] },
        { name: 'NexusCloud', methods: [{ name: 'current', rtype: 'promise' }] },
      ],
      nativeCallback: () => '0',
      nativePromise: async (name, method) => {
        if (name !== 'NexusCloud' || method !== 'current') throw new Error('Unsupported mock: '+name+'.'+method)
        const policy = sessionStorage.getItem('policy')
        if (!policy) return null
        if (policy === 'offline') throw new Error('Offline')
        return { account: 'fixture', role: 'developer', expiresAt: Date.now()+60000,
          mobileViews: { canvas: policy === 'allowed', flux: policy === 'allowed' } }
      },
    }
  })
  // The only note belongs to this isolated browser context.
  const firstNote = 'Mobilprobe Januar'
  const local = page.getByRole('button', { name: /Lokale Workspaces öffnen/ })
  const dashboard = page.locator('[data-view="dashboard"][data-active=true]')
  await verifyColdStart(page, origin)
  await page.getByText(/Vor dem ersten Upload bestätigst du dein Projekt/).waitFor()
  await local.tap()
  await dashboard.waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('nx-cloud-decision-v1:local')), 'local')
  console.log('D04 local first start')
  await page.getByRole('button', { name: 'Mehr' }).tap()
  await page.locator('.nv-menu button[data-id=create]').tap()
  await page.locator('.nn-create').getByRole('button', { name: 'Notiz', exact: true }).tap()
  const capture = page.getByRole('dialog')
  await capture.getByLabel('Titel', { exact: true }).fill(firstNote)
  await capture.getByRole('button', { name: 'Speichern', exact: true }).tap()
  await capture.getByRole('button', { name: 'Öffnen', exact: true }).waitFor()
  await page.evaluate(() => sessionStorage.setItem('nx-pick-cloud', 'stale'))
  await page.reload()
  await local.tap()
  await dashboard.waitFor()
  assert.equal(await page.evaluate(() => sessionStorage.getItem('nx-pick-cloud')), null)
  console.log('D04 local after interrupted picker')

  const button = name => page.getByRole('button', { name, exact: true })
  const select = async id => {
    await button('Mehr').tap()
    await page.locator('.nv-menu button[data-id="'+id+'"]').tap()
  }
  const visible = id => page.locator('[data-view="'+id+'"][data-active=true]').waitFor()
  const policy = value => page.evaluate(v => sessionStorage.setItem('policy', v), value)
  for (const id of ['canvas', 'flux']) {
    await policy('')
    await select(id)
    await button('Nexus-Konto öffnen').waitFor()
    await button('Zurück zu „Heute“').tap()
    await policy('denied')
    await select(id)
    await button('Zurück zu „Heute“').tap()
    await dashboard.waitFor()
    await policy('offline')
    await select(id)
    await button('Erneut prüfen').waitFor()
    await policy('allowed')
    await button('Erneut prüfen').tap()
    await visible(id)
    await page.locator('nav button[data-id=dashboard]').tap()
    await dashboard.waitFor()
    await policy('denied')
    await select(id)
    await button('Zurück zu „Heute“').tap()
    await policy('allowed')
    await select('settings')
    await visible('settings')
    await select(id)
    await visible(id)
    await page.locator('nav button[data-id=dashboard]').tap()
    await dashboard.waitFor()
    console.log('D03',id)
  }

  await page.setViewportSize({ width: 375, height: 812 })
  await select('terminal')
  const prompt = page.getByLabel('Befehl', { exact: true })
  await prompt.fill('help')
  await prompt.press('Enter')
  const log = page.getByRole('log', { name: 'Terminalausgabe' })
  await log.locator('pre').first().waitFor()
  for (const [height, min] of [[812,12],[394,9]]) {
    await page.setViewportSize({ width: 375, height })
    await page.waitForFunction(([h, min]) => {
      const area = document.querySelector('.nt-log')
      const prompt = document.querySelector('input[aria-label=Befehl]')
      return area.clientHeight / parseFloat(getComputedStyle(area.querySelector('pre')).lineHeight) >= min &&
        prompt.getBoundingClientRect().bottom <= h && area.getBoundingClientRect().bottom <= prompt.getBoundingClientRect().top + 1
    }, [height, min])
  }
  await log.evaluate(el => { el.scrollTop = 90 })
  await page.setViewportSize({ width: 375, height: 348 })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.ok(Math.abs(await log.evaluate(el => el.scrollTop) - 90) < 2)
  await button('Schließen').tap()
  await page.setViewportSize({ width: 390, height: 844 })
  console.log('U02 terminal')
  const search = page.locator('.nx-dock-spotlight')
  await search.tap()
  const input = page.getByLabel('Workspace durchsuchen')
  await input.fill('Mobilprobe')
  await page.locator('.nx-spot-results .nx-result').filter({ hasText: firstNote }).waitFor()
  console.log('D04 persisted note')
  await page.evaluate(() => { document.documentElement.style.fontSize = '20px' })
  for (const [width, height] of [[320,368], [375,812], [430,422], [740,320]]) {
    await page.setViewportSize({ width, height })
    for (const [query, result] of [['xyz-not-found', '0 Treffer'], ['Mobilprobe', '1 Treffer']]) {
      await input.fill(query)
      await page.locator('.nx-spotlight [role=status]').filter({ hasText: result }).waitFor()
      await page.waitForFunction(() => {
        const rects = [...document.querySelectorAll('.nx-spotlight .nx-search-bar, .nx-spotlight .nn-tabs, .nx-spotlight p[role=status], .nx-spotlight .nx-spot-results')].map(node => node.getBoundingClientRect())
        return rects.length === 4 && rects.every(r => Math.abs(r.x-rects[0].x)<1 && r.y>=0 &&
          r.x>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 && r.height>=15)
      })
    }
  }
  await button('Schließen').tap()
  await page.waitForFunction(() => document.activeElement?.matches('.nx-dock-spotlight'))
  console.log('U03 spotlight')
  for (const [w,h] of [[320,568],[375,394],[430,586],[740,360]]) {
    await page.setViewportSize({ width: w, height: h })
    // workspaceSync creates an out-of-tree sibling. Exercise its footprint without starting sync.
    for (const view of ['dashboard', 'tasks', 'notes']) {
      await page.locator('nav button[data-id='+view+']').tap()
      await visible(view)
      for (const mode of ['working', 'offline', 'warning']) {
        const sizes = await page.evaluate(mode => {
          const panel = document.createElement('aside')
          panel.className = 'nxb-sync-panel'
          panel.dataset.client = 'mobile'
          panel.dataset.state = mode === 'working' ? mode : 'warning'
          const status = document.createElement('span')
          status.setAttribute('role','button')
          status.textContent = mode + ' · ' + 'Projekt'.repeat(60)
          panel.append(status)
          document.body.append(panel)
          const box = status.getBoundingClientRect()
          const top = document.querySelector('.nx-mobile-main').getBoundingClientRect().top
          const hits = status.contains(document.elementFromPoint(box.x + 12, box.y + 20))
          panel.remove()
          return { top, bottom:box.bottom, height:box.height, hits }
        }, mode)
        assert.ok(sizes.height >= 44 && sizes.top >= sizes.bottom && sizes.hits, JSON.stringify({ view, mode, w, h, sizes }))
      }
    }
    console.log('U01 Cloud controls',w,h)
  }
}
