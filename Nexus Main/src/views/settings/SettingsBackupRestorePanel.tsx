import React, { useEffect, useRef, useState } from "react";
import { safeJsonParse } from "@nexus/core/settings";
import { Download, History, RotateCcw, ShieldCheck, Trash2, Upload, X } from "lucide-react";
import { useApp } from "../../store/appStore";
import { useCanvas } from "../../store/canvasStore";
import { useTerminal } from "../../store/terminalStore";
import { captureWorkspaceBackup, captureWorkspaceSources, restoreWorkspaceBackup } from "../../app/workspaceRestore";
import { useWorkspaces } from "../../store/workspaceStore";
import {
  createWorkspaceBackupPreview,
  WORKSPACE_BACKUP_MAX_LOCAL,
  deleteWorkspaceBackup,
  downloadWorkspaceBackup,
  listWorkspaceBackups,
  parseWorkspaceBackupSnapshot,
  readWorkspaceBackup,
  saveWorkspaceBackup,
  type WorkspaceBackupMeta,
  type WorkspaceBackupPreview,
  type WorkspaceBackupSnapshot,
} from "../../app/workspaceBackup";

type PreviewState = {
  source: "file" | "local";
  snapshot: WorkspaceBackupSnapshot;
  preview: WorkspaceBackupPreview;
};

type SettingsBackupRestorePanelProps = {
  toast: (text: string) => void;
};

const miniStat = (label: string, value: number | string) => (
  <div key={label}><strong>{value}</strong><small>{label}</small></div>
);

function localTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
}

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export function SettingsBackupRestorePanel({ toast }: SettingsBackupRestorePanelProps) {
  const counts = {
    notes: useApp((state) => state.notes.length),
    codes: useApp((state) => state.codes.length),
    tasks: useApp((state) => state.tasks.length),
    reminders: useApp((state) => state.reminders.length),
    canvases: useCanvas((state) => state.canvases.length),
    workspaces: useWorkspaces((state) => state.workspaces.length),
    macros: useTerminal((state) => Object.keys(state.macros).length),
  };
  const [backups, setBackups] = useState<WorkspaceBackupMeta[]>([]);
  const [busy, setBusy] = useState("");
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const [labelDraft, setLabelDraft] = useState("");

  const [history, setHistory] = useState<"loading" | "ready" | "failed">("loading");
  const fileInput = useRef<HTMLInputElement>(null);
  const review = useRef<HTMLDivElement>(null);
  const requested = useRef(0);

  const reloadBackups = async () => {
    const id = ++requested.current;
    try {
      const items = await listWorkspaceBackups();
      if (id !== requested.current) return;
      setBackups(items);
      setHistory("ready");
    } catch {
      if (id === requested.current) setHistory("failed");
    }
  };

  useEffect(() => { void reloadBackups(); }, []);
  useEffect(() => { if (previewState) review.current?.focus(); }, [previewState]);

  const run = async (label: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(label);
    try { await action(); }
    catch (error) { toast(error instanceof Error ? error.message : "Vorgang fehlgeschlagen"); }
    finally { setBusy(""); }
  };

  const createBackup = (download: boolean) => run("Workspace wird gesichert …", async () => {
    const snapshot = await captureWorkspaceBackup(labelDraft || undefined);
    await saveWorkspaceBackup(snapshot);
    setLabelDraft("");
    await reloadBackups();
    if (download) downloadWorkspaceBackup(snapshot);
    toast(download ? "Backup gespeichert und exportiert" : "Lokales Backup gespeichert");
  });

  const showPreview = (data: unknown, source: PreviewState["source"]) => {
    const parsed = parseWorkspaceBackupSnapshot(data);
    if (!parsed.ok) { toast(parsed.message); return; }
    setPreviewState({
      source,
      snapshot: parsed.snapshot,
      preview: createWorkspaceBackupPreview(parsed.snapshot, captureWorkspaceSources()),
    });
  };

  const importBackupFile = (file: File) => run("Backup wird geprüft …", async () => {
    setPreviewState(null);
    if (!file.name.toLowerCase().endsWith(".json")) throw new Error("Nur JSON-Backups erlaubt");
    if (file.size > 25 * 1024 * 1024) throw new Error("Die Datei darf höchstens 25 MB groß sein.");
    const data = safeJsonParse<unknown>(await file.text(), null);
    if (!data) throw new Error("Die Backup-Datei konnte nicht gelesen werden.");
    showPreview(data, "file");
  });

  const applySnapshot = (snapshot: WorkspaceBackupSnapshot) => {
    if (!window.confirm("Workspace durch dieses Backup ersetzen? Vorher wird automatisch ein Sicherheitsbackup erstellt.")) return;
    return run("Sicherheitsbackup und Wiederherstellung laufen …", async () => {
      await restoreWorkspaceBackup(snapshot);
      setPreviewState(null);
      await reloadBackups();
      toast("Workspace wiederhergestellt");
    });
  };

  const readLocal = (id: string, download: boolean) => run("Backup wird geladen …", async () => {
    if (!download) setPreviewState(null);
    const snapshot = await readWorkspaceBackup(id);
    if (!snapshot) { await reloadBackups(); throw new Error("Backup nicht gefunden"); }
    if (download) downloadWorkspaceBackup(snapshot);
    else showPreview(snapshot, "local");
  });

  const removeLocalBackup = (id: string) => {
    if (!window.confirm("Lokales Backup wirklich löschen?")) return;
    return run("Backup wird gelöscht …", async () => {
      await deleteWorkspaceBackup(id);
      if (previewState?.source === "local" && previewState.snapshot.id === id) setPreviewState(null);
      await reloadBackups();
      toast("Backup gelöscht");
    });
  };

  return (
    <section className="nx-safe-card nx-safe-backups" aria-label="Backup und Restore">
      <div className="nx-safe-heading">
        <span className="nx-safe-icon"><ShieldCheck size={21} /></span>
        <div>
          <h3>Workspace sichern</h3>
          <p>Speichere eine lokale Version oder exportiere sie zusätzlich als Datei.</p>
        </div>
      </div>
      <div className="nx-safe-stats">
        {miniStat("Notizen", counts.notes)}
        {miniStat("Aufgaben", counts.tasks)}
        {miniStat("Erinnerungen", counts.reminders)}
        {miniStat("Code", counts.codes)}
        {miniStat("Canvas", counts.canvases)}
        {miniStat("Workspaces", counts.workspaces)}
        {miniStat("Makros", counts.macros)}
      </div>
      <fieldset disabled={Boolean(busy)} className="nx-safe-actions" aria-label="Backup erstellen oder importieren">
        <input aria-label="Optionaler Backup-Name" placeholder="Optionaler Backup-Name"
          value={labelDraft} onChange={(event) => setLabelDraft(event.target.value)} />
        <button type="button" className="nx-safe-primary" onClick={() => void createBackup(false)}>
          <ShieldCheck size={16} /> Lokal sichern
        </button>
        <button type="button" onClick={() => void createBackup(true)}><Download size={16} /> Backup exportieren</button>
        <button type="button" onClick={() => fileInput.current?.click()}><Upload size={16} /> Backup importieren</button>
        <input ref={fileInput} type="file" accept=".json" hidden onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void importBackupFile(file);
        }} />
      </fieldset>
      <small>Dein Design ist enthalten. Nexus exportiert keine Anmeldedaten. Bewahre die Datei sicher auf.</small>
      {busy && <div role="status">{busy}<progress aria-label={busy} /></div>}
      {previewState && (
        <div className="nx-safe-review" ref={review} tabIndex={-1} role="region" aria-label="Import Preview">
          <div className="nx-safe-heading">
            <div>
              <h4>Vorschau · {previewState.snapshot.label}</h4>
              <small>{previewState.source === "file" ? "Datei" : "Lokale Version"} · {localTime(previewState.snapshot.createdAt)} · {previewState.snapshot.checksum}</small>
            </div>
            <button type="button" aria-label="Vorschau schließen" disabled={!!busy} onClick={() => setPreviewState(null)}><X size={16} /></button>
          </div>
          <div className="nx-safe-stats">
            {miniStat("Notizen", previewState.preview.incoming.notes)}
            {miniStat("Aufgaben", previewState.preview.incoming.tasks)}
            {miniStat("Canvas-Knoten", previewState.preview.incoming.canvasNodes)}
            {miniStat("Neue IDs", previewState.preview.newItems)}
            {miniStat("Konflikte", previewState.preview.conflicts.length)}
            {miniStat("Größe", formatBytes(previewState.snapshot.stats.bytes))}
          </div>
          <div className="nx-safe-warning">
            <strong>Der aktuelle Workspace wird ersetzt.</strong>
            <p>Nexus legt vorher automatisch eine Sicherheitskopie an.</p>
            <details><summary>Alle Hinweise zur Wiederherstellung</summary>
              {previewState.preview.replaceWarnings.map(warning => <p key={warning}>{warning}</p>)}
            </details>
            {previewState.preview.conflicts.length > 0 && (
              <div className="nx-safe-conflicts">
                {previewState.preview.conflicts.map(conflict => (
                  <p key={conflict.type + conflict.id}><strong>{conflict.type}</strong> · {conflict.title} · {conflict.id}</p>
                ))}
              </div>
            )}
          </div>
          <button type="button" className="nx-safe-danger" disabled={!!busy}
            onClick={() => void applySnapshot(previewState.snapshot)}><RotateCcw size={16} /> Restore anwenden</button>
        </div>
      )}
      <div className="nx-safe-history">
        <h4><History size={16} /> Lokale Backup-Versionen</h4>
        {history === "ready" && <div className="nx-safe-meter">
          <meter min={0} max={WORKSPACE_BACKUP_MAX_LOCAL} value={backups.length} aria-label="Gespeicherte Versionen" />
          {backups.length} / {WORKSPACE_BACKUP_MAX_LOCAL}
        </div>}
      </div>
      {history === "loading" && <progress aria-label="Lokale Versionen laden" />}
      {history === "failed" && <div role="alert">Versionen konnten nicht geladen werden. <button type="button" disabled={!!busy} onClick={() => void reloadBackups()}>Erneut versuchen</button></div>}
      {history === "ready" && (
        <>
          {!backups.length && <small>Dein erstes Backup erscheint nach dem Sichern hier.</small>}
          {backups.length >= WORKSPACE_BACKUP_MAX_LOCAL && <small>Die nächste Sicherung ersetzt die älteste Version.</small>}
          {backups.map(backup => (
            <div className="nx-safe-version" key={backup.id}>
              <div>
                <strong>{backup.label}</strong>
                <small>{backup.reason === "before-restore" ? "Sicherheitskopie" : "Backup"} · {localTime(backup.createdAt)} · {backup.stats.notes} Notizen · {backup.stats.tasks} Aufgaben · {backup.stats.canvases} Canvas</small>
              </div>
              <div className="nx-safe-actions">
                <button type="button" disabled={!!busy} onClick={() => void readLocal(backup.id, false)}>Prüfen</button>
                <button type="button" disabled={!!busy} onClick={() => void readLocal(backup.id, true)}><Download size={15} /> Export</button>
                <button type="button" disabled={!!busy} aria-label={backup.label + " löschen"} className="nx-safe-danger" onClick={() => void removeLocalBackup(backup.id)}><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
