'use strict'
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const fail = code => { throw Object.assign(new Error('Plan request failed'), { code }) }
const requireValue = ok => { if (!ok) fail('PLAN_INVALID') }
const validString = (v, max) => typeof v === 'string' && v.trim() && v.length <= max

const MAX_CATALOG_BYTES = 1024 * 1024
const MAX_CATALOG_ENTRIES = 512

async function readCatalog(response, signal) {
  if (!response.body) fail('PLAN_MODELS')
  // Count actual fetch bytes after decompression. Leaving the stream early
  // cancels the unread portion, even when Content-Length is missing or stale.
  const buffer = new Uint8Array(MAX_CATALOG_BYTES)
  let length = 0
  for await (const chunk of response.body) {
    signal.throwIfAborted()
    if (chunk.byteLength > buffer.length - length) fail('PLAN_SIZE')
    buffer.set(chunk, length)
    length += chunk.byteLength
  }
  signal.throwIfAborted()
  let result
  try {
    result = JSON.parse(new TextDecoder('utf-8', { fatal:true }).decode(buffer.subarray(0,length)))
  } catch {
    fail('PLAN_MODELS')
  }
  if (!Array.isArray(result?.models)) fail('PLAN_MODELS')
  if (result.models.length > MAX_CATALOG_ENTRIES) fail('PLAN_SIZE')
  return result.models
}

// Process SSE records across network and UTF-8 boundaries. Never render a
// provider error payload or present an interrupted response as an answer.
async function readReply(response, signal, report) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let buffer = '', result = '', bytes = 0
  for await (const chunk of response.body) {
    signal.throwIfAborted()
    bytes += chunk.length
    if (bytes > 4_000_000) fail('PLAN_SIZE')
    buffer += decoder.decode(chunk, { stream:true })
    let boundary
    while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
      const data = buffer.slice(0,boundary.index).split(/\r?\n/)
        .filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n')
      buffer = buffer.slice(boundary.index + boundary[0].length)
      if (!data || data === '[DONE]') continue
      const part = JSON.parse(data)
      if (part.type === 'response.completed') {
        if (!result.trim() || (part.response?.status && part.response.status !== 'completed')) fail('PLAN_INTERRUPTED')
        return result
      }
      if (['response.failed','response.incomplete','error'].includes(part.type)) {
        const code = part.code || part.response?.error?.code
        fail(/limit|quota|credit/.test(code) ? 'PLAN_LIMIT' : 'PLAN_INTERRUPTED')
      }
      if (part.type !== 'response.output_text.delta' && part.type !== 'response.refusal.delta') continue
      requireValue(typeof part.delta === 'string')
      result += part.delta
      if (result.length > 64000) fail('PLAN_SIZE')
      report(part.delta)
    }
  }
  fail('PLAN_INTERRUPTED')
}

