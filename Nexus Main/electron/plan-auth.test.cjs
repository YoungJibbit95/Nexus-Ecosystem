'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { createPlanAuth } = require('./plan-auth.cjs')

const issuer = 'https://auth.openai.com'
const resource = 'https://api.openai.com/v1'
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256', use: 'sig' }
const json = value => Buffer.from(JSON.stringify(value)).toString('base64url')
function jwt(claims, alg) {
  const data = json({ kid: 'test', alg }) + '.' + json(claims)
  return data + '.' + crypto.sign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url')
}

function callback(url, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get(url, { headers, agent: false }, res => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    }).on('error', reject)
  })
}

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-auth-'))
  t.after(() => {
    for (const file of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, file))
    fs.rmdirSync(directory)
  })
  const safeStorage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: text => Buffer.from(Buffer.from(text).toString('base64')),
    decryptString: bytes => Buffer.from(bytes.toString(), 'base64').toString(),
  }
  const state = {
    directory, safeStorage, claims: {}, clientId: 'oaiapp_a', alg: 'RS256',
    scope: 'openid email resource.invoke offline_access chatgpt.tokens.use.direct',
    grants: [], revokes: [], starts: [], wrong: [],
  }
  async function openExternal(href) {
    const url = new URL(href)
    assert.equal(url.origin + url.pathname, issuer + '/api/accounts/authorize')
    const start = Object.fromEntries(url.searchParams)
    state.starts.push(start)
    const target = new URL(start.redirect_uri)
    assert.equal(target.hostname, '127.0.0.1')
    assert.equal(target.pathname, '/auth/callback')
    assert.equal(target.protocol, 'http:')
    target.searchParams.set('state', start.state)
    target.searchParams.set('code', 'one-use')
    if (state.clientId) target.searchParams.set('client_id', state.clientId)
    if (state.callback) await state.callback(target)
    else await callback(target)
  }
  state.create = () => createPlanAuth({ directory, safeStorage, openExternal })
  state.auth = state.create()
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    if (url === issuer + '/.well-known/jwks.json') return Response.json({ keys: [jwk] })
    const body = Object.fromEntries(options.body)
    if (url === issuer + '/api/accounts/oauth/revoke') {
      state.revokes.push(body)
      return new Response(null, { status: state.revokeStatus ?? 200 })
    }
    assert.equal(url, issuer + '/api/accounts/oauth/token')
    assert.equal(body.resource, resource)
    state.grants.push(body)
    if (state.failure) return Response.json({ error: state.failure }, { status: state.status ?? 400 })
    const claims = {
      sub: 'person', aud: body.client_id, iss: issuer, nonce: state.starts.at(-1)?.nonce,
      exp: Math.floor(Date.now() / 1000) + 3600, email: 'account@example.invalid',
      name: 'Example', ...state.claims,
    }
    const token = jwt(claims, state.alg)
    return Response.json({
      access_token: 'access-' + state.grants.length, token_type: 'Bearer',
      refresh_token: 'refresh-' + state.grants.length, scope: state.scope, expires_in: state.expires ?? 3600,
      id_token: state.corrupt ? token.split('.').slice(0, 2).join('.') + '.invalid' : token,
    })
  })
  return state
}

