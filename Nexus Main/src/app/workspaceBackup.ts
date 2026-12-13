import type { ThemeTransferPayload } from "../views/settings/themeTransfer";
import { validateWorkspaceBackupData } from "./workspaceBackupValidation";
import { preparePlanningDocument } from "../../../packages/nexus-core/src/planning/formats";
import type { PlanningDocument } from "../../../packages/nexus-core/src/planning/domain";
import { prepareReminderPortable, type ReminderPortableState } from "../../../packages/nexus-core/src/reminders/reminderDomain";
import { workspaceStorageKey } from "./workspaceScope";

export const WORKSPACE_BACKUP_SCHEMA_VERSION = 2;
export const WORKSPACE_BACKUP_DB_NAME = "nexus-main-workspace-backups-v1";
export const WORKSPACE_BACKUP_STORE_NAME = "snapshots";
export const WORKSPACE_BACKUP_MAX_LOCAL = 8;

export type WorkspaceBackupReason = "manual" | "before-restore" | "import-preview";

export type WorkspaceBackupSnapshot = {
  schemaVersion: 1 | 2;
  id: string;
  label: string;
  reason: WorkspaceBackupReason;
  createdAt: string;
  appVersion: "6.0.0";
  checksum: string;
  stats: WorkspaceBackupStats;
  data: {
    app: {
      notes: unknown[];
      openNoteIds: string[];
      activeNoteId: string | null;
      codes: unknown[];
      openCodeIds: string[];
      activeCodeId: string | null;
      tasks: unknown[];
      reminders: unknown[];
      folders: unknown[];
      activities: unknown[];
    };
    canvas: {
      canvases: unknown[];
      activeCanvasId: string | null;
      viewport: unknown;
    };
    workspaces: {
      workspaces: unknown[];
      activeWorkspaceId: string | null;
    };
    workspaceFs: {
      rootPath: string;
      autoSync: boolean;
      lastSyncAt: string | null;
      lastSyncMode: string | null;
    };
    terminal: {
      history: unknown[];
      lastCommand: string;
      macros: Record<string, string[]>;
      recordingMacro: string | null;
      undoStack: string[];
      redoStack: string[];
    };
    theme?: ThemeTransferPayload;
    planning?: PlanningDocument;
    reminderOccurrences?: ReminderPortableState;
  };
};

export type WorkspaceBackupStats = {
  notes: number;
  codes: number;
  tasks: number;
  reminders: number;
  folders: number;
  activities: number;
  canvases: number;
  canvasNodes: number;
  workspaces: number;
  macros: number;
  bytes: number;
};

export type WorkspaceBackupMeta = Pick<
  WorkspaceBackupSnapshot,
  "id" | "label" | "reason" | "createdAt" | "appVersion" | "checksum" | "stats"
>;

export type WorkspaceBackupConflict = {
  type: "note" | "code" | "task" | "reminder" | "folder" | "canvas" | "workspace";
  id: string;
  title: string;
  currentUpdated?: string;
  incomingUpdated?: string;
};

export type WorkspaceBackupPreview = {
  incoming: WorkspaceBackupStats;
  current: WorkspaceBackupStats;
  conflicts: WorkspaceBackupConflict[];
  newItems: number;
  replaceWarnings: string[];
};