function createPlanChat({ auth, openExternal, request = fetch }) {
  let job, catalog
  function stop() { job?.controller.abort() }

  async function invoke(op, input = {}, onDelta = () => {}) {
    if (op === 'usage') {
      await openExternal('https://chatgpt.com/settings/usage')
      return true
    }
    if (op === 'status') return auth.accountList()
    if (op === 'cancel') {
      if (job && job.key === input.key) stop()
      return true
    }
    if (op === 'logout') {
      requireValue(validString(input.id,256))
      stop()
      catalog = undefined
      return auth.logout(input.id)
    }
    if (job) fail('PLAN_BUSY')
    requireValue(validString(input.key,100))
    const { key, id } = input
    const controller = new AbortController()
    const { signal } = controller
    job = { key, controller }
    let timedOut = false
    const timeout = setTimeout(() => { timedOut = true; controller.abort() }, op === 'send' ? 120000 : op === 'models' ? 30000 : 310000)
    try {
      if (op === 'login' || op === 'switch') {
        catalog = undefined
        requireValue(input.confirm === true && ((op === 'login' && id === undefined) || validString(id,256)))
        return await (op === 'login' ? auth.login({id, signal, consent:input.consent === true}) : auth.switchAccount(id,{signal}))
      }

      requireValue((op === 'models' || op === 'send') && validString(id,256))
      const list = await auth.accountList()
      if (id !== list.active || !list.profiles.some(p => p.id === id && p.signedIn && p.planEnabled)) fail('PLAN_SCOPE')
      const sending = op === 'send'
      let body
      if (sending) {
        requireValue(input.confirm === true && validString(input.text,12000))
        requireValue(catalog?.id === id && catalog.models.some(m => m.slug === input.model))
        const messages = []
        // A project packet is always opt-in and separate from personal history.
        // Neither the planner nor model gets an execution or IPC capability.
        if (input.projectPacket !== undefined) {
          requireValue(input.confirmProject === true && !input.includeHistory &&
            validString(input.projectPacket, 64000))
          messages.push({ role:'user', content:input.projectPacket })
        }
        if (input.includeHistory === true) {
          requireValue(Array.isArray(input.history) && input.history.length <= 4)
          let count = 0
          for (const pair of input.history) {
            requireValue(validString(pair?.question,12000) && validString(pair?.answer,64000))
            count += pair.question.length + pair.answer.length
            if (count > 32000) fail('PLAN_SIZE')
            messages.push({ role:'user', content:pair.question }, { role:'assistant', content:pair.answer })
          }
        }
        messages.push({role:'user', content:input.text})
        body = JSON.stringify({ model:input.model, input:messages, store:false, stream:true })
      } else catalog = undefined

      const { token } = await auth.authorize({ id, signal })
      signal.throwIfAborted()
      const headers = { Authorization:'Bearer ' + token }
      // Never replay a send, forward credentials through redirects, or try a
      // second provider. Authentication and the model catalog are per profile.
      const res = await request('https://api.openai.com/v1/' + (sending ? 'responses' : 'models'), {
        method:sending ? 'POST' : 'GET', signal, redirect:'error',
        headers:sending ? { ...headers, 'Content-Type':'application/json', Accept:'text/event-stream' } : headers, body
      })
      signal.throwIfAborted()
      if (!res.ok) {
        await res.body?.cancel()
        if (res.status === 401) fail('PLAN_SIGN_IN')
        if (res.status === 403) fail('PLAN_SCOPE')
        if ([402,429].includes(res.status)) fail('PLAN_LIMIT')
        fail('PLAN_NETWORK')
      }
      if (sending) {
        const answer = await readReply(res,signal,onDelta)
        signal.throwIfAborted()
        return {answer}
      }
      const entries = await readCatalog(res,signal)
      signal.throwIfAborted()
      const models = entries.filter(m => m?.visibility === 'list' && validString(m.slug,128) && validString(m.display_name,128))
        .map(m => ({slug:m.slug, name:m.display_name}))
      if (!models.length) fail('PLAN_MODELS')
      catalog = {id, models}
      return models
    } catch (error) {
      if (signal.aborted) fail(timedOut ? 'PLAN_TIMEOUT' : 'PLAN_ABORTED')
      throw error
    } finally {
      clearTimeout(timeout)
      job = undefined
    }
  }
  return {invoke,stop}
}

function registerPlanChat(getWindow, trusted, {app, shell, safeStorage}) {
  requireValue(app.isPackaged && require('../package.json').name === 'nexus')
  const openExternal = url => shell.openExternal(url)
  const auth = require('./plan-auth.cjs').createPlanAuth({
    directory:path.join(app.getPath('userData'),'personal-chat'), safeStorage, openExternal
  })
  const {invoke,stop} = createPlanChat({ auth, openExternal })
  const origin = pathToFileURL(path.resolve(__dirname,'../dist/index.html')).href
  app.on('before-quit',stop)
  trusted('plan:chat', getWindow, async (event, op, input) => {
    const frame = event.senderFrame
    requireValue(frame.url.split('#')[0] === origin)
    const sender = event.sender
    sender.once('destroyed',stop)
    sender.once('did-start-loading',stop)
    try {
      return {value:await invoke(op,input,delta => frame.send('plan:delta', input.key, delta))}
    } catch (e) {
      const error = /^PLAN_(ABORTED|TIMEOUT|DENIED|SIGN_IN|SCOPE|BUSY|INVALID|STORAGE|NETWORK|SIZE|LIMIT|MODELS|INTERRUPTED)$/.test(e?.code) ? e.code : 'PLAN_NETWORK'
      return {error}
    } finally {
      sender.removeListener('destroyed',stop)
      sender.removeListener('did-start-loading',stop)
    }
  })
}

module.exports = { createPlanChat, registerPlanChat }
