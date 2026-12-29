import { planningInstantToLocal, resolvePlanningLocal } from '../../packages/nexus-core/src/planning/planningTime.ts'
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
document.querySelector('#zone').textContent = 'Zeitzone · ' + zone
const form = document.querySelector('form')
const fields = form.elements
const message = document.querySelector('#message')
const session = document.querySelector('meta[name=session]').content
const key = 'pilot-sent-' + session
const sent = JSON.parse(sessionStorage.getItem(key) || '[]')
const state = { pending: 'Offen', saved: 'Gespeichert', dismissed: 'Abgelehnt' }
async function tool(name, args) {
  const response = await fetch('/api/pilot/tool', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pilot-Session': session },
    body: JSON.stringify({ name, arguments: args }), signal: AbortSignal.timeout(6000),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

function showTime() {
  const reminder = fields.kind.value === 'reminder'
  document.querySelector('#time').hidden = !reminder
  fields.datetime.required = reminder
  if (reminder && !fields.datetime.value) fields.datetime.value = planningInstantToLocal(new Date(Date.now() + 3600000).toISOString(), zone)
  const time = resolvePlanningLocal(fields.datetime.value, zone)
  const fold = document.querySelector('#fold')
  fold.hidden = !reminder || time.ok || time.code !== 'AMBIGUOUS_LOCAL_TIME'
  fields.occurrence.required = !fold.hidden
  fields.occurrence.replaceChildren(new Option('Zeit wählen', ''))
  if (!fold.hidden) for (const choice of time.choices) fields.occurrence.add(new Option(choice.offsetLabel, choice.instant))
}
function draw() {
  const list = document.querySelector('ul')
  list.replaceChildren()
  for (const item of sent) {
    const row = document.createElement('li')
    row.textContent = item.title
    for (const [target, status] of Object.entries(item.deliveries)) {
      const label = document.createElement('span')
      label.textContent = (target === 'main' ? 'Main' : 'Mobile') + ' · ' + state[status]
      row.append(label)
    }
    list.append(row)
  }
  if (!sent.length) list.textContent = 'Noch keine Testaufträge.'
}
async function refresh() {
  try {
    for (const item of sent) {
      if (Object.values(item.deliveries).includes('pending')) item.deliveries = (await tool('delivery_status', { id: item.id })).deliveries
    }
    draw()
  } catch { message.textContent = 'Status gerade nicht verfügbar. Bitte erneut aktualisieren.' }
}
const retryKey = 'pilot-retry-' + session
let retry = JSON.parse(sessionStorage.getItem(retryKey) || 'null')
if (retry) {
  const prior = JSON.parse(retry.payload)
  fields.title.value = prior.title
  fields.text.value = prior.content ?? prior.msg
  fields.target.value = prior.target
  fields.kind.value = prior.datetime ? 'reminder' : 'note'
  if (prior.datetime) fields.datetime.value = planningInstantToLocal(prior.datetime, zone)
  message.textContent = 'Der letzte Versand ist unbestätigt. Prüfe den Auftrag und sende ihn unverändert erneut.'
}
form.onsubmit = async event => {
  event.preventDefault()
  const button = form.querySelector('button')
  if (button.disabled) return
  const reminder = fields.kind.value === 'reminder'
  const time = reminder && resolvePlanningLocal(fields.datetime.value, zone, fields.occurrence.value)
  if (time && !time.ok) {
    message.textContent = 'Ungültige oder mehrdeutige Ortszeit. Bitte die Zeitumstellung beachten.'
    return
  }
  const args = { target: fields.target.value, title: fields.title.value,
    ...(reminder ? { msg: fields.text.value, datetime: time.instant } : { content: fields.text.value }) }
  const payload = JSON.stringify(args)
  if (retry?.payload !== payload) retry = { payload, key: crypto.randomUUID() }
  button.disabled = true
  try {
    sessionStorage.setItem(retryKey, JSON.stringify(retry))
    const result = await tool(reminder ? 'propose_reminder' : 'propose_note', { ...args, key: retry.key })
    if (!sent.some(item => item.id === result.id)) sent.unshift({ id: result.id, title: args.title, deliveries: result.deliveries })
    sessionStorage.setItem(key, JSON.stringify(sent))
    sessionStorage.removeItem(retryKey)
    retry = undefined
    draw()
    fields.title.value = fields.text.value = ''
    message.textContent = 'Im Eingang angekommen. Öffne das Ziel und bestätige den Entwurf.'
  } catch (error) {
    message.textContent = error.message === 'invalid' ? 'Bitte Titel und Zeit prüfen.' :
      error.message === 'full' ? '100 Testaufträge erreicht. Starte das Labor neu.' : 'Versand unklar. Unverändert erneut versuchen.'
  } finally { button.disabled = false }
}
fields.datetime.oninput = showTime
fields.kind.onchange = showTime
document.querySelector('#refresh').onclick = refresh
document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh() })
showTime()
if (retry) fields.occurrence.value = JSON.parse(retry.payload).datetime || ''
draw()
void refresh()
