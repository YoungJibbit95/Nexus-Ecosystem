'use strict'

// Main process only. No account data, keys or tokens go through Nexus Cloud.
// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

const ISSUER = 'https://auth.openai.com'
const RESOURCE = 'https://api.openai.com/v1'
const TOKEN = '/api/accounts/oauth/token'
const DIRECT = 'chatgpt.tokens.use.direct'
const INITIAL = 'dynamic_agent_client'
const SCOPES = 'openid profile email offline_access resource.invoke ' + DIRECT
const TERMINAL = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired',
  'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'])
const now = () => Math.floor(Date.now() / 1000)
const random = () => crypto.randomBytes(32).toString('base64url')
const opaque = value => typeof value === 'string' && /^[\x21-\x7e]{1,32768}$/.test(value)
const issued = id => opaque(id) && id.length <= 512 && id !== INITIAL

class PlanError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}
function check(condition, code = 'PLAN_INVALID') {
  if (!condition) throw new PlanError(code)
}
function alive(signal) {
  check(!signal?.aborted, signal?.reason?.name === 'TimeoutError' ? 'PLAN_TIMEOUT' : 'PLAN_ABORTED')
}
function clean(error, fallback) {
  if (error instanceof PlanError) throw error
  throw new PlanError(fallback)
}

// Fixed OpenAI routes only. Never include a response, URL or native error in IPC.
async function request(route, form, parent) {
  const timeout = AbortSignal.timeout(route.endsWith('/revoke') ? 4500 : 15000)
  const signal = parent ? AbortSignal.any([parent, timeout]) : timeout
  try {
    alive(signal)
    const response = await fetch(ISSUER + route, {
      method: form ? 'POST' : 'GET',
      body: form ? new URLSearchParams(form) : undefined,
      redirect: 'error', credentials: 'omit', cache: 'no-store', signal,
    })
    if (route.endsWith('/revoke') && response.status === 200) {
      await response.body?.cancel()
      return
    }
    const chunks = []
    let size = 0
    for await (const chunk of response.body || []) {
      size += chunk.length
      check(size <= 262144)
      chunks.push(chunk)
    }
    alive(signal)
    check(response.status < 500 && response.status !== 429, 'PLAN_NETWORK')
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (response.status !== 200) {
      const code = result?.error?.code ?? result?.error
      if (route === TOKEN && TERMINAL.has(code)) throw new PlanError('PLAN_SIGN_IN')
      throw new PlanError(code === 'access_denied' ? 'PLAN_DENIED' : 'PLAN_INVALID')
    }
    check(result && typeof result === 'object')
    return result
  } catch (error) {
    alive(signal)
    clean(error, 'PLAN_NETWORK')
  }
}

