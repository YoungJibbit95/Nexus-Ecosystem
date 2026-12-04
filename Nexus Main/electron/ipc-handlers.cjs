'use strict';
const { dialog, ipcMain, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { createHash, randomUUID } = require('crypto');

const MAX_READ_BYTES = 5 * 1024 * 1024;
const MAX_WRITE_BYTES = 2 * 1024 * 1024;
const MAX_WORKSPACE_BYTES = 16 * 1024 * 1024;
const resolveAllowedRoots = () => {
  const envValue = process.env.NEXUS_ALLOWED_FS_ROOTS;
  const roots = envValue
    ? envValue.split(path.delimiter).map((entry) => entry.trim()).filter(Boolean)
    : [];

  return roots.map((root) => path.resolve(root));
};

const canonicalizeExistingPath = (targetPath) => {
  const realpath = fs.realpathSync.native || fs.realpathSync;
  return realpath(targetPath);
};

const ALLOWED_ROOTS = resolveAllowedRoots().map((rootPath) => {
  try {
    const canonical = canonicalizeExistingPath(rootPath);
    return fs.statSync(canonical).isDirectory() ? canonical : null;
  } catch {
    return null;
  }
}).filter(Boolean);
const selectedRoots = new Set();
let activeWorkspaceRoot = null;
const revisionOf = (content) => createHash('sha256').update(content).digest('hex');
const isWorkspaceRuntime = (file) => [...selectedRoots].some(root => {
  const relative = path.relative(root, file);
  return relative === path.join('state', 'runtime.json')
    || relative === path.join('Nexus Workspace', 'state', 'runtime.json');
});

const accessRequired = () => ({
  ok: false,
  code: 'WORKSPACE_ACCESS_REQUIRED',
  error: 'Bitte den Workspace-Ordner in dieser Sitzung erneut auswaehlen.',
});

const normalizePathInput = (value) => {
  if (typeof value !== 'string') {
    return { ok: false, error: 'invalid path type' };
  }

  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, error: 'invalid path value' };
  }

  return { ok: true, value: path.resolve(trimmed) };
};

const isWithinRoot = (targetPath, rootPath) => {
  const relative = path.relative(rootPath, targetPath);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

const resolvePathForAuthorization = (targetPath, allowMissing = false) => {
  if (!allowMissing || fs.existsSync(targetPath)) {
    return canonicalizeExistingPath(targetPath);
  }

  const missingSegments = [];
  let existingAncestor = targetPath;
  while (!fs.existsSync(existingAncestor)) {
    // existsSync follows links: a dangling link is not an ordinary missing path.
    try {
      if (fs.lstatSync(existingAncestor).isSymbolicLink()) throw new Error('dangling symbolic link is not allowed');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const parent = path.dirname(existingAncestor);
    if (parent === existingAncestor) {
      throw new Error('path has no existing ancestor');
    }
    missingSegments.unshift(path.basename(existingAncestor));
    existingAncestor = parent;
  }

  return path.resolve(canonicalizeExistingPath(existingAncestor), ...missingSegments);
};

const isPathAllowed = (targetPath) => activeWorkspaceRoot
  ? isWithinRoot(targetPath, activeWorkspaceRoot)
  : [...ALLOWED_ROOTS, ...selectedRoots].some((rootPath) => isWithinRoot(targetPath, rootPath));

const assertAllowedPath = (inputPath, options = {}) => {
  const normalized = normalizePathInput(inputPath);
  if (!normalized.ok) {
    return { ok: false, error: normalized.error };
  }
  if (!activeWorkspaceRoot && ALLOWED_ROOTS.length === 0 && selectedRoots.size === 0) return accessRequired();

  let authorizedPath;
  try {
    authorizedPath = resolvePathForAuthorization(normalized.value, options.allowMissing === true);
  } catch (error) {
    return { ok: false, error: error?.message || 'path cannot be resolved safely' };
  }

  if (!isPathAllowed(authorizedPath)) {
    return accessRequired();
  }

  return { ok: true, value: authorizedPath };
};

const assertTrustedSender = (event, getMainWindow) => {
  const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
  if (!win || win.isDestroyed?.() || win.webContents?.isDestroyed?.() || event?.sender !== win.webContents) {
    throw new Error('untrusted IPC sender');
  }
  if (!event.senderFrame || !win.webContents.mainFrame || event.senderFrame !== win.webContents.mainFrame) {
    throw new Error('IPC is restricted to the main renderer frame');
  }
  return win;
};

const registerTrustedHandler = (channel, getMainWindow, handler) => {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedSender(event, getMainWindow);
    return handler(event, ...args);
  });
};

