import test from 'node:test'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { choosePhone, needsInstall, runSimulator } from './ios-simulator.mjs'

const runtime = version => 'com.apple.CoreSimulator.SimRuntime.iOS-' + version
const phone = { name: 'iPhone 17', udid: 'DEVICE-17', isAvailable: true, state: 'Shutdown' }
const phones = { [runtime('26-2')]: [phone] }

test('chooses newest installed iOS numerically, excluding other platforms and unavailable devices', () => {
  const devices = {
    [runtime('26-2')]: [{ ...phone, state:'Booted', udid:'OLD' }],
    [runtime('26-10')]: [phone, { ...phone, name:'iPhone SE', udid:'SE' }],
    [runtime('27-0')]: [{ ...phone, isAvailable:false }, { ...phone, deviceTypeIdentifier:'com.apple.CoreSimulator.SimDeviceType.iPad-Pro' }],
    'com.apple.CoreSimulator.SimRuntime.tvOS-27-0': [phone],
  }
  assert.equal(choosePhone(devices).version, '26.10')
  assert.equal(choosePhone(devices).udid, phone.udid)
  assert.throws(() => choosePhone({ [runtime('14-5')]: [phone] }), /kein verfügbarer iPhone/i)
})

test('reuses a running, renamed iPhone on the selected runtime', () => {
  const running = { name: 'Mein Testgerät', deviceTypeIdentifier:'com.apple.CoreSimulator.SimDeviceType.iPhone-16', state:'Booted', udid:'RUNNING' }
  assert.equal(choosePhone({ [runtime('26-2')]: [phone, running] }).udid, running.udid)
})

test('dependency install is conditional on manifests, lockfile, npm cache marker and executables', () => {
  const files = { 'package.json':1, 'package-lock.json':2, '.package-lock.json':3, cap:3 }
  const check = () => needsInstall('example', ['cap'], path => files[basename(path)] ? { mtimeMs:files[basename(path)] } : undefined)
  assert.equal(check(), false)
  files['package-lock.json'] = 4
  assert.equal(check(), true)
  files['.package-lock.json'] = 5
  delete files.cap
  assert.equal(check(), true)
  delete files['package.json']
  assert.throws(check, /Nexus-Ecosystem/)
})

function fixture({ bundle = 'com.example.fixture', devices = phones, xcode = '26.1', fail, ...overrides } = {}) {
  const calls = []
  const run = (program, args, options = {}) => {
    calls.push({program, args, ...options})
    if (program === fail) throw new Error(options.hint || fail)
    if (program === 'xcodebuild' && args[0] === '-version') return 'Xcode ' + xcode + '\nBuild version abc'
    if (program === 'pod') return '1.16.2'
    if (program === 'xcrun' && args[1] === 'list') return JSON.stringify({devices})
    if (program === 'plutil') return bundle
  }
  const options = { platform:'darwin', node:'24.0.0', run, log:() => {}, installNeeded:() => true, exists:() => true, ...overrides }
  return { calls, start:(args = []) => runSimulator(args, options) }
}

test('installs Core and Mobile, syncs, builds Debug, boots and launches the exact artifact without erasing', () => {
  const { calls, start } = fixture()
  start()
  const npm = calls.filter(call => call.program === 'npm')
  assert.deepEqual(npm.map(call => call.args), [['ci','--include=dev'], ['ci','--include=dev'], ['run','cap:build:ios']])
  assert.deepEqual(npm.slice(0, 2).map(call => basename(call.cwd)), ['nexus-core','Nexus Mobile'])
  const build = calls.find(call => call.program === 'xcodebuild' && call.args.includes('build'))
  const param = name => build.args[build.args.indexOf(name) + 1]
  assert.equal(param('-scheme'), 'App')
  assert.equal(param('-workspace'), 'ios/App/App.xcworkspace')
  assert.equal(param('-configuration'), 'Debug')
  assert.equal(param('-sdk'), 'iphonesimulator')
  assert.equal(param('-destination'), 'platform=iOS Simulator,id=' + phone.udid)
  assert.ok(build.args.includes('CODE_SIGNING_ALLOWED=NO'))
  const derived = param('-derivedDataPath')
  assert.ok(derived.startsWith(tmpdir()))
  const app = join(derived, 'Build', 'Products', 'Debug-iphonesimulator', 'App.app')
  assert.deepEqual(calls.filter(call => call.program === 'xcrun').map(call => call.args), [
    ['simctl','list','devices','available','--json'],
    ['simctl','bootstatus',phone.udid,'-b'],
    ['simctl','install',phone.udid,app],
    ['simctl','launch','--terminate-running-process',phone.udid,'com.example.fixture'],
  ])
  assert.ok(calls.some(call => call.program === 'open' && call.args.includes(phone.udid)))
})