async function verifyIdentity(token, clientId, nonce, signal) {
  try {
    check(opaque(token))
    const parts = token.split('.')
    check(parts.length === 3 && parts.every(p => /^[A-Za-z0-9_-]+$/.test(p)))
    const decode = part => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    const header = decode(parts[0])
    check(header.alg === 'RS256' && opaque(header.kid) && !header.crit)
    const { keys } = await request('/.well-known/jwks.json', null, signal)
    check(Array.isArray(keys))
    const matches = keys.filter(k => k.kid === header.kid && k.kty === 'RSA' &&
      (!k.use || k.use === 'sig') && (!k.alg || k.alg === 'RS256'))
    check(matches.length === 1)
    const key = crypto.createPublicKey({ key: matches[0], format: 'jwk' })
    check(key.asymmetricKeyDetails.modulusLength >= 2048 &&
      crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url')))
    const claims = decode(parts[1])
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    check(claims.iss === ISSUER && opaque(claims.sub) && audiences.includes(clientId))
    if (claims.azp !== undefined || audiences.length > 1) check(claims.azp === clientId)
    check(Number.isSafeInteger(claims.exp) && claims.exp > now())
    for (const value of [claims.iat, claims.nbf]) {
      if (value !== undefined) check(Number.isSafeInteger(value) && value <= now() + 30)
    }
    if (nonce !== undefined) check(claims.nonce === nonce)
    return claims
  } catch (error) {
    clean(error, 'PLAN_INVALID')
  }
}

function listen({ openExternal, selected, hostId, consent, signal }) {
  const state = random()
  const nonce = random()
  const verifier = random()
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  return new Promise((resolve, reject) => {
    const server = http.createServer({ maxHeaderSize: 16384, requestTimeout: 5000, headersTimeout: 5000 })
    server.maxConnections = 8
    server.maxRequestsPerSocket = 1
    let callback
    let finished = false
    function finish(error, result) {
      if (finished) return
      finished = true
      signal.removeEventListener('abort', abort)
      server.close()
      server.closeAllConnections()
      if (error) reject(error)
      else resolve(result)
    }
    function abort() {
      finish(new PlanError(signal.reason?.name === 'TimeoutError' ? 'PLAN_TIMEOUT' : 'PLAN_ABORTED'))
    }
    server.on('error', () => finish(new PlanError('PLAN_NETWORK')))
    server.on('request', (req, res) => {
      res.setHeader('Connection', 'close')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      function ignore() {
        res.statusCode = 400
        res.end('Ungültiger Aufruf.')
      }
      if (finished || !callback || req.method !== 'GET' || req.headers.host !== callback.host ||
        !req.url.startsWith('/auth/callback?') || req.socket.remoteAddress !== '127.0.0.1') return ignore()
      const params = new URLSearchParams(req.url.slice(req.url.indexOf('?') + 1))
      if (params.getAll('state').length !== 1 || params.get('state') !== state) return ignore()
      let result, failure
      try {
        for (const key of ['code', 'error', 'client_id', 'iss']) check(params.getAll(key).length <= 1)
        if (params.has('iss')) check(params.get('iss') === ISSUER)
        if (params.has('error')) throw new PlanError(params.get('error') === 'access_denied' ? 'PLAN_DENIED' : 'PLAN_INVALID')
        const clientId = params.get('client_id') ?? selected?.clientId
        check(issued(clientId) && (!selected || selected.clientId === clientId))
        const code = params.get('code')
        check(opaque(code))
        result = { clientId, code, nonce, verifier, redirect: callback.href }
      } catch (error) {
        failure = error instanceof PlanError ? error : new PlanError('PLAN_INVALID')
        res.statusCode = 400
      }
      callback = undefined
      res.end(failure ? 'Anmeldung abgebrochen. Zurück zu Nexus.' : 'Nexus prüft deine Anmeldung. Du kannst dieses Fenster schließen.',
        () => finish(failure, result))
    })
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort, { once: true })
    server.listen(0, '127.0.0.1', () => {
      if (finished) return server.close()
      callback = new URL('http://127.0.0.1:' + server.address().port + '/auth/callback')
      const params = new URLSearchParams({
        client_id: selected?.clientId ?? INITIAL, ext_agent_host_id: hostId,
        response_type: 'code', redirect_uri: callback.href, scope: SCOPES, resource: RESOURCE,
        state, nonce, code_challenge_method: 'S256', code_challenge: challenge,
      })
      if (!selected) params.set('agent_name_hint', 'Nexus Main')
      if (selected?.credentials?.idToken) params.set('id_token_hint', selected.credentials.idToken)
      if (consent) params.set('prompt', 'consent')
      Promise.resolve().then(() => {
        if (!finished) return openExternal(ISSUER + '/api/accounts/authorize?' + params)
      }).catch(() => finish(new PlanError('PLAN_NETWORK')))
    })
  })
}