type SnapshotSources = {
  app: any;
  canvas: any;
  workspaces: any;
  workspaceFs: any;
  terminal: any;
  theme?: ThemeTransferPayload;
  planning?: PlanningDocument;
  reminderOccurrences?: ReminderPortableState;
  label?: string;
  reason?: WorkspaceBackupReason;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const strArr = (value: unknown): string[] => arr(value).filter((item): item is string => typeof item === "string");
const stringOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

const appendHash = (hash: number, text: string) => {
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash;
};

const hex = (hash: number) => (hash >>> 0).toString(16).padStart(8, "0");
export const hashWorkspaceBackupText = (text: string) => hex(appendHash(2166136261, text));

// Keep the schema 1/2 UTF-16 wire format, including the legacy undefined theme.
// Feed the checksum directly instead of rebuilding every parent string.
function backupDigest(value: unknown) {
  let hash = 2166136261;
  let length = 0;
  const keys = new Map<string, string>();
  const write = (text: string) => {
    length += text.length;
    hash = appendHash(hash, text);
  };
  function visit(item: unknown, arrayItem = false) {
    if (Array.isArray(item)) {
      write("[");
      for (let i = 0; i < item.length; i++) {
        if (i) write(",");
        visit(item[i], true);
      }
      write("]");
    } else if (isRecord(item)) {
      write("{");
      let first = true;
      for (const key of Object.keys(item).sort()) {
        if (!first) write(",");
        first = false;
        let token = keys.get(key);
        if (token === undefined) {
          token = JSON.stringify(key) + ":";
          if (keys.size < 512) keys.set(key, token);
        }
        write(token);
        visit(item[key]);
      }
      write("}");
    } else {
      write(JSON.stringify(item) ?? (arrayItem ? "" : "undefined"));
    }
  }
  visit(value);
  return { checksum: hex(hash), length };
}

// Both sides of a preview are JSON data. Compare directly and stop at the
// first difference, even for entities containing entire boards or documents.
function sameBackupValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left)) {
    if (!Array.isArray(right) || left.length !== right.length) return false;
    for (let i = 0; i < left.length; i++) if (!sameBackupValue(left[i], right[i])) return false;
    return true;
  }
  if (!isRecord(left) || !isRecord(right)) return false;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(right, key) || !sameBackupValue(left[key], right[key])) return false;
  }
  return true;
}

const nowIso = () => new Date().toISOString();

