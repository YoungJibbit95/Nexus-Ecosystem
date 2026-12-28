// Optional browser qualification. Runs in a fresh context and never opens a product profile.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { startLab } from './start.mjs'

const playwright = createRequire(import.meta.url)(process.env.NEXUS_PILOT_PLAYWRIGHT || 'playwright')
const engine = process.argv[2] || 'chromium'
if (!['chromium', 'webkit'].includes(engine)) throw new Error('Choose chromium or webkit')
const lab = await startLab()
let browser
try {
  browser = await playwright[engine].launch({ headless: true, executablePath: process.env.NEXUS_PILOT_BROWSER || undefined })
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', hasTouch: true, colorScheme: 'dark' })
  ctx.setDefaultTimeout(7500)
  const errors = []
  const urls = lab.urls
  await ctx.route('**/*', route => {
    if (Object.values(urls).includes(new URL(route.request().url()).origin)) return route.continue()
    errors.push('non-lab request')
    return route.abort()
  })
  async function page(role, width, height) {
    const p = await ctx.newPage()
    p.on('pageerror', e => errors.push(e.message))
    await p.setViewportSize({ width, height })
    await p.goto(urls[role])
    return p
  }
  async function check(p, name) {
    await p.evaluate(() => Promise.all(document.getAnimations().map(anim => anim.finished.catch(() => {}))))
    if (process.env.NEXUS_PILOT_EVIDENCE) {
      await p.screenshot({ path: path.join(process.env.NEXUS_PILOT_EVIDENCE, 'pilot-' + engine + '-' + name + '.png') })
    }
    const fit = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('button')].every(b => b.offsetHeight >= 44 && b.getBoundingClientRect().right <= innerWidth + 1))
    assert.ok(fit, name + ' geometry')
  }
  const action = (p, key) => p.locator('[data-inbox-action="' + key + '"]')
  const delivery = (p, title) => p.locator('[data-delivery-id]').filter({ hasText: title })
  async function decide(p, title, intent) {
    await delivery(p, title).tap()
    await action(p, intent).tap()
    await action(p, 'confirm-' + intent).tap()
  }
  const sender = await page('sender', 760, 920)
  assert.equal(await sender.locator('a').first().getAttribute('href'), urls.main)
  await sender.selectOption('[name=target]', 'both')
  await sender.fill('[name=title]', 'Projektbesprechung')
  await sender.fill('[name=text]', 'Ideen für die nächste Version sammeln.')
  await check(sender, 'sender')
  // Simulate the server accepting an order while the sender loses the response.
  await sender.route('**/api/pilot/tool', async route => {
    const accepted = await route.fetch()
    assert.equal(accepted.status(), 200)
    await route.abort()
  }, { times: 1 })
  await sender.locator('[type=submit]').tap()
  await sender.getByText('Versand unklar.', {exact: false}).waitFor()
  await sender.reload()
  assert.equal(await sender.locator('[name=title]').inputValue(), 'Projektbesprechung')
  await sender.locator('[type=submit]').tap()
  await sender.locator('li').first().waitFor()
  await sender.selectOption('[name=kind]', 'reminder')
  await sender.fill('[name=title]', 'Angebot prüfen')
  await sender.fill('[name=text]', 'Kalkulation anhängen')
  await sender.fill('[name=datetime]', '2027-03-28T02:30')
  await sender.locator('[type=submit]').tap()
  await sender.getByText('Ungültige oder mehrdeutige Ortszeit.', { exact: false }).waitFor()
  await sender.fill('[name=datetime]', '2027-10-31T02:30')
  await sender.locator('#fold').waitFor()
  assert.equal(await sender.locator('#fold option').count(), 3)
  await sender.fill('[name=datetime]', '2027-01-08T09:00')
  await sender.locator('[type=submit]').tap()
  await sender.locator('li').nth(1).waitFor()
  const main = await page('main', 1080, 770)
  const mobile = await page('mobile', 390, 844)
  for (const p of [main, mobile]) {
    await delivery(p, 'Angebot prüfen').waitFor()
    assert.equal(await p.locator('[data-delivery-id]').count(), 2)
    await check(p, p === main ? 'main' : 'mobile')
    await action(p, 'local').tap()
    assert.equal(await p.locator('[data-inbox-local]').count(), 0)
    await action(p, 'inbox').tap()
  }
  await delivery(mobile, 'Angebot prüfen').tap()
  await check(mobile, 'review')
  await action(mobile, 'save').tap()
  await action(mobile, 'cancel').tap()
  assert.equal(await mobile.locator('[data-inbox-local]').count(), 0)
  if (await action(mobile, 'back').isVisible()) await action(mobile, 'back').tap()

  // Commit succeeds, but the outgoing acknowledgment is lost before it reaches the server.
  await mobile.route('**/api/pilot/resolve', route => route.abort(), { times: 1 })
  await decide(mobile, 'Angebot prüfen', 'save')
  await mobile.getByRole('alert').filter({ hasText: 'Lokal gespeichert' }).waitFor()
  await mobile.reload()
  await decide(mobile, 'Angebot prüfen', 'save')
  await delivery(mobile, 'Angebot prüfen').waitFor({ state: 'detached' })
  await decide(mobile, 'Projektbesprechung', 'save')
  await mobile.locator('.nxi-empty').waitFor()
  await mobile.reload()
  await action(mobile, 'local').tap()
  await mobile.locator('[data-inbox-local=reminder]').waitFor()
  assert.equal(await mobile.locator('[data-inbox-local]').count(), 2)
  assert.match(await mobile.locator('[data-inbox-local=reminder]').innerText(), /09:00/)
  await check(mobile, 'saved')
  await mobile.setViewportSize({width:320,height:568})
  await check(mobile, 'small')

  await decide(main, 'Angebot prüfen', 'dismiss')
  await delivery(main, 'Angebot prüfen').waitFor({ state: 'detached' })
  await decide(main, 'Projektbesprechung', 'save')
  await main.locator('.nxi-empty').waitFor()
  await main.reload()
  await action(main, 'local').tap()
  await main.locator('[data-inbox-local=note]').waitFor()
  assert.equal(await main.locator('[data-inbox-local]').count(), 1)
  await sender.locator('#refresh').tap()
  await sender.getByText('Main · Abgelehnt').waitFor()
  assert.equal(await sender.getByText('Mobile · Gespeichert').count(), 2)
  await check(sender, 'status')
  assert.deepEqual(errors, [])
  console.log(engine, 'OK: independent deliveries, confirmation, cancel, rejection, lost acknowledgment, reload and isolation')
} catch (error) {
  for (const context of browser?.contexts() || []) for (const p of context.pages()) {
    console.error((await p.locator('body').innerText()).slice(0, 500))
  }
  throw error
} finally {
  await browser?.close()
  lab.close()
}