function storage(directory, safeStorage) {
  const file = path.join(directory, 'chatgpt-plan.v1')
  const lock = file + '.lock'

  function read() {
    try {
      check(path.isAbsolute(directory) && safeStorage.isEncryptionAvailable(), 'PLAN_STORAGE')
      if (process.platform === 'linux') {
        check(['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(safeStorage.getSelectedStorageBackend?.()), 'PLAN_STORAGE')
      }
      if (!fs.existsSync(file)) return null
      const stat = fs.lstatSync(file)
      check(stat.isFile() && stat.size <= 4194304, 'PLAN_STORAGE')
      const data = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)))
      check(data.version === 1 && /^urn:uuid:[a-f0-9-]{36}$/.test(data.hostId) &&
        Array.isArray(data.profiles) && data.profiles.every(p => p.issuer === ISSUER &&
          issued(p.clientId) && opaque(p.subject) && opaque(p.id)), 'PLAN_STORAGE')
      return data
    } catch {
      throw new PlanError('PLAN_STORAGE')
    }
  }

  function save(data) {
    const temp = file + '.' + crypto.randomUUID()
    try {
      const sealed = safeStorage.encryptString(JSON.stringify(data))
      check(Buffer.isBuffer(sealed) && sealed.length > 0 && sealed.length <= 4194304)
      fs.writeFileSync(temp, sealed, { mode: 0o600, flag: 'wx', flush: true })
      fs.renameSync(temp, file)
    } catch {
      try { fs.unlinkSync(temp) } catch {}
      throw new PlanError('PLAN_STORAGE')
    }
  }

  // Cross-process lease for mutations, including a complete refresh grant.
  // Never hold the lease while waiting for the user to return from their browser.
  function acquire() {
    const marker = path.join(lock, process.pid + '-' + crypto.randomUUID())
    try {
      fs.mkdirSync(directory, { mode: 0o700, recursive: true })
      try {
        fs.mkdirSync(lock, { mode: 0o700 })
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
        const files = fs.readdirSync(lock)
        const owner = files.length === 1 && /^([1-9]\d*)-[a-f0-9-]{36}$/.exec(files[0])
        if (!owner) throw new PlanError('PLAN_BUSY')
        try {
          process.kill(Number(owner[1]), 0)
          throw new PlanError('PLAN_BUSY')
        } catch (error) {
          if (error.code !== 'ESRCH') throw new PlanError('PLAN_BUSY')
        }
        // Only remove this exact dead owner's file, never another owner's lock.
        fs.unlinkSync(path.join(lock, files[0]))
      }
      fs.writeFileSync(marker, '', { flag: 'wx', mode: 0o600 })
      return () => {
        fs.unlinkSync(marker)
        fs.rmdirSync(lock)
      }
    } catch (error) {
      clean(error, 'PLAN_STORAGE')
    }
  }

  async function change(work, signal) {
    let release
    for (let tries = 0; ; tries++) {
      alive(signal)
      try {
        release = acquire()
        break
      } catch (error) {
        if (error.code !== 'PLAN_BUSY' || tries >= 150) throw error
        await delay(100)
      }
    }
    try {
      const data = read() ?? { version: 1, hostId: 'urn:uuid:' + crypto.randomUUID(), active: null, profiles: [] }
      return await work(data, () => save(data))
    } catch (error) {
      clean(error, 'PLAN_INVALID')
    } finally {
      try { release() } catch { throw new PlanError('PLAN_STORAGE') }
    }
  }
  return { read, change }
}

function credentials(result, previous) {
  check(opaque(result.access_token) && /^bearer$/i.test(result.token_type) &&
    Number.isSafeInteger(result.expires_in) && result.expires_in > 0 && result.expires_in <= 3600)
  const scopes = result.scope === undefined && previous ? previous.scopes : result.scope?.split(/\s+/)
  check(Array.isArray(scopes))
  if (previous || scopes.includes('offline_access')) check(opaque(result.refresh_token))
  return {
    access: result.access_token, refresh: opaque(result.refresh_token) ? result.refresh_token : null,
    idToken: result.id_token ?? previous?.idToken, scopes,
    expiresAt: now() + result.expires_in, earliest: Number.isSafeInteger(result.earliest_refresh_at) ? result.earliest_refresh_at : 0,
  }
}

function summary(data) {
  return {
    active: data?.active ?? null,
    profiles: (data?.profiles ?? []).map(({ id, name, email, credentials }) => ({
      id, name, email, signedIn: !!credentials, planEnabled: !!credentials?.scopes.includes(DIRECT),
    })),
  }
}

async function revoke(profile) {
  const token = profile.credentials?.refresh
  if (!token) return !profile.credentials
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await request('/api/accounts/oauth/revoke', {
        token, token_type_hint: 'refresh_token', client_id: profile.clientId,
      })
      return true
    } catch (error) {
      if (attempt || !['PLAN_NETWORK', 'PLAN_TIMEOUT'].includes(error.code)) return false
      await delay(300)
    }
  }
}

