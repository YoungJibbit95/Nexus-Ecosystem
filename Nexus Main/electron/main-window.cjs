'use strict';
const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { fileURLToPath } = require('url');

const DEV_URL = 'http://localhost:5173';
const WINDOW_SHOW_FALLBACK_MS = 4_500;
const RENDERER_BOOT_CHECK_MS = 2_800;

const isAllowedNavigation = (url, isDev, rendererIndex = path.join(__dirname, '..', 'dist', 'index.html')) => {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return false;
    if (isDev) return parsed.origin === DEV_URL;
    if (parsed.protocol !== 'file:' || parsed.hostname) return false;
    const candidate = fileURLToPath(parsed);
    const root = path.dirname(rendererIndex);
    const within = (target, base) => {
      const relative = path.relative(base, target);
      return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
    };
    const realpath = fs.realpathSync.native || fs.realpathSync;
    return within(candidate, root) && within(realpath(candidate), realpath(root));
  } catch {
    return false;
  }
};

const isAllowedExternalUrl = (url) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch { return false; }
};

// A raw # (including a CSS colour) would terminate a data URL before the body.
// Never embed renderer output, local paths or workspace contents in this page.
const buildRendererFailureHtml = reason => {
  const code = /^[A-Z_]{1,48}$/.test(reason) ? reason : 'RENDERER_LOAD_FAILED';
  const page = `<!doctype html><html lang="de"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <title>Nexus Main · Wiederherstellung</title>
    <style>body{margin:0;font:16px/1.5 system-ui;background:#101421;color:#f6f7fa;display:grid;place-items:center;min-height:100vh}
    main{max-width:34rem;padding:2rem}h1{font-size:1.5rem}code{color:#c3ceda}
    a{display:inline-block;background:#80e9ff;color:#101421;font-weight:600;padding:.7rem 1rem;border-radius:.7rem;text-decoration:none}
    a:focus-visible{outline:3px solid white;outline-offset:4px}</style></head>
    <body><main role="alert"><h1>Nexus konnte die Ansicht nicht laden</h1>
    <p>Öffne die Workspace-Auswahl erneut. Ungespeicherte Eingaben können verloren sein.</p>
    <a href="about:blank#nexus-retry" target="_blank" rel="noopener noreferrer">Zur Workspace-Auswahl</a><p><code>${code}</code></p></main></body></html>`;
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(page);
};

// A launcher may exit while Electron is still writing to its redirected console.
function guardLogPipes({ stdout, stderr }) {
  for (const stream of [stdout, stderr]) {
    stream?.prependListener('error', function onLogError(error) {
      if (error?.code === 'EPIPE' && error.syscall === 'write') return;
      // Preserve the usual EventEmitter behavior for all other errors.
      if (this.listenerCount('error') === 1) throw error;
    });
  }
}

