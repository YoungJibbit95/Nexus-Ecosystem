'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const sourceRequire = createRequire(path.join(__dirname, 'main-window.cjs'));
const isolated = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'main-window.cjs'), 'utf8'), {
  module: isolated, __dirname, process, URL,
  require: name => name === 'electron' ? {} : sourceRequire(name),
});
const { isAllowedNavigation, isAllowedExternalUrl } = isolated.exports;

test('production navigation confines lexical and canonical files to dist', t => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-navigation-')));
  const dist = path.join(base, 'dist');
  const outside = path.join(base, 'outside');
  fs.mkdirSync(dist); fs.mkdirSync(outside);
  const index = path.join(dist, 'index.html');
  const other = path.join(outside, 'index.html');
  fs.writeFileSync(index, '<!doctype html>'); fs.writeFileSync(other, '<!doctype html>');
  const link = path.join(dist, 'escape');
  fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
  t.after(() => {
    assert.equal(path.dirname(base), fs.realpathSync(os.tmpdir()));
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
    fs.unlinkSync(link);
    for (const file of [index, other]) { assert.equal(fs.lstatSync(file).isFile(), true); fs.unlinkSync(file); }
    fs.rmdirSync(dist); fs.rmdirSync(outside); fs.rmdirSync(base);
  });
  const url = pathToFileURL(index).href;
  assert.equal(isAllowedNavigation(`${url}?notes=1#/workspace`, false, index), true);
  for (const denied of [pathToFileURL(other).href, `${pathToFileURL(dist).href}/../outside/index.html`,
    pathToFileURL(path.join(link, 'index.html')).href, 'file://attacker.invalid/share/index.html',
    'https://example.invalid', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,test']) {
    assert.equal(isAllowedNavigation(denied, false, index), false, denied);
  }
});

test('development navigation binds the exact loopback origin without credentials', () => {
  assert.equal(isAllowedNavigation('http://localhost:5173/notes?q=1#route', true), true);
  for (const url of ['http://localhost:51730', 'https://localhost:5173', 'http://user@localhost:5173',
    'http://localhost:5173@attacker.invalid', 'file:///tmp/index.html']) assert.equal(isAllowedNavigation(url, true), false);
});

test('external browsing accepts validated HTTPS only and rejects userinfo', () => {
  assert.equal(isAllowedExternalUrl('https://nexusproject.dev/help'), true);
  for (const url of ['http://nexusproject.dev', 'https://user:pass@example.invalid', 'file:///tmp/a', 'javascript:alert(1)', 'invalid']) {
    assert.equal(isAllowedExternalUrl(url), false);
  }
});

function windowWithPendingLoad(timers = { setTimeout, clearTimeout }) {
  const { EventEmitter } = require('node:events');
  const events = [];
  let rejectLoad;
  class Window extends EventEmitter {
    constructor() {
      super();
      this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler(handler) { this.open = handler; } });
    }
    isDestroyed() { return this.closed; }
    show() { events.push('show'); }
    loadFile(file) { this.loads = [...(this.loads || []), file]; return new Promise((_, reject) => { rejectLoad = reject; }); }
    loadURL(url) {
      this.failureUrl = url;
      if (this.closed) throw new Error('Object has been destroyed');
      events.push('failure page');
      return Promise.resolve();
    }
    close() { this.closed = true; this.emit('closed'); }
  }
  const api = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'main-window.cjs'), 'utf8'), {
    module: api, __dirname, process, URL, ...timers,
    console: { info() {}, error() {}, warn() {} },
    require: name => name === 'electron' ? { app: { isPackaged: true }, BrowserWindow: Window } : sourceRequire(name),
  });
  const win = api.exports.createMainWindow();
  return { win, events, rejectLoad };
}