function createPlanAuth({ directory, safeStorage, openExternal }) {
  const vault = storage(directory, safeStorage)
  let pending
  let signingOut = false

  async function accountList() {
    return summary(vault.read())
  }

  async function login({ id, signal, consent = false } = {}) {
    check(!pending && !signingOut, 'PLAN_BUSY')
    pending = new AbortController()
    try {
      const deadline = AbortSignal.timeout(300000)
      const attempt = AbortSignal.any(signal ? [pending.signal, deadline, signal] : [pending.signal, deadline])
      const initial = await vault.change((data, save) => {
        if (!data.revision) {
          data.revision = random()
          save()
        }
        return data
      }, attempt)
      const selected = initial.profiles.find(p => p.id === id)
      check(id === undefined || selected, 'PLAN_SIGN_IN')
      async function exchange(account, retry) {
        const { clientId, code, nonce, verifier, redirect } = await listen({
          openExternal, selected: account, hostId: initial.hostId, consent: consent === true, signal: attempt,
        })
        try {
          const result = await request(TOKEN, {
            grant_type: 'authorization_code', client_id: clientId, code,
            code_verifier: verifier, redirect_uri: redirect, resource: RESOURCE,
          }, attempt)
          return { result, clientId, nonce }
        } catch (error) {
          // A consumed/expired code cannot be replayed. Keep the newly issued
          // registration for one fresh browser flow within the same attempt.
          if (!retry || error.code !== 'PLAN_SIGN_IN') throw error
          return exchange(account ?? { clientId }, false)
        }
      }
      const { result, clientId, nonce } = await exchange(selected, true)
      const claims = await verifyIdentity(result.id_token, clientId, nonce, attempt)
      const session = credentials(result)
      return await vault.change((data, save) => {
        check(data.hostId === initial.hostId && data.revision === initial.revision, 'PLAN_ABORTED')
        let profile = data.profiles.find(p => p.clientId === clientId)
        if (profile) {
          check(selected && profile.id === selected.id && profile.subject === claims.sub)
        } else {
          check(!selected)
          const label = typeof claims.name === 'string' && claims.name.trim() ? claims.name.slice(0, 100) : 'ChatGPT'
          profile = {
            id: crypto.randomUUID(), subject: claims.sub, issuer: ISSUER,
            clientId, name: label + ' · ' + (data.profiles.length + 1),
          }
          data.profiles.push(profile)
        }
        profile.email = typeof claims.email === 'string' ? claims.email.slice(0, 320) : ''
        profile.credentials = session
        data.active = profile.id
        data.revision = random()
        save()
        return summary(data)
      }, attempt)
    } catch (error) {
      clean(error, 'PLAN_INVALID')
    } finally {
      pending = null
    }
  }

  async function switchAccount(id, { signal } = {}) {
    check(opaque(id), 'PLAN_SIGN_IN')
    return login({ id, signal })
  }

  async function logout(id) {
    check(!signingOut, 'PLAN_BUSY')
    signingOut = true
    pending?.abort()
    try {
      return await vault.change(async (data, save) => {
        const profile = data.profiles.find(p => p.id === id)
        check(profile, 'PLAN_SIGN_IN')
        const revocationConfirmed = await revoke(profile)
        delete profile.credentials
        if (data.active === id) data.active = null
        data.revision = random()
        save()
        return { ...summary(data), revocationConfirmed }
      })
    } finally {
      signingOut = false
    }
  }

  async function authorize({ id, signal, forceRefresh = false } = {}) {
    check(!signingOut, 'PLAN_BUSY')
    return vault.change(async (data, save) => {
      const profile = data.profiles.find(p => p.id === id)
      check(data.active === id && profile?.credentials, 'PLAN_SIGN_IN')
      const session = profile.credentials
      check(session.scopes.includes(DIRECT), 'PLAN_SCOPE')
      if (forceRefresh || session.expiresAt <= now() + 90) {
        check(session.refresh, 'PLAN_SIGN_IN')
        if (now() >= session.earliest) {
          // A submitted grant may rotate a token even if the UI cancels. Finish
          // persisting the result before checking cancellation and returning.
          try {
            const result = await request(TOKEN, {
              grant_type: 'refresh_token', client_id: profile.clientId,
              refresh_token: session.refresh, resource: RESOURCE,
            })
            if (result.id_token !== undefined) {
              const claims = await verifyIdentity(result.id_token, profile.clientId)
              check(claims.sub === profile.subject)
            }
            profile.credentials = credentials(result, session)
          } catch (error) {
            if (error.code === 'PLAN_SIGN_IN') {
              delete profile.credentials
              data.active = null
              data.revision = random()
              save()
            }
            throw error
          }
          save()
        } else check(!forceRefresh && session.expiresAt > now(), 'PLAN_SIGN_IN')
      }
      alive(signal)
      check(!signingOut, 'PLAN_ABORTED')
      check(profile.credentials.scopes.includes(DIRECT), 'PLAN_SCOPE')
      return { token: profile.credentials.access, hostId: data.hostId }
    }, signal)
  }

  return { accountList, login, switchAccount, logout, authorize }
}

module.exports = { createPlanAuth }