function createMainWindow(onClosed) {
  const distIndexPath = path.join(__dirname, '..', 'dist', 'index.html');
  const hasDistIndex = fs.existsSync(distIndexPath);
  const forceDev = process.argv.includes('--dev') || process.env.ELECTRON_DEV === 'true';
  const isDev = !app.isPackaged && (forceDev || !hasDistIndex);
  const mode = require('./main-cloud-mode.cjs').mainCloudMode(app.isPackaged, require('../package.json'), process.argv);
  const cloudBeta = app.isPackaged ? ['nexus-private-daily', 'nexus-internal-cloud-beta'].includes(require('../package.json').name) : process.argv.includes('--cloud-beta');
  if ((mode.hub || cloudBeta) && isDev) throw Error('Build the internal beta before starting Nexus Main');
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    frame: false,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#1a1a2e',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      sandbox: true,
      additionalArguments: [
        ...(mode.hub ? ['--nexus-main-hub', '--nexus-cloud-beta'] : cloudBeta ? ['--nexus-cloud-beta'] :
          !app.isPackaged && process.argv.includes('--cloud-acceptance') ? ['--nexus-cloud-lab'] : []),
        ...(app.isPackaged && !forceDev && require('../package.json').name === 'nexus' ? ['--nexus-plan-chat'] : []),
      ],
      backgroundThrottling: false,
      devTools: isDev,
      allowRunningInsecureContent: false,
      webviewTag: false,
    },
  });

  let windowShown = false;
  let rendererFailed = false;
  let rendererBootTimer = null;
  let emptyRendererReloaded = false;
  let failureUrl = '';
  let navigation = 0;
  let awaitingDocument = false;
  const revealWindow = (reason) => {
    if (win.isDestroyed() || windowShown) return;
    windowShown = true;
    try {
      win.show();
    } catch {}
    console.info('[Nexus Main] window shown:', reason);
  };
  const fallbackShowTimer = setTimeout(() => {
    revealWindow('fallback-timeout');
  }, WINDOW_SHOW_FALLBACK_MS);

  const reportRendererFailure = (reason, details) => {
    if (rendererFailed || win.isDestroyed()) return;
    rendererFailed = true;
    if (rendererBootTimer) {
      clearTimeout(rendererBootTimer);
      rendererBootTimer = null;
    }
    console.error('[Nexus Main] renderer failed:', reason, details || '');
    revealWindow('renderer-failure');
    if (!isDev) {
      failureUrl = buildRendererFailureHtml(reason);
      win.loadURL(failureUrl).catch(() => {});
    }
  };

  const scheduleRendererBootCheck = (reason) => {
    if (rendererBootTimer) clearTimeout(rendererBootTimer);
    const generation = navigation;
    rendererBootTimer = setTimeout(() => {
      rendererBootTimer = null;
      if (win.isDestroyed() || rendererFailed) return;
      win.webContents
        .executeJavaScript(
          `(() => {
            const root = document.getElementById('root');
            const booted = Boolean(
              (!root?.hidden && (root?.children?.length ||
                document.querySelector('.nx-app-shell, [data-nexus-boot-ready]'))) ||
              // A closed account dialog can stay mounted after the editor leaves.
              // During save or recovery the visible notice lives outside #root.
              (${cloudBeta || mode.hub} && document.querySelector(
                'dialog.nxb-account[open], main.nxb-account[role="alert"], main.nxb-account[role="status"]'
              ))
            );
            if (booted) return { booted: true };
            return {
              booted,
              readyState: document.readyState,
              rootLength: root?.innerHTML?.length || 0,
              bodyText: ''
            };
          })()`,
          true,
        )
        .then((status) => {
          if (generation !== navigation || win.isDestroyed() || rendererFailed || status?.booted) return;
          const details = `reason=${reason} status=${JSON.stringify(status || {})}`;
          if (!isDev && !emptyRendererReloaded) {
            emptyRendererReloaded = true;
            console.warn('[Nexus Main] renderer root empty; reloading once:', details);
            win.reload();
            return;
          }
          reportRendererFailure('RENDERER_BOOT_EMPTY', details);
        })
        .catch((error) => {
          if (generation !== navigation) return;
          reportRendererFailure(
            'RENDERER_BOOT_CHECK_FAILED',
            error?.message || String(error),
          );
        });
    }, RENDERER_BOOT_CHECK_MS);
  };

  // A workspace switch starts a new document. An in-flight check of the
  // previous document can reject when Chromium destroys its execution context.
  win.webContents.on('did-start-navigation', (_event, _url, sameDocument, mainFrame) => {
    if (!mainFrame || sameDocument) return;
    navigation++;
    awaitingDocument = true;
    if (rendererBootTimer) clearTimeout(rendererBootTimer);
    rendererBootTimer = null;
  });
  const retryRenderer = () => {
    if (!rendererFailed || !failureUrl || win.isDestroyed()) return;
    rendererFailed = false;
    failureUrl = '';
    emptyRendererReloaded = false;
    win.loadFile(distIndexPath).catch(error => {
      if (error?.code !== 'ERR_ABORTED') reportRendererFailure('DIST_INDEX_LOAD_FAILED', error?.message);
    });
  };
  win.webContents.on('before-input-event', (event, input) => {
    if (!rendererFailed || !failureUrl || input.type !== 'keyDown' || input.isAutoRepeat) return;
    if ((input.control || input.meta) && input.key?.toLowerCase() === 'r') {
      event.preventDefault();
      retryRenderer();
    }
  });

  if (isDev) {
    win.loadURL(DEV_URL).catch((error) => {
      if (win.isDestroyed() || rendererFailed) return;
      if (hasDistIndex) {
        void win.loadFile(distIndexPath).catch((fallbackError) => {
          reportRendererFailure(
            'DEV_AND_DIST_LOAD_FAILED',
            `${error?.message || String(error)} | ${fallbackError?.message || String(fallbackError)}`,
          );
        });
        return;
      }
      reportRendererFailure('DEV_URL_LOAD_FAILED', error?.message || String(error));
    });
  } else {
    win.loadFile(distIndexPath).catch((error) => {
      if (error?.code !== 'ERR_ABORTED') reportRendererFailure('DIST_INDEX_LOAD_FAILED', error?.message || String(error));
    });
  }

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || win.isDestroyed() || rendererFailed || errorCode === -3) return;

    if (isDev && hasDistIndex) {
      const isDevMainUrl = typeof validatedURL === 'string'
        && (validatedURL === DEV_URL || validatedURL.startsWith(`${DEV_URL}/`));
      if (isDevMainUrl && !win.webContents.isLoadingMainFrame()) {
        void win.loadFile(distIndexPath).catch((error) => {
          reportRendererFailure('DEV_FALLBACK_DIST_LOAD_FAILED', error?.message || String(error));
        });
        return;
      }
    }

    reportRendererFailure(
      'DID_FAIL_LOAD',
      `code=${errorCode} desc=${errorDescription} url=${validatedURL}`,
    );
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    reportRendererFailure(
      'RENDER_PROCESS_GONE',
      details ? JSON.stringify(details) : 'no-details',
    );
  });
  win.webContents.on('preload-error', (_event, preloadPath, error) => {
    reportRendererFailure(
      'PRELOAD_ERROR',
      `${preloadPath}: ${error?.message || String(error)}`,
    );
  });
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    const prefix = `[Nexus Main renderer:${level}]`;
    const suffix = sourceId ? ` (${sourceId}:${line || 0})` : '';
    if (level >= 2) {
      console.error(prefix, `${message}${suffix}`);
      return;
    }
    console.log(prefix, `${message}${suffix}`);
  });
  // A cancelled top-level reload can stop without did-finish-load. Its
  // did-start-navigation already cancelled the previous document's check.
  // Wait until loading stops so an overlapping replacement can finish first.
  win.webContents.on('did-stop-loading', () => {
    if (!awaitingDocument || rendererFailed || win.isDestroyed()) return;
    awaitingDocument = false;
    scheduleRendererBootCheck('navigation-stopped');
  });
  win.webContents.on('did-finish-load', () => {
    awaitingDocument = false;
    if (!rendererFailed) {
      revealWindow('did-finish-load');
      scheduleRendererBootCheck('did-finish-load');
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    // Chromium restricts top-level navigation from data: pages. Consume the
    // fixed recovery link locally and never create another window.
    if (rendererFailed && failureUrl && url === 'about:blank#nexus-retry') {
      setTimeout(retryRenderer, 0);
    } else if (isAllowedExternalUrl(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  const guardNavigation = (event, url) => {
    if (!isAllowedNavigation(url, isDev, distIndexPath)) {
      event.preventDefault();
    }
  };
  win.webContents.on('will-navigate', guardNavigation);
  win.webContents.on('will-redirect', guardNavigation);
  win.webContents.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame || !isAllowedNavigation(event.url, isDev, distIndexPath)) event.preventDefault();
  });

  win.once('ready-to-show', () => {
    revealWindow('ready-to-show');
  });

  win.on('closed', () => {
    clearTimeout(fallbackShowTimer);
    if (rendererBootTimer) clearTimeout(rendererBootTimer);
    if (typeof onClosed === 'function') onClosed();
  });

  return win;
}

module.exports = { createMainWindow, guardLogPipes, isAllowedNavigation, isAllowedExternalUrl };