test('headless run still syncs, installs and launches with fresh dependencies', () => {
  const { start, calls } = fixture({ installNeeded:() => false })
  start(['--headless'])
  assert.ok(!calls.some(call => call.program === 'open' || call.args.includes('ci')))
  assert.ok(calls.some(call => call.args.includes('cap:build:ios')))
  assert.equal(calls.at(-1).args[1], 'launch')
  assert.deepEqual(calls.filter(call => call.args[0] === 'simctl' && call.args[1] !== 'list')
    .map(call => call.timeout), [600_000, 600_000, 600_000])
})

test('preflight failures never start npm or boot, download or change devices', () => {
  for (const [options, expected] of [
    [{platform:'win32'}, /macOS/], [{node:'22.0.0'}, /Node.js 24/], [{xcode:'16.4'}, /Xcode 26/],
    [{fail:'pod'}, /CocoaPods/], [{devices:{}}, /Devices and Simulators/],
  ]) {
    const { start, calls } = fixture(options)
    assert.throws(start, expected)
    assert.ok(!calls.some(call => call.program === 'npm' || call.program === 'xcrun' && call.args[1] !== 'list'))
  }
  assert.throws(() => fixture().start(['--erase']), /Aufruf/)
})

test('never installs stale output after errors or a missing build', () => {
  for (const options of [{fail:'npm'}, {exists:() => false}]) {
    const { start, calls } = fixture(options)
    assert.throws(start)
    assert.ok(!calls.some(call => call.args.includes('install')))
  }
})

test('cloud acceptance has a dedicated bundle, web mode and compilation condition', () => {
  const bundle = 'com.youngjibbit95.nexus.cloudtest'
  const { calls, start } = fixture({ bundle, installNeeded:() => false })
  start(['--cloud-acceptance','--headless'])
  assert.deepEqual(calls.find(c => c.program === 'npm').args,
    ['run','build','--','--mode','cloud-acceptance'])
  assert.deepEqual(calls.find(c => c.program === 'npx').args,
    ['--no-install','cap','sync','ios'])
  const args = calls.find(c => c.program === 'xcodebuild' && c.args.includes('build')).args
  assert.ok(args.includes('NEXUS_TEST_SUFFIX=.cloudtest'))
  assert.ok(args.some(value => value.endsWith(' DEBUG NEXUS_CLOUD_ACCEPTANCE')))
  assert.equal(calls.at(-1).args.at(-1),bundle)
})

test('cloud acceptance refuses a build with the usual application ID before boot or install', () => {
  const { calls, start } = fixture({ bundle:'com.youngjibbit95.nexus' })
  assert.throws(() => start(['--cloud-acceptance']), /Falsche Bundle-ID/)
  assert.ok(!calls.some(c => c.args.some(x => ['bootstatus','install','launch'].includes(x))))
})

test('normal simulator target never opts into the acceptance mode', () => {
  const { calls, start } = fixture()
  start()
  assert.ok(!JSON.stringify(calls).includes('cloudtest'))
  assert.ok(!JSON.stringify(calls).includes('NEXUS_CLOUD_ACCEPTANCE'))
})

test('internal beta builds an isolated login profile with Capacitor logging disabled', () => {
  const bundle='com.youngjibbit95.nexus.cloudbeta'
  const {start,calls}=fixture({bundle,installNeeded:()=>false})
  start(['--cloud-beta'])
  assert.deepEqual(calls.find(c=>c.program==='npm').args,['run','build:cloud-beta'])
  const cap=calls.find(c=>c.program==='npx')
  assert.equal(cap.env.NEXUS_MOBILE_BUILD,'cloud-beta')
  assert.equal(cap.env.NEXUS_MOBILE_WEBVIEW_DEBUGGING,'false')
  const args=calls.find(c=>c.program==='xcodebuild' && c.args.includes('build')).args
  assert.ok(args.includes('NEXUS_TEST_SUFFIX=.cloudbeta'))
  assert.ok(args.some(v=>v.endsWith(' DEBUG NEXUS_CLOUD_BETA')))
  assert.ok(!JSON.stringify(calls).includes('NEXUS_CLOUD_ACCEPTANCE'))
  assert.equal(calls.at(-1).args.at(-1),bundle)
})