test('loopback rejects foreign requests and verifies PKCE, host and issued client ID', async t => {
  const f = fixture(t)
  f.callback = async url => {
    f.wrong.push(await callback(url, { Host: 'external.invalid' }))
    const bad = new URL(url)
    bad.searchParams.set('state', 'other')
    f.wrong.push(await callback(bad))
    f.wrong.push(await callback(url + '&state=other'))
    await callback(url)
  }
  assert.deepEqual(await f.auth.accountList(), { active: null, profiles: [] })
  const list = await f.auth.login()
  const [start] = f.starts
  const [grant] = f.grants
  assert.deepEqual(f.wrong, [400, 400, 400])
  assert.equal(start.client_id, 'dynamic_agent_client')
  assert.equal(start.agent_name_hint, 'Nexus Main')
  assert.equal(start.resource, resource)
  assert.equal(start.code_challenge_method, 'S256')
  assert.equal(start.code_challenge, crypto.createHash('sha256').update(grant.code_verifier).digest('base64url'))
  assert.equal(start.redirect_uri, grant.redirect_uri)
  assert.equal(grant.client_id, 'oaiapp_a')
  assert.equal(grant.grant_type, 'authorization_code')
  assert.match(start.ext_agent_host_id, /^urn:uuid:/)
  assert.equal(list.active, list.profiles[0].id)
  assert.equal(list.profiles[0].planEnabled, true)
  assert.deepEqual(Object.keys(list.profiles[0]).sort(), ['email', 'id', 'name', 'planEnabled', 'signedIn'])
  const restored = f.create()
  assert.deepEqual(await restored.accountList(), list)
  assert.deepEqual(await restored.authorize({ id: list.active }), { hostId: start.ext_agent_host_id, token: 'access-1' })
  const file = path.join(f.directory, 'chatgpt-plan.v1')
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /access-1|refresh-1|oaiapp_a|example.invalid/)
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
})

test('same email, distinct accounts, reauthorization, identity pinning and logout', async t => {
  const f = fixture(t)
  const { active: a } = await f.auth.login()
  f.clientId = 'oaiapp_b'
  const { active: b, profiles } = await f.auth.login()
  assert.notEqual(a, b)
  assert.notEqual(profiles[0].name, profiles[1].name)
  assert.equal(profiles[0].email, profiles[1].email)
  await assert.rejects(f.auth.authorize({ id: a }), { code: 'PLAN_SIGN_IN' })
  await assert.rejects(f.auth.switchAccount(a), { code: 'PLAN_INVALID' })
  f.clientId = null
  f.claims.sub = 'other'
  await assert.rejects(f.auth.switchAccount(a), { code: 'PLAN_INVALID' })
  assert.equal((await f.auth.accountList()).active, b)
  f.claims = {}
  assert.equal((await f.auth.switchAccount(a)).active, a)
  const start = f.starts.at(-1)
  assert.equal(start.agent_name_hint, undefined)
  assert.ok(start.id_token_hint)
  assert.equal(start.client_id, 'oaiapp_a')
  assert.equal(start.ext_agent_host_id, f.starts[0].ext_agent_host_id)
  assert.notEqual(start.nonce, f.starts[0].nonce)
  assert.notEqual(start.state, f.starts[0].state)
  assert.notEqual(start.code_challenge, f.starts[0].code_challenge)
  const logout = await f.auth.logout(a)
  assert.equal(logout.revocationConfirmed, true)
  assert.equal(logout.active, null)
  assert.equal(logout.profiles[0].signedIn, false)
  assert.equal(logout.profiles[1].signedIn, true)
  assert.deepEqual(f.revokes, [{ token_type_hint: 'refresh_token', token: 'refresh-4', client_id: 'oaiapp_a' }])
  await f.auth.login({ id: a })
  assert.equal(f.starts.at(-1).client_id, 'oaiapp_a')
  assert.equal(f.starts.at(-1).id_token_hint, undefined)
})

test('rejects invalid ID tokens and missing client IDs before ever activating a session', async t => {
  const f = fixture(t)
  for (const claims of [
    { iss: 'https://other.invalid' }, { aud: 'oaiapp_wrong' }, { nonce: 'unrelated' }, { exp: 1 },
    { sub: '' }, { nbf: 9999999999 }, { azp: 'other' }, { aud: ['oaiapp_a', 'other'] },
  ]) {
    f.claims = claims
    await assert.rejects(f.auth.login(), { code: 'PLAN_INVALID' })
  }
  f.claims = {}
  f.alg = 'none'
  await assert.rejects(f.auth.login(), { code: 'PLAN_INVALID' })
  f.alg = 'RS256'
  f.corrupt = true
  await assert.rejects(f.auth.login(), { code: 'PLAN_INVALID' })
  f.corrupt = false
  const before = f.grants.length
  for (const id of [null, 'dynamic_agent_client']) {
    f.clientId = id
    await assert.rejects(f.auth.login(), { code: 'PLAN_INVALID' })
  }
  f.callback = target => callback(target + '&error=access_denied')
  await assert.rejects(f.auth.login(), { code: 'PLAN_DENIED' })
  assert.equal(f.grants.length, before)
  assert.deepEqual(await f.auth.accountList(), { active: null, profiles: [] })
})

