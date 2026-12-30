// Optional real-worker check in an isolated Chromium context. No account or product profile.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { start } from './smoke-server.mjs'

const { chromium } = createRequire(import.meta.url)(process.env.NEXUS_CEREBRI_PLAYWRIGHT || 'playwright')

function fixture(mobile) {
  return `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import { PlanningPanel } from '@nexus/core/planning/PlanningPanel'
      import { emptyPlanningDocument } from '@nexus/core/planning/domain'
      import '/src/views/planning/${mobile ? 'planner' : 'mainAgendaWorkspace'}.css'

      const day = '2030-07-04', timeZone = 'Europe/Berlin', updated = '2030-07-04T05:30:00.000Z'
      const tasks = [{ id: 'agenda-task', title: 'Probeaufgabe', desc: '', priority: 'mid', status: 'todo', created: updated, updated }]
      const span = (start, end) => ({ start: day + 'T' + start + ':00+02:00', end: day + 'T' + end + ':00+02:00' })
      const planning = emptyPlanningDocument('agenda-fixture')
      planning.availability = {
        coverage: location.search.includes('unknown') ? 'unknown' : 'complete', sourceIds: ['explicit-user'], timeZone,
        horizon: span('00:00', '23:59'), windows: [span('09:00', '13:00'), span('15:00', '16:00')], updatedAt: updated,
      }
      planning.events.push({ id: 'appointment', title: 'Belegt', revision: 1, allDay: false, timeZone, source: { kind: 'manual' }, ...span('09:15','09:45') })
      if (location.search === '?move') planning.blocks.push({
        id: 'existing', taskId: tasks[0].id, timeZone, revision: 1, provenance: 'manual', state: 'active',
        locked: false, acceptedIssues: [], ...span('15:00', '15:30'),
      })
      const before = JSON.stringify({ tasks, planning })
      let writes = 0
      window.unchanged = () => writes === 0 && before === JSON.stringify({ tasks, planning })
      createRoot(document.getElementById('root')).render(React.createElement(PlanningPanel, {
        editorOnly: true, selectedDay: day, timeZone, tasks, planning, reminders: [], initialTaskId: tasks[0].id,
        initialBlockId: planning.blocks[0]?.id,
        initialStart: day + 'T15:00', initialize: async () => {}, execute: async () => { writes++; throw Error('Unexpected write') },
      }))
  `
}

async function check(browser, width, height) {
  const mobile = width === 390
  const server = await start(mobile, fixture)
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, timezoneId: 'Europe/Berlin', locale: 'de-DE', serviceWorkers: 'block' })
  const errors = [], workers = []
  try {
    await server.listen()
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    await context.route('**/*', request => {
      if (new URL(request.request().url()).origin === origin) return request.continue()
      errors.push('Request outside the local fixture')
      return request.abort()
    })
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(error.message))
    page.on('worker', worker => workers.push(worker.url()))
    page.setDefaultTimeout(10000)
    await page.clock.setFixedTime(new Date('2030-07-04T06:00:00Z'))
    await page.goto(origin + '/')
    const field = label => page.getByLabel(label, { exact: true })
    const button = name => page.getByRole('button', { name, exact: true })
    const slots = page.getByTestId('cerebri-time-slots')
    const search = button('Vorschläge suchen')
    await button('Passende Zeit finden').click()
    assert.equal(await search.isDisabled(), true, 'Missing duration')
    await field('Arbeitsdauer in Minuten').fill('30')
    assert.equal(await search.isDisabled(), true, 'An explicit working window is required')
    await field('Bestätigtes Arbeitsfenster').selectOption({ index: 1 })
    await button('Zeitraum eingrenzen').click()
    await field('Frühester Beginn').fill('09:15')
    await field('Spätestes Ende').fill('10:15')
    await field('Spätestes Ende').press('Enter')
    assert.equal(workers.length, 0)
    await search.click()
    await slots.waitFor()
    assert.equal(await slots.locator('li').count(), 1)
    assert.match(await slots.innerText(), /09:45.*10:15/, 'Only the gap after the busy event fits')
    assert.ok(workers.length > 0 && workers.every(url => new URL(url).origin === origin), 'Real local worker')
    await field('Spätestes Ende').fill('11:00')
    await slots.waitFor({ state: 'detached' })
    // Hold the real module request until cancellation, independent of CPU speed.
    let release
    const hold = new Promise(resolve => { release = resolve })
    const pause = async route => { await hold; await route.continue() }
    await context.route(workers[0], pause)
    try {
      await search.click()
      await button('Abbrechen').click()
      await page.getByText('Suche abgebrochen.').waitFor()
      assert.equal(await slots.count(), 0)
    } finally {
      release()
      await context.unroute(workers[0], pause)
    }
    await search.click()
    await slots.waitFor()
    assert.equal(await slots.locator('li').count(), 3)
    await page.getByText('3 von 4 Vorschlägen', { exact: false }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
    assert.equal(await field('Planungsbeginn').inputValue(), '2030-07-04T15:00')
    await page.clock.setFixedTime(new Date('2030-07-04T07:45:00Z'))
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
    await slots.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => window.unchanged()), true)
    const workerCount = workers.length
    await page.goto(origin + '/?unknown')
    await button('Passende Zeit finden').click()
    await field('Arbeitsdauer in Minuten').fill('30')
    assert.equal(await search.isDisabled(), true, 'Unconfirmed calendar data')
    await page.goto(origin + '/?move')
    await page.getByText('Fokuszeit verschieben', { exact: true }).waitFor()
    assert.equal(await page.getByTestId('cerebri-time-finder').count(), 0, 'Moving a block cannot request suggestions')
    assert.equal(workers.length, workerCount)
    assert.deepEqual(errors, [])
    console.log(`Agenda ${width}px: local worker, opt-in, conflict, bounds, cancellation, expiry, no writes`)
  } finally {
    await context.close()
    await server.close()
  }
}

const browser = await chromium.launch({ headless: true })
try {
  await check(browser, 390, 844)
  await check(browser, 1440, 1000)
} finally { await browser.close() }