test('closing during a pending load never navigates the destroyed window', async () => {
  const { win, events, rejectLoad } = windowWithPendingLoad();
  win.close();
  rejectLoad(new Error('ERR_FAILED'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, []);
});

test('a live window shows a single error page for duplicate failure callbacks', async t => {
  const { win, events, rejectLoad } = windowWithPendingLoad();
  t.after(() => win.close());
  win.webContents.emit('did-fail-load', {}, -2, 'ERR_FAILED', 'file:///index.html', true);
  rejectLoad(new Error('ERR_FAILED'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['show', 'failure page']);
});

test('private account dialog survives delayed sign-in without exposing dialog text', () => {
  const contents = fs.readFileSync(path.join(__dirname, 'main-window.cjs'), 'utf8');
  const start = contents.indexOf('(() => {', contents.indexOf('.executeJavaScript('));
  const end = contents.indexOf('})()', start);
  assert.ok(start >= 0 && end > start);
  const simulate = (beta, login, hidden = false) => {
    const script = contents.slice(start, end + 4).replaceAll('${cloudBeta || mode.hub}', String(beta));
    return vm.runInNewContext(script, {
      document: {
        getElementById: () => ({children: hidden ? [{}] : [], hidden, innerHTML: ''}),
        querySelector: selector => {
          if (login === 'saving') return selector.includes('main.nxb-account[role="status"]') ? {} : null;
          if (!login || !selector.includes('dialog.nxb-account')) return null;
          return login === 'closed' && selector.includes('dialog.nxb-account[open]') ? null : {};
        },
        body: {innerText: 'synthetic account'},
      },
      window: {location: {href: 'file:///local/index.html'}},
    });
  };
  assert.equal(simulate(true, true).booted, true);
  assert.equal(simulate(false, true).booted, false);
  assert.equal(simulate(true, false).booted, false);
  assert.equal(simulate(true, false).bodyText, '');
  assert.equal(simulate(true, 'closed').booted, false);
  assert.equal(simulate(true, false, true).booted, false);
  assert.equal(simulate(true, 'saving', true).booted, true);
});

test('#588 an interrupted switch still checks the surviving document and ignores a replaced one', async t => {
  const timers = new Map();
  const { win } = windowWithPendingLoad({
    setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  });
  t.after(() => win.close());
  const runTimers = async () => {
    for (const fn of [...timers.keys()]) if (timers.delete(fn)) fn();
    await new Promise(resolve => setImmediate(resolve));
  };
  const page = win.webContents;
  const start = () => page.emit('did-start-navigation', {}, 'file:///index.html', false, true);
  const interrupt = () => {
    start();
    page.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'file:///index.html', true);
    page.emit('did-stop-loading');
  };
  let checks = 0;
  let reloads = 0;
  win.reload = () => { reloads++; };
  page.executeJavaScript = async () => { checks++; return { booted:true }; };
  page.emit('did-finish-load');
  interrupt();
  await runTimers();
  assert.equal(checks, 1);
  assert.equal(reloads, 0);
  assert.equal(win.failureUrl, undefined);
  const obsolete = Promise.withResolvers();
  page.executeJavaScript = () => obsolete.promise;
  interrupt();
  await runTimers();
  start();
  obsolete.reject(new Error('previous document'));
  await runTimers();
  assert.equal(win.failureUrl, undefined);
  page.executeJavaScript = async () => ({ booted:false });
  interrupt();
  await runTimers();
  assert.equal(reloads, 1);
  interrupt();
  await runTimers();
  assert.equal(reloads, 1);
  assert.match(win.failureUrl, /RENDERER_BOOT_EMPTY/);
});

test('a detached launcher cannot crash the main process on a log write', () => {
  const { EventEmitter } = require('node:events');
  const stdout = new EventEmitter();
  const stderr = new EventEmitter();
  const pipe = Object.assign(new Error('broken pipe'), { code: 'EPIPE', syscall: 'write' });
  assert.throws(() => stdout.emit('error', pipe), pipe);
  isolated.exports.guardLogPipes({ stdout, stderr });
  for (const stream of [stdout, stderr]) {
    stream.emit('error', pipe);
    stream.emit('error', pipe);
    for (const other of [{ code: 'EIO', syscall: 'write' }, { code: 'EPIPE', syscall: 'read' }]) {
      const failure = Object.assign(new Error('unrelated'), other);
      assert.throws(() => stream.emit('error', failure), error => error === failure);
    }
    let handled;
    stream.once('error', error => { handled = error; });
    const error = new Error('handled elsewhere');
    stream.emit('error', error);
    assert.equal(handled, error);
  }
  assert.throws(() => new EventEmitter().emit('error', pipe), pipe);
});

test('failed renderer has a complete, private recovery page and retries only the packaged entry', async t => {
  const { win } = windowWithPendingLoad();
  t.after(() => win.close());
  win.webContents.emit('render-process-gone', {}, { reason: 'crashed', path: 'private-test-label' });
  const url = new URL(win.failureUrl);
  assert.equal(url.hash, '');
  const page = decodeURIComponent(url.pathname.split(',').slice(1).join(','));
  assert.match(page, /href="about:blank#nexus-retry" target="_blank" rel="noopener noreferrer">Zur Workspace-Auswahl/);
  assert.match(page, /RENDER_PROCESS_GONE/);
  assert.doesNotMatch(page, /private-test-label/);
  const open = url => win.webContents.open({ url }).action;
  assert.equal(open('about:blank#other'), 'deny');
  assert.equal(win.loads.length, 1);
  assert.equal(open('about:blank#nexus-retry'), 'deny');
  assert.equal(open('about:blank#nexus-retry'), 'deny');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(win.loads, [win.loads[0], win.loads[0]]);
  assert.equal(path.basename(win.loads[1]), 'index.html');
});

test('a replaced navigation cannot show a stale failure and Command-R retries an actual failure once', t => {
  const { win, events, rejectLoad } = windowWithPendingLoad();
  t.after(() => win.close());
  win.webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'file:///index.html', true);
  rejectLoad(Object.assign(new Error('aborted'), { code: 'ERR_ABORTED' }));
  return new Promise(resolve => setImmediate(resolve)).then(() => {
    assert.deepEqual(events, []);
    win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    let count = 0;
    const retry = () => win.webContents.emit('before-input-event', { preventDefault() { count++; } },
      { type: 'keyDown', key: 'r', meta: true });
    retry(); retry();
    assert.equal(count, 1);
    assert.equal(win.loads.length, 2);
  });
});