const makeId = () => `backup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const itemTitle = (item: unknown) => {
  if (!isRecord(item)) return "Untitled";
  return String(item.title || item.name || item.id || "Untitled");
};

const itemUpdated = (item: unknown) => {
  if (!isRecord(item)) return undefined;
  const updated = item.updated || item.lastSaved || item.lastAccessed || item.created;
  return typeof updated === "string" ? updated : undefined;
};

const countCanvasNodes = (canvases: unknown[]) =>
  canvases.reduce<number>((total, canvas) => total + (isRecord(canvas) ? arr(canvas.nodes).length : 0), 0);

const buildStats = (data: WorkspaceBackupSnapshot["data"], bytes = 0): WorkspaceBackupStats => ({
  notes: data.app.notes.length,
  codes: data.app.codes.length,
  tasks: data.app.tasks.length,
  reminders: data.app.reminders.length,
  folders: data.app.folders.length,
  activities: data.app.activities.length,
  canvases: data.canvas.canvases.length,
  canvasNodes: countCanvasNodes(data.canvas.canvases),
  workspaces: data.workspaces.workspaces.length,
  macros: Object.keys(data.terminal.macros || {}).length,
  bytes,
});

const buildBackupBase = ({
  app,
  canvas,
  workspaces,
  workspaceFs,
  terminal,
  theme,
  planning,
  reminderOccurrences,
  label,
  reason = "manual",
}: SnapshotSources) => {
  const data: WorkspaceBackupSnapshot["data"] = {
    app: {
      notes: arr(app?.notes),
      openNoteIds: strArr(app?.openNoteIds),
      activeNoteId: stringOrNull(app?.activeNoteId),
      codes: arr(app?.codes),
      openCodeIds: strArr(app?.openCodeIds),
      activeCodeId: stringOrNull(app?.activeCodeId),
      tasks: arr(app?.tasks),
      reminders: arr(app?.reminders),
      folders: arr(app?.folders),
      activities: arr(app?.activities),
    },
    canvas: {
      canvases: arr(canvas?.canvases),
      activeCanvasId: stringOrNull(canvas?.activeCanvasId),
      viewport: isRecord(canvas?.viewport) ? canvas.viewport : { panX: 0, panY: 0, zoom: 1 },
    },
    workspaces: {
      workspaces: arr(workspaces?.workspaces),
      activeWorkspaceId: stringOrNull(workspaces?.activeWorkspaceId),
    },
    workspaceFs: {
      rootPath: typeof workspaceFs?.rootPath === "string" ? workspaceFs.rootPath : "",
      autoSync: Boolean(workspaceFs?.autoSync),
      lastSyncAt: stringOrNull(workspaceFs?.lastSyncAt),
      lastSyncMode: stringOrNull(workspaceFs?.lastSyncMode),
    },
    terminal: {
      history: arr(terminal?.history).slice(-140),
      lastCommand: typeof terminal?.lastCommand === "string" ? terminal.lastCommand : "",
      macros: isRecord(terminal?.macros) ? (terminal.macros as Record<string, string[]>) : {},
      recordingMacro: stringOrNull(terminal?.recordingMacro),
      undoStack: strArr(terminal?.undoStack).slice(-120),
      redoStack: strArr(terminal?.redoStack).slice(-120),
    },
    theme,
    ...(planning === undefined ? {} : { planning: preparePlanningDocument(planning) }),
    ...(reminderOccurrences === undefined ? {} : { reminderOccurrences: prepareReminderPortable(reminderOccurrences) }),
  };

  const serialized = JSON.stringify(data);
  const detachedData = JSON.parse(serialized) as WorkspaceBackupSnapshot["data"];
  const base: WorkspaceBackupSnapshot = {
    schemaVersion: (planning === undefined ? 1 : WORKSPACE_BACKUP_SCHEMA_VERSION) as 1 | 2,
    id: makeId(),
    label: label?.trim() || `Nexus Backup ${new Date().toLocaleString()}`,
    reason,
    createdAt: nowIso(),
    appVersion: "6.0.0" as const,
    checksum: "",
    stats: buildStats(detachedData),
    data: detachedData,
  };
  return { base, dataLength: serialized.length };
};

export const createWorkspaceBackupSnapshot = (sources: SnapshotSources): WorkspaceBackupSnapshot => {
  const { base } = buildBackupBase(sources);
  const { checksum, length } = backupDigest(base);
  const withChecksum = { ...base, checksum };
  return {
    ...withChecksum,
    // The checksum replaces an empty string with eight ASCII hex characters.
    stats: { ...base.stats, bytes: length + checksum.length },
  };
};

// A transaction validates its detached snapshot, then the recovery journal
// immediately validates the same snapshot again. Its exact serialized bytes
// can be reused once. Never trust a mutable object by identity alone.
const verifiedForJournal = new WeakMap<WorkspaceBackupSnapshot, { encoded: string; bytes: number }>();

export const parseWorkspaceBackupSnapshot = (raw: unknown, forJournal = false) => {
  try {
    if (!isRecord(raw)) throw new Error("Backup JSON object expected.");
    if (raw.schemaVersion !== 1 && raw.schemaVersion !== WORKSPACE_BACKUP_SCHEMA_VERSION) throw new Error("Unsupported backup schema version.");
    for (const key of ["id", "label", "createdAt", "appVersion", "checksum"]) {
      if (typeof raw[key] !== "string" || !raw[key]) throw new Error(`Invalid backup metadata: ${key}`);
    }
    if (!["manual", "before-restore", "import-preview"].includes(String(raw.reason))) throw new Error("Invalid backup reason.");
    if (!isRecord(raw.stats)) throw new Error("Backup statistics are missing.");
    validateWorkspaceBackupData(raw.data, raw.schemaVersion);
    const snapshot = raw as WorkspaceBackupSnapshot;
    if (forJournal) {
      const verified = verifiedForJournal.get(snapshot);
      if (verified !== undefined) {
        verifiedForJournal.delete(snapshot);
        // The byte count is informational and changes when it includes its own digits.
        const original = { ...snapshot, stats: { ...snapshot.stats, bytes: verified.bytes } };
        if (JSON.stringify(original) === verified.encoded) {
          const copy = JSON.parse(verified.encoded) as WorkspaceBackupSnapshot;
          copy.stats = buildStats(copy.data, verified.encoded.length);
          return { ok: true as const, snapshot: copy };
        }
      }
    }
    // Schema 1 computed the checksum before filling the informational byte count.
    const base = { ...snapshot, checksum: "", stats: { ...snapshot.stats, bytes: 0 } };
    let checksum = backupDigest(base).checksum;
    // Earlier writers included an undefined optional theme before JSON export.
    if (checksum !== snapshot.checksum && snapshot.schemaVersion === 1 && !Object.prototype.hasOwnProperty.call(snapshot.data, "theme")) {
      checksum = backupDigest({ ...base, data: { ...base.data, theme: undefined } }).checksum;
    }
    if (checksum !== snapshot.checksum) throw new Error("Backup checksum mismatch; no data was changed.");
    const encoded = JSON.stringify(snapshot);
    const normalized = JSON.parse(encoded) as WorkspaceBackupSnapshot;
    normalized.stats = buildStats(normalized.data, encoded.length);
    if (forJournal && encoded.length >= 512 * 1024 && Number.isSafeInteger(snapshot.stats.bytes)) {
      verifiedForJournal.set(normalized, { encoded, bytes: snapshot.stats.bytes });
    }
    return { ok: true as const, snapshot: normalized };
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : "Invalid backup data." };
  }
};

const idMap = (items: unknown[]) => {
  const map = new Map<string, unknown>();
  items.forEach((item) => {
    if (isRecord(item) && typeof item.id === "string") map.set(item.id, item);
  });
  return map;
};

const collectConflicts = (
  type: WorkspaceBackupConflict["type"],
  current: unknown[],
  incoming: unknown[],
): { conflicts: WorkspaceBackupConflict[]; newItems: number } => {
  const currentById = idMap(current);
  let newItems = 0;
  const conflicts: WorkspaceBackupConflict[] = [];
  incoming.forEach((item) => {
    if (!isRecord(item) || typeof item.id !== "string") return;
    const existing = currentById.get(item.id);
    if (!existing) {
      newItems += 1;
      return;
    }
    if (conflicts.length < 40 && !sameBackupValue(existing, item)) {
      conflicts.push({
        type,
        id: item.id,
        title: itemTitle(item),
        currentUpdated: itemUpdated(existing),
        incomingUpdated: itemUpdated(item),
      });
    }
  });
  return { conflicts, newItems };
};

export const createWorkspaceBackupPreview = (
  snapshot: WorkspaceBackupSnapshot,
  current: Pick<SnapshotSources, "app" | "canvas" | "workspaces" | "workspaceFs" | "terminal" | "theme" | "planning">,
): WorkspaceBackupPreview => {
  const { base: currentSnapshot, dataLength } = buildBackupBase({ ...current, reason: "import-preview", label: "current" });
  // Sorting keys changes their order but not the number of characters.
  const bytes = JSON.stringify({ ...currentSnapshot, data: null }).length - "null".length + dataLength + 8;
  const groups = [
    collectConflicts("note", currentSnapshot.data.app.notes, snapshot.data.app.notes),
    collectConflicts("code", currentSnapshot.data.app.codes, snapshot.data.app.codes),
    collectConflicts("task", currentSnapshot.data.app.tasks, snapshot.data.app.tasks),
    collectConflicts("reminder", currentSnapshot.data.app.reminders, snapshot.data.app.reminders),
    collectConflicts("folder", currentSnapshot.data.app.folders, snapshot.data.app.folders),
    collectConflicts("canvas", currentSnapshot.data.canvas.canvases, snapshot.data.canvas.canvases),
    collectConflicts("workspace", currentSnapshot.data.workspaces.workspaces, snapshot.data.workspaces.workspaces),
  ];
  return {
    incoming: snapshot.stats,
    current: { ...currentSnapshot.stats, bytes },
    conflicts: groups.flatMap((group) => group.conflicts).slice(0, 40),
    newItems: groups.reduce((total, group) => total + group.newItems, 0),
    replaceWarnings: [
      "Restore replaces local Notes, Code files, Tasks, Reminders, Canvas boards and Workspace mappings.",
      "Auth/session tokens, passwords and API credentials are not part of backups.",
      "A before-restore backup is created automatically before applying imported data.",
      snapshot.schemaVersion === 2
        ? "Version 2 also replaces fixed events, work blocks, duration estimates and explicit availability."
        : "Version 1 contains no planning. Existing planning is retained; links to replaced tasks may require repair.",
    ],
  };
};

const openBackupDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(workspaceStorageKey(WORKSPACE_BACKUP_DB_NAME), 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(WORKSPACE_BACKUP_STORE_NAME)) {
        db.createObjectStore(WORKSPACE_BACKUP_STORE_NAME, { keyPath: "id" });
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });

const txStore = (db: IDBDatabase, mode: IDBTransactionMode) =>
  db.transaction(WORKSPACE_BACKUP_STORE_NAME, mode).objectStore(WORKSPACE_BACKUP_STORE_NAME);

export const listWorkspaceBackups = async (): Promise<WorkspaceBackupMeta[]> => {
  const db = await openBackupDb();
  return new Promise((resolve, reject) => {
    const request = txStore(db, "readonly").openCursor();
    const summaries: WorkspaceBackupMeta[] = [];
    request.onerror = () => { db.close(); reject(request.error); };
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        const { data: _data, ...meta } = cursor.value as WorkspaceBackupSnapshot;
        summaries.push(meta);
        cursor.continue();
        return;
      }
      db.close();
      resolve(summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    };
  });
};

export const readWorkspaceBackup = async (id: string): Promise<WorkspaceBackupSnapshot | null> => {
  const db = await openBackupDb();
  return new Promise((resolve, reject) => {
    const request = txStore(db, "readonly").get(id);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      db.close();
      resolve((request.result as WorkspaceBackupSnapshot | undefined) || null);
    };
  });
};

const mutateBackup = async (apply: (store: IDBObjectStore) => void) => {
  const db = await openBackupDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WORKSPACE_BACKUP_STORE_NAME, "readwrite");
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error || new Error("Backup transaction failed"));
      apply(tx.objectStore(WORKSPACE_BACKUP_STORE_NAME));
    });
  } finally { db.close(); }
};

export const deleteWorkspaceBackup = (id: string) => mutateBackup(store => { store.delete(id); });

export const saveWorkspaceBackup = async (snapshot: WorkspaceBackupSnapshot) => {
  const parsed = parseWorkspaceBackupSnapshot(snapshot);
  if (!parsed.ok) throw new Error(parsed.message);
  await mutateBackup(store => {
    store.put(parsed.snapshot);
    // Count keys without cloning the payloads. Retention and save must see the
    // same state, even when two windows write near the limit.
    const count = store.count();
    count.onsuccess = () => {
      if (count.result <= WORKSPACE_BACKUP_MAX_LOCAL) return;
      const entries: { key: IDBValidKey; createdAt: string }[] = [];
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          entries.push({ key: cursor.primaryKey, createdAt: cursor.value.createdAt });
          cursor.continue();
          return;
        }
        entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        for (const { key } of entries.slice(WORKSPACE_BACKUP_MAX_LOCAL)) store.delete(key);
      };
    };
  });
  return parsed.snapshot;
};

export const downloadWorkspaceBackup = (snapshot: WorkspaceBackupSnapshot) => {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `nexus-workspace-backup-${snapshot.createdAt.slice(0, 10)}-${snapshot.checksum}.json`;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 0);
};
