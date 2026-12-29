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
let workspaceGeneration = 0;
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
    return { ok: false, error: error?.message || 'path cannot be resolved safely', code: error?.code };
  }

  // A managed document must not redirect to another file in the same workspace.
  if (activeWorkspaceRoot && isWithinRoot(normalized.value, path.join(activeWorkspaceRoot, 'Nexus Files')) &&
      path.relative(normalized.value, authorizedPath) !== '') return accessRequired();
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
  // Avoid overlapping handles on Windows during a revision-checked replacement.
  const pendingWrites = new Set();
  // Only for the managed document tree. Moves must preserve the old bytes
  // and must never replace a file with the same title.
  registerTrustedHandler('fs:organizeDocuments', getMainWindow, (_event, target, previous, revision) => {
    try {
      if (!activeWorkspaceRoot) return accessRequired();
      const base = path.join(activeWorkspaceRoot, 'Nexus Files');
      const managed = value => {
        const checked = assertAllowedPath(value, { allowMissing: true });
        if (!checked.ok || checked.value !== path.resolve(value) || !isWithinRoot(checked.value, base)) throw Error('Ungültiger Dokumentpfad.');
        return checked.value;
      };
      const next = managed(target);
      if (previous === undefined) {
        fs.mkdirSync(next, { recursive: true });
      } else {
        const old = managed(previous);
        const info = fs.lstatSync(old);
        if (!info.isFile() || info.size > MAX_WORKSPACE_BYTES || pendingWrites.has(old) || pendingWrites.has(next) ||
            !/\.(md|nxtask|nxreminder|nxcanvas|nxblock|nxevent)$/.test(old) ||
            path.extname(next) !== path.extname(old) || revisionOf(fs.readFileSync(old)) !== revision) {
          throw Error('Dokument wurde extern geändert. Erst abgleichen.');
        }
        fs.mkdirSync(path.dirname(next), { recursive: true });
        fs.linkSync(old, next);
        fs.unlinkSync(old);
      }
      return { ok: true };
    } catch (error) { return { ok: false, error: error.message, code: error.code }; }
  });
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
    workspaceGeneration++;
    activeWorkspaceRoot = null;
    selectedRoots.clear();
  });

  registerTrustedHandler('fs:read', getMainWindow, async (event, filePath) => {
    const generation = workspaceGeneration;
    try {
      const check = assertAllowedPath(filePath, { allowMissing: true });
      if (!check.ok) {
        return check;
      }

      const stats = await fs.promises.stat(check.value);
      if (!stats.isFile()) {
        return { ok: false, error: 'path is not a file' };
      }
      if (stats.size > (isWorkspaceRuntime(check.value) ? MAX_WORKSPACE_BYTES : MAX_READ_BYTES)) {
        return { ok: false, error: `file too large (${stats.size} bytes)` };
      }

      if (generation !== workspaceGeneration || !isPathAllowed(check.value)) return accessRequired();
      const bytes = await fs.promises.readFile(check.value);
      assertTrustedSender(event, getMainWindow);
      if (generation !== workspaceGeneration || !isPathAllowed(check.value)
          || canonicalizeExistingPath(check.value) !== check.value) return accessRequired();
      if (bytes.length > (isWorkspaceRuntime(check.value) ? MAX_WORKSPACE_BYTES : MAX_READ_BYTES)) {
        return { ok: false, error: 'file too large' };
      }
      return { ok: true, data: bytes.toString('utf-8'), revision: revisionOf(bytes) };
    } catch (e) {
      return { ok: false, error: e.message, code: typeof e.code === 'string' ? e.code : undefined };
    }
  });

  registerTrustedHandler('fs:readDir', getMainWindow, async (event, dirPath, recursive = true, offset = 0) => {
    const generation = workspaceGeneration;
    try {
      if (typeof recursive !== 'boolean' || !Number.isSafeInteger(offset) || offset < 0 || (recursive && offset)) {
        return { ok: false, error: 'invalid directory request' };
      }
      const check = assertAllowedPath(dirPath);
      if (!check.ok) {
        return check;
      }

      const stats = await fs.promises.stat(check.value);
      if (!stats.isDirectory()) {
        return { ok: false, error: 'path is not a directory' };
      }

      const entries = [];
      const stack = [check.value];
      const maxEntries = recursive ? 2_500 : 500;
      const authorized = () => generation === workspaceGeneration && isPathAllowed(check.value);

      while (stack.length > 0) {
        if (!authorized()) return accessRequired();
        const currentDir = stack.pop();
        const dirEntries = await fs.promises.readdir(currentDir, { withFileTypes: true });
        const end = recursive ? dirEntries.length : Math.min(dirEntries.length, offset + maxEntries);
        for (let i = offset; i < end; i += 24) {
          if (!authorized()) return accessRequired();
          const batch = await Promise.all(dirEntries.slice(i, Math.min(i + 24, end)).map(async entry => {
            if (entry.isSymbolicLink()) return;
            try {
              const file = await fs.promises.realpath(path.join(currentDir, entry.name));
              if (!isPathAllowed(file) || !isWithinRoot(file, currentDir)) return;
              const info = await fs.promises.lstat(file);
              if (info.isSymbolicLink()) return;
              return { path: file, isDirectory: info.isDirectory(), size: info.size, mtimeMs: info.mtimeMs };
            } catch (error) {
              if (error.code !== 'ENOENT') throw error;
            }
          }));
          for (const item of batch) {
            if (!item) continue;
            if (entries.length === maxEntries) {
              return { ok: false, code: 'DIRECTORY_LIMIT', error: 'Mehr als 2.500 Einträge. Bitte einen kleineren Projektordner auswählen.' };
            }
            entries.push(item);
            if (recursive && item.isDirectory) stack.push(item.path);
          }
        }
        assertTrustedSender(event, getMainWindow);
        if (!authorized()) return accessRequired();
        if (!recursive && end < dirEntries.length) return { ok: true, entries, nextOffset: end };
      }

      return { ok: true, entries };
    } catch (e) {
      return { ok: false, error: e.message, code: e.code };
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

  registerTrustedHandler('fs:writeWorkspaceFile', getMainWindow, async (event, filePath, content, expectedRevision) => {
    if (!activeWorkspaceRoot) return accessRequired();
    const generation = workspaceGeneration;
    if (typeof content !== 'string') {
      return { ok: false, error: 'Der Dateiinhalt muss Text sein.' };
    }
    if (expectedRevision !== null && (typeof expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(expectedRevision))) {
      return { ok: false, error: 'Ungültiger Dateistand.' };
    }
    let staging;
    let writing;
    try {
      const check = assertAllowedPath(filePath, { allowMissing: true });
      if (!check.ok) return check;
      if (pendingWrites.has(check.value)) {
        return { ok: false, code: 'WORKSPACE_CONFLICT', error: 'Diese Datei wird bereits gespeichert.' };
      }
      writing = check.value;
      pendingWrites.add(writing);
      const maxBytes = isWorkspaceRuntime(check.value) ? MAX_WORKSPACE_BYTES : MAX_WRITE_BYTES;
      if (Buffer.byteLength(content, 'utf8') > maxBytes) {
        return { ok: false, error: 'Datei überschreitet das Speicherlimit von ' + (maxBytes / 1024 / 1024) + ' MB.' };
      }
      const parent = path.dirname(check.value);
      fs.mkdirSync(parent, { recursive: true });
      const exists = fs.existsSync(check.value);
      const stat = exists ? fs.statSync(check.value) : null;
      if (stat && (!stat.isFile() || stat.size > Math.max(MAX_READ_BYTES, maxBytes))) return { ok: false, error: 'Die vorhandene Datei kann nicht aktualisiert werden.' };
      if (exists !== (expectedRevision !== null)) {
        return { ok: false, code: 'WORKSPACE_CONFLICT', error: 'Die Datei wurde außerhalb von Nexus geändert.' };
      }
      // Prepare bytes off the event loop. Keep the final identity check and
      // publication together so concurrent saves cannot both win a revision.
      const temporaryPath = path.join(parent, '.nexus-write-' + randomUUID());
      const output = await fs.promises.open(temporaryPath, 'wx', stat?.mode);
      staging = temporaryPath;
      try {
        await output.writeFile(content, 'utf8');
      } finally {
        await output.close();
      }
      const allowed = () => generation === workspaceGeneration && activeWorkspaceRoot
        && isPathAllowed(check.value) && canonicalizeExistingPath(parent) === parent;
      if (!allowed()) return accessRequired();
      const previous = exists ? await fs.promises.readFile(check.value) : null;
      assertTrustedSender(event, getMainWindow);
      if (!allowed()) return accessRequired();
      if (exists) {
        const latest = fs.lstatSync(check.value);
        if (!latest.isFile() || latest.dev !== stat.dev || latest.ino !== stat.ino ||
            latest.ctimeMs !== stat.ctimeMs || latest.mtimeMs !== stat.mtimeMs ||
            latest.size !== stat.size || revisionOf(previous) !== expectedRevision) {
          return { ok: false, code: 'WORKSPACE_CONFLICT', error: 'Die Datei wurde außerhalb von Nexus geändert.' };
        }
        fs.renameSync(staging, check.value);
        staging = undefined;
      } else {
        // Exclusive publication. Removable drives may lack hard-link support.
        try { fs.linkSync(staging, check.value); }
        catch (error) {
          if (!['EPERM', 'ENOTSUP', 'ENOSYS', 'EXDEV'].includes(error.code)) throw error;
          fs.copyFileSync(staging, check.value, fs.constants.COPYFILE_EXCL);
        }
      }
      return { ok: true, revision: revisionOf(content) };
    } catch (error) {
      return { ok: false, code: error.code, error: error.message };
    } finally {
      if (writing) pendingWrites.delete(writing);
      if (staging) try {
        if (canonicalizeExistingPath(path.dirname(staging)) === path.dirname(staging)) fs.unlinkSync(staging);
      } catch { /* preserve the original error */ }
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

function registerIpcHandlers(getMainWindow, registerAgentBridge) {
  registerWindowHandlers(getMainWindow);
  registerFileHandlers(getMainWindow);
  registerNotificationHandler(getMainWindow);
  registerAgentBridge?.(getMainWindow, registerTrustedHandler, directory => {
    if (activeWorkspaceRoot) throw new Error('Zuerst den aktiven Workspace schließen.');
    selectedRoots.add(directory);
  }, require('electron'));
}

module.exports = {
  registerIpcHandlers,
  registerTrustedHandler,
  assertAllowedPath,
  assertTrustedSender,
  resolvePathForAuthorization,
};