test('internal beta rejects mixed profiles and wrong application identifiers', () => {
  const {start,calls}=fixture({bundle:'com.youngjibbit95.nexus.cloudtest'})
  assert.throws(()=>start(['--cloud-acceptance','--cloud-beta']),/Cloud-Profil/)
  assert.equal(calls.length,0)
  assert.throws(()=>start(['--cloud-beta']),/Falsche Bundle-ID/)
  assert.ok(!calls.some(c=>c.args.includes('install')))
})

const apple = readFileSync(new URL('../ios/App/App/NexusApplePlugin.swift', import.meta.url), 'utf8')
const request = apple.slice(apple.indexOf('    static func request(_ session: URLSession'), apple.indexOf('    private static func exchange(_ session: URLSession'))

test('iOS daily isolates account and device renewals by login and only replays bodyless reads', () => {
  assert.match(apple, /login: scope, cache: login\.cache/)
  assert.match(apple, /opened\.removeAll\(\)\s+await cache\.stop\(\)[\s\S]*if !remote/)
  assert.match(request, /guard cached, error\.value == 401 else/)
  assert.match(request, /guard method == "GET", body == nil else \{ throw Status\(value: 503\) \}/)
  assert.match(request, /if pending\[key\] == work/)
  assert.match(request, /expiry > Date\(\)/)
  assert.match(apple, /user\.cloudEligible[\s\S]+account == user\.userId[\s\S]+user\.deviceId == NexusBetaVault\.deviceID/)
})