function registerWindowHandlers(getMainWindow) {
  registerTrustedHandler('window:minimize', getMainWindow, () => getMainWindow()?.minimize());
  registerTrustedHandler('window:maximize', getMainWindow, () => {
    const win = getMainWindow();
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  registerTrustedHandler('window:close', getMainWindow, () => getMainWindow()?.close());
}

function registerFileHandlers(getMainWindow) {
  registerTrustedHandler('fs:pickDirectory', getMainWindow, async (event, suggestedPath) => {
    try {
      const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
      const result = await dialog.showOpenDialog(win || undefined, {
        title: 'Nexus Workspace Ordner auswählen',
        properties: ['openDirectory', 'createDirectory'],
        ...(typeof suggestedPath === 'string' && suggestedPath.length <= 500 ? { defaultPath: suggestedPath } : {}),
      });
      if (result.canceled || !result.filePaths?.length) {
        return { ok: false, canceled: true };
      }

      // The native selection, never a renderer-provided path, grants authority.
      if (assertTrustedSender(event, getMainWindow) !== win) return accessRequired();
      const selected = normalizePathInput(result.filePaths[0]);
      if (!selected.ok) return selected;
      const canonical = canonicalizeExistingPath(selected.value);
      if (!fs.statSync(canonical).isDirectory()) return { ok: false, error: 'Selected root is not a directory' };
      selectedRoots.add(canonical);
      return { ok: true, path: canonical };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  registerTrustedHandler('fs:activateWorkspace', getMainWindow, (_event, directory) => {
    try {
      const input = normalizePathInput(directory);
      if (!input.ok) return input;
      const root = canonicalizeExistingPath(input.value);
      if (!selectedRoots.has(root) || (activeWorkspaceRoot && activeWorkspaceRoot !== root)) return accessRequired();
      activeWorkspaceRoot = root;
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  registerTrustedHandler('fs:releaseWorkspace', getMainWindow, () => {
    activeWorkspaceRoot = null;
    selectedRoots.clear();
  });

  registerTrustedHandler('fs:read', getMainWindow, async (_, filePath) => {
    try {
      const check = assertAllowedPath(filePath, { allowMissing: true });
      if (!check.ok) {
        return check;
      }

      const stats = fs.statSync(check.value);
      if (!stats.isFile()) {
        return { ok: false, error: 'path is not a file' };
      }
      if (stats.size > (isWorkspaceRuntime(check.value) ? MAX_WORKSPACE_BYTES : MAX_READ_BYTES)) {
        return { ok: false, error: `file too large (${stats.size} bytes)` };
      }

      const bytes = fs.readFileSync(check.value);
      return { ok: true, data: bytes.toString('utf-8'), revision: revisionOf(bytes) };
    } catch (e) {
      return { ok: false, error: e.message, code: typeof e.code === 'string' ? e.code : undefined };
    }
  });

  registerTrustedHandler('fs:readDir', getMainWindow, async (_, dirPath, recursive = true) => {
    try {
      const check = assertAllowedPath(dirPath);
      if (!check.ok) {
        return check;
      }

      const stats = fs.statSync(check.value);
      if (!stats.isDirectory()) {
        return { ok: false, error: 'path is not a directory' };
      }

      const entries = [];
      const stack = [check.value];
      const maxEntries = 2_500;

      while (stack.length > 0) {
        const currentDir = stack.pop();
        const dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
        for (const entry of dirEntries) {
          if (entry.isSymbolicLink()) continue;
          const absPath = path.resolve(currentDir, entry.name);
          const authorizedEntry = assertAllowedPath(absPath);
          if (!authorizedEntry.ok) continue;
          const entryStats = fs.statSync(authorizedEntry.value);
          entries.push({
            path: authorizedEntry.value,
            isDirectory: entry.isDirectory(),
            size: entryStats.size || 0,
            mtimeMs: entryStats.mtimeMs || 0,
          });
          if (entries.length >= maxEntries) {
            return { ok: true, entries };
          }
          if (recursive && entry.isDirectory()) {
            stack.push(authorizedEntry.value);
          }
        }
      }

      return { ok: true, entries };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  registerTrustedHandler('fs:write', getMainWindow, async (_, filePath, content, exclusive = false) => {
    try {
      const check = assertAllowedPath(filePath, { allowMissing: true });
      if (!check.ok) {
        return check;
      }

      if (typeof content !== 'string') {
        return { ok: false, error: 'content must be a string' };
      }
      if (typeof exclusive !== 'boolean') return { ok: false, error: 'exclusive must be a boolean' };

      const payloadSize = Buffer.byteLength(content, 'utf8');
      if (payloadSize > MAX_WRITE_BYTES) {
        return { ok: false, error: `content too large (${payloadSize} bytes)` };
      }

      fs.mkdirSync(path.dirname(check.value), { recursive: true });
      fs.writeFileSync(check.value, content, { encoding: 'utf-8', flag: exclusive ? 'wx' : 'w' });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message, code: typeof e.code === 'string' ? e.code : undefined };
    }
  });

  registerTrustedHandler('fs:writeWorkspaceFile', getMainWindow, (_event, filePath, content, expectedRevision) => {
    if (!activeWorkspaceRoot) return accessRequired();
    if (typeof content !== 'string') {
      return { ok: false, error: 'Der Dateiinhalt muss Text sein.' };
    }
    if (expectedRevision !== null && (typeof expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(expectedRevision))) {
      return { ok: false, error: 'Ungültiger Dateistand.' };
    }
    let staging;
    try {
      const check = assertAllowedPath(filePath, { allowMissing: true });
      if (!check.ok) return check;
      const maxBytes = isWorkspaceRuntime(check.value) ? MAX_WORKSPACE_BYTES : MAX_WRITE_BYTES;
      if (Buffer.byteLength(content, 'utf8') > maxBytes) {
        return { ok: false, error: 'Datei überschreitet das Speicherlimit von ' + (maxBytes / 1024 / 1024) + ' MB.' };
      }
      const parent = path.dirname(check.value);
      fs.mkdirSync(parent, { recursive: true });
      const exists = fs.existsSync(check.value);
      const stat = exists ? fs.statSync(check.value) : null;
      if (stat && (!stat.isFile() || stat.size > Math.max(MAX_READ_BYTES, maxBytes))) return { ok: false, error: 'Die vorhandene Datei kann nicht aktualisiert werden.' };
      const current = exists ? revisionOf(fs.readFileSync(check.value)) : null;
      if (current !== expectedRevision) {
        return { ok: false, code: 'WORKSPACE_CONFLICT', error: 'Die Datei wurde außerhalb von Nexus geändert.' };
      }
      if (!exists) {
        fs.writeFileSync(check.value, content, { encoding: 'utf8', flag: 'wx' });
      } else {
        const temporaryPath = path.join(parent, '.nexus-write-' + randomUUID());
        fs.writeFileSync(temporaryPath, content, { encoding: 'utf8', flag: 'wx', mode: stat.mode });
        staging = temporaryPath;
        if (revisionOf(fs.readFileSync(check.value)) !== expectedRevision) {
          return { ok: false, code: 'WORKSPACE_CONFLICT', error: 'Die Datei wurde außerhalb von Nexus geändert.' };
        }
        fs.renameSync(staging, check.value);
        staging = undefined;
      }
      return { ok: true, revision: revisionOf(content) };
    } catch (error) {
      return { ok: false, code: error.code, error: error.message };
    } finally {
      if (staging) try { fs.unlinkSync(staging); } catch { /* preserve the original error */ }
    }
  });
}

function registerNotificationHandler(getMainWindow) {
  registerTrustedHandler('notify', getMainWindow, (_, title, body) => {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  });
}

function registerIpcHandlers(getMainWindow) {
  registerWindowHandlers(getMainWindow);
  registerFileHandlers(getMainWindow);
  registerNotificationHandler(getMainWindow);
}

module.exports = {
  registerIpcHandlers,
  assertAllowedPath,
  assertTrustedSender,
  resolvePathForAuthorization,
};
