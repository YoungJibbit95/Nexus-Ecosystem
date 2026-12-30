'use strict';
const { app, BrowserWindow } = require('electron');
const { execSync } = require('child_process');
const path = require('path');
const { createMainWindow, guardLogPipes } = require('./electron/main-window.cjs');
const { applySecurityHeaders } = require('./electron/security.cjs');
const { registerIpcHandlers } = require('./electron/ipc-handlers.cjs');

guardLogPipes(process);

let mainWindow = null;
const shouldEnableGpuSwitches = process.env.NEXUS_FORCE_GPU_SWITCHES === '1';
const isDevInstance = process.argv.includes('--dev') || process.env.ELECTRON_DEV === 'true';

const isRosettaTranslated = () => {
  if (process.platform !== 'darwin') return false;
  if (process.arch !== 'x64') return false;
  try {
    const value = execSync('/usr/sbin/sysctl -in sysctl.proc_translated', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    return value === '1';
  } catch {
    return false;
  }
};

if (shouldEnableGpuSwitches) {
  // Keep GPU overrides opt-in only to avoid build-only driver regressions.
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
  app.commandLine.appendSwitch('enable-native-gpu-memory-buffers');
}

const cloudLab = !app.isPackaged && process.argv.includes('--cloud-acceptance');
const mode = require('./electron/main-cloud-mode.cjs').mainCloudMode(app.isPackaged, require('./package.json'), process.argv);
const cloudBeta = app.isPackaged ? ['nexus-private-daily', 'nexus-internal-cloud-beta'].includes(require('./package.json').name) : process.argv.includes('--cloud-beta');
if ((mode.hub || cloudBeta) && (isDevInstance || cloudLab)) throw Error('Conflicting Cloud build modes');
let testSession;
if (cloudLab) {
  // Operator supplies only a disposable fixture session. Never inherit it in Chromium.
  testSession = process.env.NEXUS_SYNTHETIC_SESSION;
  delete process.env.NEXUS_SYNTHETIC_SESSION;
  app.setPath('userData', path.join(app.getPath('appData'), 'nexus-cloud-acceptance'));
} else if (cloudBeta) {
  delete process.env.NEXUS_SYNTHETIC_SESSION;
  app.setPath('userData', path.join(app.getPath('appData'), require('./package.json').name==='nexus-private-daily' ? 'nexus-cloud-daily' : 'nexus-cloud-beta'));
} else if (isDevInstance) {
  app.setPath('userData', path.join(app.getPath('appData'), 'nexus-dev'));
}

if (isRosettaTranslated()) {
  console.warn(
    '[Nexus Main] running under Rosetta translation (x64 on Apple Silicon). ' +
      'Use the arm64 build for production performance.',
  );
}

function bootMainWindow() {
  mainWindow = createMainWindow(() => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    applySecurityHeaders({ isDev: isDevInstance || !app.isPackaged });
    registerIpcHandlers(() => mainWindow, require('./electron/agent-bridge.cjs').registerAgentBridge);
    if (app.isPackaged && !isDevInstance && require('./package.json').name === 'nexus') {
      require('./electron/plan-chat.cjs').registerPlanChat(() => mainWindow,
        require('./electron/ipc-handlers.cjs').registerTrustedHandler, require('electron'));
    }
    if (cloudBeta || mode.hub) {
      require('./electron/cloud-beta.cjs').registerBeta(() => mainWindow,
        require('./electron/ipc-handlers.cjs').registerTrustedHandler, require('electron'));
    }
    if (cloudLab) {
      require('./electron/cloud-acceptance.cjs').registerLab(() => mainWindow,
        require('./electron/ipc-handlers.cjs').registerTrustedHandler, require('electron'), testSession);
      testSession = undefined;
    }
    bootMainWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) bootMainWindow();
  });

  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      return;
    }
    if (app.isReady()) {
      bootMainWindow();
    }
  });
}