test('missing plan permission keeps sign-in but forbids use until explicit new consent', async t => {
  const f = fixture(t)
  f.scope = 'identity'
  const { active: id, profiles } = await f.auth.login()
  assert.equal(profiles[0].signedIn, true)
  assert.equal(profiles[0].planEnabled, false)
  await assert.rejects(f.auth.authorize({ id }), { code: 'PLAN_SCOPE' })
  assert.equal(f.grants.length, 1)
  f.scope = 'offline_access resource.invoke chatgpt.tokens.use.direct'
  await f.auth.login({ id, consent: true })
  assert.equal(f.starts.at(-1).prompt, 'consent')
  assert.equal((await f.auth.authorize({ id })).token, 'access-2')
})

test('refresh is serialized across instances, uses rotating token and safely handles failures', async t => {
  const f = fixture(t)
  f.expires = 45
  const { active: id } = await f.auth.login()
  f.expires = 3600
  const sessions = await Promise.all([f.auth.authorize({ id }), f.create().authorize({ id })])
  assert.equal(sessions[0].token, 'access-2')
  assert.deepEqual(sessions[0], sessions[1])
  assert.equal(f.grants.length, 2)
  assert.deepEqual(f.grants[1], { grant_type: 'refresh_token', client_id: 'oaiapp_a', refresh_token: 'refresh-1', resource })
  f.failure = 'temporary'
  f.status = 503
  await assert.rejects(f.auth.authorize({ id, forceRefresh: true }), { code: 'PLAN_NETWORK' })
  assert.equal((await f.auth.authorize({ id })).token, 'access-2')
  f.failure = 'invalid_grant'
  f.status = 400
  await assert.rejects(f.auth.authorize({ id, forceRefresh: true }), { code: 'PLAN_SIGN_IN' })
  assert.equal(f.grants.at(-1).refresh_token, 'refresh-2')
  assert.equal((await f.auth.accountList()).profiles[0].signedIn, false)
  await assert.rejects(f.auth.authorize({ id }), { code: 'PLAN_SIGN_IN' })
})

test('logout retries server failure and still clears tokens locally, even with no remote confirmation', async t => {
  const f = fixture(t)
  const { active: id } = await f.auth.login()
  f.revokeStatus = 503
  const result = await f.auth.logout(id)
  assert.equal(result.revocationConfirmed, false)
  assert.equal(f.revokes.length, 2)
  assert.equal(result.profiles[0].signedIn, false)
  await assert.rejects(f.auth.authorize({ id }), { code: 'PLAN_SIGN_IN' })
})

test('cancelled login and unavailable vault fail closed', async t => {
  const f = fixture(t)
  const controller = new AbortController()
  f.callback = () => controller.abort(new Error('sensitive sentry'))
  await assert.rejects(f.auth.login({ signal: controller.signal }), { code: 'PLAN_ABORTED', message: 'PLAN_ABORTED' })
  f.safeStorage.isEncryptionAvailable = () => false
  await assert.rejects(f.auth.accountList(), { code: 'PLAN_STORAGE' })
  await assert.rejects(f.auth.login(), { code: 'PLAN_STORAGE' })
  assert.equal(f.starts.length, 1)
  assert.equal(f.grants.length, 0)
})

test('expired code starts one fresh authorization with the issued client, never replays the exchange', async t => {
  const f = fixture(t)
  f.failure = 'invalid_grant'
  await assert.rejects(f.auth.login(), { code: 'PLAN_SIGN_IN' })
  assert.equal(f.grants.length, 2)
  assert.equal(f.starts[1].client_id, 'oaiapp_a')
  assert.notEqual(f.starts[0].state, f.starts[1].state)
  assert.notEqual(f.grants[0].code_verifier, f.grants[1].code_verifier)
  assert.deepEqual(await f.auth.accountList(), { active: null, profiles: [] })
})