const vault = apple.slice(apple.indexOf('private enum NexusVaultFailure:'), apple.indexOf('// Internal native device binding.'))
test('Keychain and damaged login records use explicit Capacitor errors', () => {
  assert.match(vault, /case damaged = "session-damaged"/)
  assert.match(apple, /NexusVaultFailure\.decode\(Saved\.self, status, item\)/)
  assert.match(apple, /NexusVaultFailure\.decode\(Secret\.self, status, item\)/)
  assert.match(apple, /catch let error as NexusVaultFailure \{\s+call\.reject\(error\.rawValue, error\.rawValue\)/)
})

// Run the production dispatch and actor with a scripted transport, without
// network, keychain, Capacitor or a test-only bypass in the shipped app.
test('Swift daily transport survives restarts and fails closed on revocation, rejection and logout', {
  skip: process.platform !== 'darwin' && 'Requires the macOS Swift SDK',
}, () => {
  const script = String.raw`
import Foundation
import CryptoKit
import Security
${vault}
enum NexusBetaVault { static let deviceID = "synthetic" }
enum NexusCloudWire {
    static let daily = true
    enum Failure: Error { case invalid, inactive, unavailable }
    struct Status: Error {
        enum Reason: String, Decodable { case email, device, role }
        let value: Int
        var reason: Reason? = nil
    }
${request}
    static let fixture = Fixture()
    private static func exchange(_ session: URLSession, _ method: String, _ path: String, body: Data?,
                                 bearer: String, limit: Int, diagnose: Bool = false) async throws -> Data {
        try await fixture.respond(method, path, bearer)
    }
}
actor Fixture {
    typealias Step = (String, String, String, Int, String?)
    private var steps = [Step]()
    private var pause = false
    private var gate: CheckedContinuation<Void, Never>?
    func expect(_ plan: [Step], pauseRenewal: Bool = false) {
        precondition(steps.isEmpty)
        steps = plan
        pause = pauseRenewal
    }
    func paused() -> Bool { gate != nil }
    func resume() { gate?.resume(); gate = nil }
    func respond(_ method: String, _ path: String, _ credential: String) async throws -> Data {
        let (verb, route, expected, status, token) = steps.removeFirst()
        precondition(verb == method && route == path && credential == expected)
        if pause && token != nil {
            pause = false
            await withCheckedContinuation { gate = $0 }
        }
        guard status == 200 else { throw NexusCloudWire.Status(value: status) }
        guard let token = token else { return Data() }
        return try JSONEncoder().encode(AccessReply(token: token))
    }
    struct AccessReply: Encodable {
        let token: String
        let ok = true
        let expiresAt = Int64(Date().addingTimeInterval(240).timeIntervalSince1970 * 1000)
    }
}

func run() async throws {
    let data = Data("{}".utf8) as NSData
    do { _ = try NexusVaultFailure.decode(String.self, errSecInteractionNotAllowed, nil); fatalError() }
    catch NexusVaultFailure.keychain {}
    do { _ = try NexusVaultFailure.decode(String.self, errSecSuccess, data); fatalError() }
    catch NexusVaultFailure.damaged {}
    let valid = try NexusVaultFailure.decode([String: String].self, errSecSuccess, data)
    precondition(valid.isEmpty)
    let client = URLSession(configuration: .ephemeral)
    defer { client.invalidateAndCancel() }
    let fixture = NexusCloudWire.fixture
    let cache = NexusCloudWire.AccessCache()
    let owner = "nxr_" + String(repeating: "A", count: 43)
    let device = "nd_" + String(repeating: "B", count: 43)
    let a = "nxa_" + String(repeating: "c", count: 43)
    let b = "nxa_" + String(repeating: "d", count: 43)
    let d = "nd_" + String(repeating: "e", count: 43)
    let profile = "/api/v1/session"
    let renew = "/api/cloud/v1/renew"
    let spaces = "/api/cloud/v1/workspaces"
    let journal = "/api/cloud/v1/changes?cursor=0&limit=5"
    @Sendable func send(_ verb: String, _ path: String, _ token: String, _ status: Int = 200) async throws {
        do {
            _ = try await NexusCloudWire.request(client, cache: cache, verb, path,
                body: verb == "POST" ? Data("{}".utf8) : nil, bearer: token, limit: 65536)
            precondition(status == 200)
        } catch let error as NexusCloudWire.Status {
            precondition(status == error.value)
        }
    }

    await fixture.expect([("POST", renew, owner, 200, a), ("GET", profile, a, 200, nil),
                           ("GET", profile, a, 200, nil)], pauseRenewal: true)
    async let first: Void = send("GET", profile, owner)
    async let second: Void = send("GET", profile, owner)
    while !(await fixture.paused()) { await Task.yield() }
    await fixture.resume()
    _ = try await (first, second)
    await fixture.expect([("GET", profile, a, 401, nil), ("POST", renew, owner, 200, b),
                           ("GET", profile, b, 200, nil)])
    try await send("GET", profile, owner)
    await fixture.expect([("POST", renew, device, 200, d), ("GET", journal, d, 200, nil),
                           ("POST", spaces, b, 401, nil), ("POST", renew, owner, 200, a),
                           ("GET", profile, a, 403, nil)])
    try await send("GET", journal, device)
    try await send("POST", spaces, owner, 503)
    try await send("GET", profile, owner, 403)
    await fixture.expect([("GET", journal, d, 401, nil), ("POST", renew, device, 401, nil),
                           ("POST", renew, owner, 200, a), ("GET", profile, a, 401, nil)])
    try await send("GET", journal, device, 401)
    try await send("GET", profile, owner, 401)
    await fixture.expect([("POST", renew, owner, 200, a)], pauseRenewal: true)
    let late = Task { try await send("GET", profile, owner) }
    while !(await fixture.paused()) { await Task.yield() }
    await cache.stop()
    await fixture.resume()
    do { try await late.value; fatalError("logout must invalidate pending renewal") }
    catch NexusCloudWire.Failure.inactive {}
    await fixture.expect([("POST", renew, owner, 200, b), ("POST", "/api/cloud/v1/end", b, 200, nil)])
    try await send("POST", "/auth/logout", owner)
    await fixture.expect([])
}
try await run()
print("daily-session-ok")
`
  const result = spawnSync('swift', ['-swift-version', '5', '-'], { input: script, encoding: 'utf8', timeout: 90000 })
  assert.equal(result.status, 0, result.stderr || result.error?.message)
  assert.match(result.stdout, /daily-session-ok/)
})
