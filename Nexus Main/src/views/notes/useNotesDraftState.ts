import { draftRegistry } from "@nexus/core/storage/draftRegistry";
import { persistenceRegistry } from "@nexus/core/storage/browserPersistence";
import { useCallback, useDeferredValue, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createStore } from "zustand/vanilla";
import type { Note } from "../../store/appStore";

const NOTE_COMMIT_DEBOUNCE_MS = 4_200;
const NOTE_PREVIEW_DEBOUNCE_MS = 220;
const NOTE_UNDO_SNAPSHOT_INTERVAL_MS = 260;

const formatSavedAt = () =>
  new Date().toLocaleTimeString("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
  });

type UseNotesDraftStateOptions = {
  active?: Note;
  autosave: boolean;
  autosaveInterval: number;
  updateNote: (id: string, patch: Partial<Note>) => void;
  saveNote: (id: string) => void;
};

export function useNotesDraftSession({
  active,
  autosave,
  autosaveInterval,
  updateNote,
  saveNote,
}: UseNotesDraftStateOptions) {
  const generation = useSyncExternalStore(draftRegistry.subscribe, draftRegistry.getGeneration, draftRegistry.getGeneration);
  const draftRevisionRef = useRef(0);
  const activeIdRef = useRef(active?.id);
  activeIdRef.current = active?.id;
  const loadedIdRef = useRef<string | undefined>(undefined);
  const loadedGenerationRef = useRef(generation);
  const ownCommitRef = useRef<{ id: string; content: string } | null>(null);
  const [draftText] = useState(() => createStore<string>(() => ""));
  const [draftContentRef] = useState(() => ({ get current() { return draftText.getState(); } }));
  const [draftDirty, setDraftDirty] = useState(false);
  const [previewContent, setPreviewContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const saveAttempt = useRef(0);
  const needsSave = draftDirty || Boolean(active?.dirty);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const undoStackRef = useRef<string[]>([]);
  const redoStackRef = useRef<string[]>([]);
  const lastUndoSnapshotAtRef = useRef(0);
  const commitTimerRef = useRef<number | null>(null);
  const pendingCommitRef = useRef<{ noteId: string; content: string } | null>(
    null,
  );
  const deferredDraftContent = useDeferredValue(previewContent);

  const markSavedNow = useCallback(async () => {
    if (await persistenceRegistry.flush()) setLastSavedAt(formatSavedAt());
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    const unsubscribe = draftText.subscribe(value => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setPreviewContent(value), NOTE_PREVIEW_DEBOUNCE_MS);
    });
    return () => { unsubscribe(); window.clearTimeout(timer); };
  }, [draftText]);

  const flushPendingCommit = useCallback(() => {
    const pending = pendingCommitRef.current;
    if (!pending) return;
    pendingCommitRef.current = null;
    ownCommitRef.current = { id: pending.noteId, content: pending.content };
    updateNote(pending.noteId, { content: pending.content, dirty: true });
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
  }, [updateNote]);

  const queueDraftCommit = useCallback(
    (noteId: string, content: string) => {
      pendingCommitRef.current = { noteId, content };
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
      commitTimerRef.current = window.setTimeout(() => {
        flushPendingCommit();
      }, NOTE_COMMIT_DEBOUNCE_MS);
    },
    [flushPendingCommit],
  );

  const saveActiveNow = useCallback(async () => {
    if (!active || loadedIdRef.current !== active.id || loadedGenerationRef.current !== draftRegistry.getGeneration()) return false;
    const id = active.id;
    const revision = draftRevisionRef.current;
    const epoch = draftRegistry.getGeneration();
    const currentDraft = draftContentRef.current;
    flushPendingCommit();
    if (active.content !== currentDraft) {
      ownCommitRef.current = { id, content: currentDraft };
      updateNote(id, { content: currentDraft, dirty: true });
    }
    const attempt = ++saveAttempt.current;
    setSaving(true);
    setSaveError(false);
    let committed = false;
    try {
      saveNote(id);
      committed = await persistenceRegistry.flush();
    } catch {
      committed = false;
    }
    if (attempt !== saveAttempt.current) return committed;
    setSaving(false);
    if (activeIdRef.current !== id || draftRevisionRef.current !== revision || draftRegistry.getGeneration() !== epoch) return committed;
    if (committed) { setDraftDirty(false); setLastSavedAt(formatSavedAt()); }
    else { updateNote(id, { dirty: true }); setDraftDirty(true); setSaveError(true); }
    return committed;
  }, [active, flushPendingCommit, saveNote, updateNote]);

  useEffect(() => {
    const replaced = loadedGenerationRef.current !== generation;
    const switched = loadedIdRef.current !== active?.id;
    if (!switched && !replaced && active?.content === draftContentRef.current) return;
    if (!switched && !replaced && ownCommitRef.current?.id === active?.id && ownCommitRef.current?.content === active?.content) return;
    if (switched && !replaced) flushPendingCommit();
    else { pendingCommitRef.current = null; if (commitTimerRef.current !== null) window.clearTimeout(commitTimerRef.current); }
    loadedIdRef.current = active?.id;
    loadedGenerationRef.current = generation;
    ownCommitRef.current = null;
    draftRevisionRef.current++;

    saveAttempt.current++;
    setSaving(false);
    setSaveError(false);
    setLastSavedAt(null);
    if (!active) {
      draftText.setState("");
      setPreviewContent("");
      setDraftDirty(false);
      undoStackRef.current = [];
      redoStackRef.current = [];
      return;
    }
    draftText.setState(active.content);
    setPreviewContent(active.content);
    setDraftDirty(Boolean(active.dirty));
    undoStackRef.current = [active.content];
    redoStackRef.current = [];
    lastUndoSnapshotAtRef.current = Date.now();
  }, [active?.id, active?.content, generation, flushPendingCommit, draftText]);

  useEffect(() => {
    const unregister = draftRegistry.register(flushPendingCommit);
    const checkpoint = () => { flushPendingCommit(); persistenceRegistry.checkpoint(); };
    const visibility = () => { if (document.visibilityState === "hidden") checkpoint(); };
    window.addEventListener("beforeunload", checkpoint);
    window.addEventListener("pagehide", checkpoint);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      checkpoint(); unregister();
      window.removeEventListener("beforeunload", checkpoint);
      window.removeEventListener("pagehide", checkpoint);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [flushPendingCommit]);

  useEffect(() => {
    if (!autosave || !active || !needsSave || saving) return;
    const timer = window.setTimeout(() => {
      saveActiveNow();
    }, autosaveInterval);
    return () => window.clearTimeout(timer);
  }, [active, autosave, autosaveInterval, needsSave, saving, saveActiveNow]);

  const handleChange = useCallback(
    (value: string, checkpoint = false) => {
      if (!active || value === draftText.getState()) return;

      const previous = draftText.getState();
      draftRevisionRef.current++;
      draftText.setState(value);
      setDraftDirty(true);
      const undoStack = undoStackRef.current;
      const last = undoStack[undoStack.length - 1];
      const nowMs = Date.now();
      const shouldCapture =
        last !== value &&
        (checkpoint || nowMs - lastUndoSnapshotAtRef.current >=
          NOTE_UNDO_SNAPSHOT_INTERVAL_MS ||
          Math.abs(value.length - (last?.length ?? 0)) >= 12 ||
          value.endsWith("\n"));
      if (shouldCapture) {
        if (checkpoint && previous !== last) undoStack.push(previous);
        if (undoStack.length >= 50) {
          undoStack.splice(0, undoStack.length - 49);
        }
        undoStack.push(value);
        lastUndoSnapshotAtRef.current = nowMs;
      }
      redoStackRef.current = [];
      queueDraftCommit(active.id, value);
    },
    [active, queueDraftCommit, draftText],
  );

  const handleUndo = useCallback(() => {
    if (!active) return;
    const stack = [...undoStackRef.current];
    const current = draftText.getState();
    if (stack[stack.length - 1] === current) {
      if (stack.length <= 1) return;
      stack.pop();
    }
    redoStackRef.current = [...redoStackRef.current.slice(-49), current];
    const previous = stack[stack.length - 1] ?? "";
    undoStackRef.current = stack;

    draftRevisionRef.current++;
    draftText.setState(previous);
    setPreviewContent(previous);
    setDraftDirty(true);
    lastUndoSnapshotAtRef.current = Date.now();
    queueDraftCommit(active.id, previous);
  }, [active, queueDraftCommit, draftText]);

  const handleRedo = useCallback(() => {
    if (!active || redoStackRef.current.length === 0) return;
    const redo = [...redoStackRef.current];
    const next = redo.pop()!;
    redoStackRef.current = redo;
    undoStackRef.current = [...undoStackRef.current.slice(-50), next];

    draftRevisionRef.current++;
    draftText.setState(next);
    setPreviewContent(next);
    setDraftDirty(true);
    lastUndoSnapshotAtRef.current = Date.now();
    queueDraftCommit(active.id, next);
  }, [active, queueDraftCommit, draftText]);

  return {
    draftText,
    draftContentRef,
    draftDirty: needsSave,
    saving,
    saveError,
    previewContent,
    deferredDraftContent,
    handleChange,
    handleRedo,
    handleUndo,
    lastSavedAt,
    markSavedNow,
    saveActiveNow,
  };
}

export function useNotesDraftState(options: UseNotesDraftStateOptions) {
  const session = useNotesDraftSession(options);
  const draftContent = useSyncExternalStore(session.draftText.subscribe, session.draftText.getState, session.draftText.getInitialState);
  return { ...session, draftContent };
}
