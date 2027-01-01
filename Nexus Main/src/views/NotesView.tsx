import React, {
  useState,
  useMemo,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useCallback,
  lazy,
  Suspense,
  useDeferredValue,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { canHandleViewKeyboardEvent, isEditableShortcutTarget, useActiveViewCommandScope } from "../app/ViewCommandScope";
import "./notes/NotesViewPolish.css";
import "./notes/mainCapture.css";
import "./notes/notesDaily.css";
import "./notes/NotesActions.css";
import {openApplicationCapture} from "@nexus/core/application/captureNavigation";
import {
  Plus,
  Settings,
  Save,
  LoaderCircle,
  AlertCircle,
  Copy,
  X,
  RotateCcw,
  Search,
  Bold,
  Italic,
  Heading,
  List,
  ListOrdered,
  Quote,
  Code,
  Code2,
  Link,
  Download,
  Hash,
  Eye,
  Columns2,
  Type,
  Edit3,
  Minus,
  Strikethrough,
  Maximize2,
  Minimize2,
  Sparkles,
  Calendar,
  ChevronDown,
  Check,
  Table,
  Upload,
  MoreHorizontal,
  Menu,
  ListTree,
  ArrowUpRight,
  CheckSquare2,
  AlarmClock,
  Orbit,
  Smile,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Glass } from "../components/Glass";
import { InteractiveIconButton } from "../components/render/InteractiveIconButton";
import { InteractiveActionButton } from "../components/render/InteractiveActionButton";
import { NotesDocument, scrollToNoteHeading, type NotesDocumentSelection } from "./notes/NotesDocument";
import { NotesMenu } from "./notes/NotesMenu";
import { notesShortcuts, wordCountLabel, notesMatchLabel } from "./notes/notesEditorLabels";
import { readMagicFence, replaceSource, type SourceRange } from "./notes/notesDocumentSource";
import { useApp } from "../store/appStore";
import { planningStore } from '../store/planningStore';
import { useEntityNavigationTarget } from '@nexus/core/planning/entityNavigation';
import { ContextUsagePanel, ContextNavigationNotice } from './context/ContextRelations';
import { useCanvas } from "../store/canvasStore";
import { useTheme } from "../store/themeStore";
import { hexToRgb } from "../lib/utils";
import type { NotesMagicPlanningActions } from "./notes/NotesMagicRenderers";
import { NotesListRows } from "./notes/NotesListRows";
import { useNotesAnalysis } from "./notes/useNotesAnalysis";
import { useNotesDraftSession } from "./notes/useNotesDraftState";
import { NotesSettingsModal } from "./notes/NotesSettingsModal";
import {
  parseNotesReminderMagic,
  parseNotesTaskMagic,
  serializeNotesReminderMagic,
  serializeNotesTaskMagic,
} from "./notes/notesMagicPlanning";
import { shallow } from "zustand/shallow";
import {
  buildNoteKnowledgeGraph,
  extractHeadings,
  rankNotesForQuery,
  resolveRelatedNotes,
} from "@nexus/core/notes/knowledge";

const MagicElementModal = lazy(() =>
  import("./notes/NotesMagicModal").then((m) => ({
    default: m.MagicElementModal,
  })),
);
const NotesEmojiPicker = lazy(() => import("./notes/NotesEmojiPicker"));
const MAX_RENDERED_LINE_NUMBERS = 4_000;
const NOTES_IMPORT_INPUT_ID = "nx-notes-import-markdown";
const NOTES_UI_STATE_KEY = "nx-notes-ui-state-v1";
const SIDEBAR_TAG_COLLAPSED_COUNT = 8;
type NotesFloatingMenuPlacement = {
  left: number;
  top: number;
  width: number;
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return (
    target.isContentEditable ||
    tag === "input" ||
    tag === "textarea" ||
    tag === "select"
  );
};

const resolveReminderDatetime = (value: string) => {
  const trimmed = value.trim();
  const parsed = trimmed ? new Date(trimmed) : null;
  if (parsed && !Number.isNaN(parsed.getTime())) return parsed.toISOString();
  return new Date(Date.now() + 60 * 60 * 1000).toISOString();
};
function NoteTextArea({ draftText, ...props }: React.ComponentPropsWithRef<"textarea"> & {
  draftText: ReturnType<typeof useNotesDraftSession>["draftText"];
}) {
  const value = useSyncExternalStore(draftText.subscribe, draftText.getState, draftText.getInitialState);
  return <textarea {...props} value={value} />;
}

export function NotesView({ setView }: { setView?: (view: string) => void } = {}) {
  const activeCommandScope = useActiveViewCommandScope();
  const {
    notes,
    activeNoteId,
    tasks,
    reminders,
    addNote,
    updateNote,
    delNote,
    setNote,
    saveNote,
    addTask,
    updateTask,
    addRem,
  } = useApp(
    (s) => ({
      notes: s.notes,
      activeNoteId: s.activeNoteId,
      tasks: s.tasks,
      reminders: s.reminders,
      addNote: s.addNote,
      updateNote: s.updateNote,
      delNote: s.delNote,
      setNote: s.setNote,
      saveNote: s.saveNote,
      addTask: s.addTask,
      updateTask: s.updateTask,
      addRem: s.addRem,
    }),
    shallow,
  );
  const { addCanvas } = useCanvas(
    (s) => ({
      addCanvas: s.addCanvas,
    }),
    shallow,
  );
  const [mode, setMode] = useState<"edit" | "split" | "preview">("preview");
  const [splitEditorRatio, setSplitEditorRatio] = useState(46);
  const [showSettings, setShowSettings] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearch, setShowSearch] = useState(true);
  const [sortBy, setSortBy] = useState<"updated" | "title" | "created">(
    "updated",
  );
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [editingTags, setEditingTags] = useState(false);
  const [newTag, setNewTag] = useState("");
  const [focusMode, setFocusMode] = useState(false);
  const [showMagic, setShowMagic] = useState(false);
  const [notesHeaderMenuOpen, setNotesHeaderMenuOpen] = useState(false);
  const [notesEmojiMenuOpen, setNotesEmojiMenuOpen] = useState(false);
  const [sidebarTagsExpanded, setSidebarTagsExpanded] = useState(false);
  const [floatingMenuPlacement, setFloatingMenuPlacement] =
    useState<NotesFloatingMenuPlacement | null>(null);
  const [showQuickSwitch, setShowQuickSwitch] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [quickSwitchQuery, setQuickSwitchQuery] = useState("");
  const [quickSwitchCursor, setQuickSwitchCursor] = useState(0);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const deferredQuickSwitchQuery = useDeferredValue(quickSwitchQuery);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const writingRequested = useRef(false);
  useLayoutEffect(() => {
    if (mode === "edit" && writingRequested.current) {
      writingRequested.current = false;
      editorRef.current?.focus({ preventScroll: true });
    }
  }, [mode]);
  const visualSelection = useRef<NotesDocumentSelection | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const emojiTriggerRef = useRef<HTMLDivElement>(null);
  const quickSwitchInputRef = useRef<HTMLInputElement>(null);
  const quickDialogRef = useRef<HTMLDialogElement>(null);
  const shortcutLabels = useMemo(() => notesShortcuts(typeof navigator === "undefined" ? "" : navigator.platform), []);
  const saveStatusId = useId();
  const viewRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const [searchRequest, setSearchRequest] = useState(0);
  const searchReturn = useRef<HTMLElement | null>(null);
  const openNoteSearch = useCallback(() => {
    setShowSearch(true);
    searchReturn.current = searchButtonRef.current;
    setMobileSidebarOpen(focusMode || window.matchMedia("(max-width: 760px)").matches);
    setSearchRequest(n => n + 1);
  }, [focusMode]);
  useLayoutEffect(() => {
    if (!searchRequest) return;
    searchRef.current?.focus({ preventScroll: true });
    searchRef.current?.select();
  }, [searchRequest]);
  const mobileSidebarRef = useRef<HTMLDivElement>(null);
  const mobileSidebarTriggerRef = useRef<HTMLButtonElement>(null);
  const lineNumbersRef = useRef<HTMLPreElement>(null);
  // Save selection before magic menu opens so we can restore it on insert
  const savedSel = useRef<(SourceRange & { source: string; noteId: string }) | null>(null);
  const t = useTheme();
  const rgb = hexToRgb(t.accent);
  const active = useMemo(
    () => notes.find((n) => n.id === activeNoteId) ?? notes[0],
    [notes, activeNoteId],
  );

  useEffect(() => {
    if (!activeCommandScope || !mobileSidebarOpen || typeof window === "undefined") return;
    if (!focusMode && !window.matchMedia("(max-width: 760px)").matches) return;

    const sidebar = mobileSidebarRef.current;
    const selector =
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
    const focusable = () =>
      sidebar
        ? Array.from(sidebar.querySelectorAll<HTMLElement>(selector)).filter(
            (element) => element.getClientRects().length > 0,
          )
        : [];
    const frame = window.requestAnimationFrame(() => {
      if (!sidebar?.contains(document.activeElement)) focusable()[0]?.focus();
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!canHandleViewKeyboardEvent(event, activeCommandScope)) return;
      if (quickDialogRef.current?.open) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileSidebarOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const candidates = focusable();
      if (candidates.length === 0) return;
      const first = candidates[0];
      const last = candidates[candidates.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
      if (sidebar?.contains(document.activeElement) || document.activeElement === document.body) {
        (searchReturn.current || mobileSidebarTriggerRef.current)?.focus({ preventScroll: true });
      }
      searchReturn.current = null;
    };
  }, [activeCommandScope, mobileSidebarOpen, focusMode]);

  useEffect(() => {
    if (focusMode) setMobileSidebarOpen(false);
  }, [focusMode]);
  const {
    draftText,
    previewContent,
    draftContentRef,
    draftDirty,
    saving,
    saveError,
    deferredDraftContent,
    handleChange,
    handleRedo,
    handleUndo,
    lastSavedAt,
    markSavedNow,
    saveActiveNow,
  } = useNotesDraftSession({
    active,
    autosave: t.editor.autosave,
    autosaveInterval: t.editor.autosaveInterval,
    updateNote,
    saveNote,
  });
  const analysis = useNotesAnalysis(
    deferredDraftContent,
    MAX_RENDERED_LINE_NUMBERS,
  );

  const [localSettings, setLocalSettings] = useState({
    fontSize: t.notes.fontSize,
    fontFamily: t.notes.fontFamily,
    lineHeight: t.notes.lineHeight,
    mode: t.notes.mode,
    autosave: t.editor.autosave,
    autosaveInterval: t.editor.autosaveInterval,
    wordWrap: t.editor.wordWrap,
    lineNumbers: t.editor.lineNumbers,
    minimap: t.editor.minimap,
    cursorAnimation: t.editor.cursorAnimation,
    tabSize: t.editor.tabSize,
    compactMode: t.visual.compactMode,
    panelRadius: t.visual.panelRadius,
    shadowDepth: t.visual.shadowDepth,
    spacingDensity: t.visual.spacingDensity as
      | "comfortable"
      | "compact"
      | "spacious",
  });

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(NOTES_UI_STATE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!isRecord(parsed)) return;
      if (parsed.documentMode === true && (
        parsed.mode === "edit" || parsed.mode === "split" || parsed.mode === "preview"
      )) {
        setMode(parsed.mode);
      }
      if (
        parsed.sortBy === "updated" ||
        parsed.sortBy === "title" ||
        parsed.sortBy === "created"
      ) {
        setSortBy(parsed.sortBy);
      }
      const parsedTagFilter = parsed.tagFilter;
      if (typeof parsedTagFilter === "string" || parsedTagFilter === null) {
        setTagFilter(parsedTagFilter as string | null);
      }
      if (typeof parsed.focusMode === "boolean") {
        setFocusMode(parsed.focusMode);
      }
      if (typeof parsed.showSearch === "boolean") {
        setShowSearch(parsed.showSearch);
      }
      if (typeof parsed.searchQuery === "string") {
        setSearchQuery(parsed.searchQuery);
      }
      if (typeof parsed.splitEditorRatio === "number") {
        setSplitEditorRatio(Math.max(30, Math.min(72, parsed.splitEditorRatio)));
      }
    } catch {
      // Ignore malformed persisted UI state.
    }
  }, []);

  useEffect(() => {
    const payload = {
      documentMode: true,
      mode,
      sortBy,
      tagFilter,
      focusMode,
      showSearch,
      searchQuery,
      splitEditorRatio,
    };
    try {
      window.localStorage.setItem(NOTES_UI_STATE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage write failures.
    }
  }, [focusMode, mode, searchQuery, showSearch, sortBy, splitEditorRatio, tagFilter]);

  const syncLineNumberScroll = useCallback(
    (target?: HTMLTextAreaElement | null) => {
      const area = target ?? editorRef.current;
      const lineNumbersEl = lineNumbersRef.current;
      if (!area || !lineNumbersEl) return;
      lineNumbersEl.style.transform = `translateY(${-area.scrollTop}px)`;
    },
    [],
  );

  const handleSplitResizePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const grid = event.currentTarget.closest(
        ".nx-notes-editor-grid",
      ) as HTMLElement | null;
      if (!grid) return;
      event.preventDefault();
      const pointerId = event.pointerId;
      event.currentTarget.setPointerCapture?.(pointerId);

      const onMove = (moveEvent: PointerEvent) => {
        const rect = grid.getBoundingClientRect();
        if (rect.width <= 0) return;
        const next = ((moveEvent.clientX - rect.left) / rect.width) * 100;
        setSplitEditorRatio(Math.max(30, Math.min(72, next)));
      };

      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [],
  );

  const rememberEditorSelection = useCallback(() => {
    const textarea = editorRef.current;
    if (!textarea || !active) return;
    savedSel.current = { start: textarea.selectionStart, end: textarea.selectionEnd,
      source: draftText.getState(), noteId: active.id };
  }, [active, draftText]);

  useEffect(() => {
    savedSel.current = null;
    visualSelection.current = null;
    setNotesEmojiMenuOpen(false);
    setShowMagic(false);
  }, [active?.id, mode]);

  useEffect(() => {
    syncLineNumberScroll();
  }, [previewContent, syncLineNumberScroll]);

  const saveAsFile = () => {
    if (!active) return;
    const blob = new Blob([draftContentRef.current], {
      type: "text/markdown;charset=utf-8",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = active.title.replace(/\s/g, "_") + ".md";
    link.click();
    URL.revokeObjectURL(link.href);
    saveActiveNow();
  };

  const importMarkdownFile = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.currentTarget.value = "";
      if (!file) return;
      const rawContent = await file.text();
      const headingMatch = rawContent.match(/^#\s+(.+?)\s*$/m);
      const fallbackTitle = file.name.replace(/\.md$/i, "") || "Imported Note";
      const title = headingMatch?.[1]?.trim() || fallbackTitle;
      addNote();
      const createdId = useApp.getState().activeNoteId;
      if (!createdId) return;
      updateNote(createdId, {
        title,
        content: rawContent,
        tags: ["imported"],
      });
      saveNote(createdId);
      setNote(createdId);
      markSavedNow();
    },
    [addNote, markSavedNow, saveNote, setNote, updateNote],
  );

  const insertFormat = useCallback((prefix: string, suffix = "", placeholder = "", asBlock = false, plain = false) => {
    if (!active) return;
    const source = draftText.getState();
    const textarea = editorRef.current;
    const saved = savedSel.current;
    savedSel.current = null;
    const visual = visualSelection.current?.source === source ? visualSelection.current : null;
    const remembered = saved?.source === source && saved.noteId === active.id ? saved : null;
    const useVisual = !textarea || Boolean(!remembered && visual && document.activeElement !== textarea);
    const selection = useVisual ? visual : remembered ?? (textarea && {
      start: textarea.selectionStart, end: textarea.selectionEnd,
    });
    const start = useVisual && asBlock ? visual?.blockEnd ?? source.length : selection?.start ?? source.length;
    const end = useVisual && asBlock ? start : selection?.end ?? source.length;
    const selected = plain ? "" : source.slice(start, end) || placeholder;
    let inserted = prefix + selected + suffix;
    if (useVisual && asBlock) {
      const before = source.slice(0, start);
      const after = source.slice(end);
      const newline = source.includes("\r\n") ? "\r\n" : "\n";
      const leading = before && !/\n[\t ]*\r?\n$/.test(before) ? (before.endsWith("\n") ? newline : newline + newline) : "";
      const trailing = after && !/^\r?\n[\t ]*\r?\n/.test(after) ? (after.startsWith(newline) ? newline : newline + newline) : "";
      inserted = leading + inserted.trim() + trailing;
    }
    if (useVisual && !asBlock && visual?.replace) {
      visual.replace(inserted, start, end, prefix.length, selected.length);
      return;
    }
    handleChange(replaceSource(source, { start, end }, inserted), true);
    if (textarea && !useVisual) requestAnimationFrame(() => {
      if (textarea !== editorRef.current) return;
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  }, [active, draftText, handleChange]);

  const repositionEmojiPicker = useCallback(() => {
    const rect = emojiTriggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(464, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
    const top = rect.bottom + 8 + 480 < window.innerHeight || rect.top < 360
      ? rect.bottom + 8 : Math.max(12, rect.top - 488);
    setFloatingMenuPlacement(previous => previous?.left === left && previous.top === top && previous.width === width
      ? previous : { left, top, width });
  }, []);

  const closeEmojiPicker = useCallback((restoreFocus = false) => {
    setNotesEmojiMenuOpen(false);
    if (restoreFocus) emojiTriggerRef.current?.querySelector("summary")?.focus();
  }, []);

  useEffect(() => {
    if (!activeCommandScope || !notesEmojiMenuOpen) return;
    const dismiss = (event: PointerEvent) => {
      if ((event.target as Element).closest(".nx-notes-emoji-picker, [data-notes-emoji-trigger]")) return;
      closeEmojiPicker();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeEmojiPicker(true);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", repositionEmojiPicker);
    window.addEventListener("scroll", repositionEmojiPicker, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", repositionEmojiPicker);
      window.removeEventListener("scroll", repositionEmojiPicker, true);
    };
  }, [activeCommandScope, closeEmojiPicker, notesEmojiMenuOpen, repositionEmojiPicker]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing || e.altKey) return;
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "b") {
          e.preventDefault();
          insertFormat("**", "**", "fett");
        } else if (e.key === "i") {
          e.preventDefault();
          insertFormat("*", "*", "kursiv");
        } else if (e.key.toLowerCase() === "z") {
          e.preventDefault();
          if (e.shiftKey) handleRedo();
          else handleUndo();
        } else if (e.key === "y") {
          e.preventDefault();
          handleRedo();
        } else if (e.key === "k") {
          e.preventDefault();
          insertFormat("[", "](url)", "Link-Text");
        }
      }
      if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        insertFormat("  ", "");
      }
    },
    [insertFormat, handleUndo, handleRedo],
  );

  const stats = active
    ? { words: analysis.words, chars: analysis.chars, lines: analysis.lines }
    : { words: 0, chars: 0, lines: 0 };
  const noteStats = active
    ? {
        words: analysis.words,
        links: analysis.links,
        tasks: analysis.tasks,
        readMins: analysis.readMins,
      }
    : {
        words: 0,
        links: 0,
        tasks: 0,
        readMins: 0,
      };

  const selectListNote = useCallback((id: string) => {
    setNote(id);
    setMobileSidebarOpen(false);
  }, [setNote]);

  const searchRanked = useMemo(
    () =>
      deferredSearchQuery ? rankNotesForQuery(notes, deferredSearchQuery, 320, false).map(
        (entry) => entry.note,
      ) : [],
    [notes, deferredSearchQuery],
  );

  const filteredNotes = useMemo(() => {
    let result = deferredSearchQuery ? searchRanked : notes;
    if (tagFilter) result = result.filter((n) => n.tags.includes(tagFilter));
    result = [...result].sort((a, b) => {
      if (sortBy === "title") return a.title.localeCompare(b.title);
      if (sortBy === "created")
        return new Date(b.created).getTime() - new Date(a.created).getTime();
      return new Date(b.updated).getTime() - new Date(a.updated).getTime();
    });
    return [
      ...result.filter((n) => n.pinned),
      ...result.filter((n) => !n.pinned),
    ];
  }, [notes, deferredSearchQuery, searchRanked, tagFilter, sortBy]);

  const knowledgeGraph = useMemo(() => buildNoteKnowledgeGraph(notes), [notes]);
  const activeHeadings = useMemo(
    () => extractHeadings(previewContent, 4),
    [previewContent],
  );
  const activeIncoming = useMemo(
    () => (active ? knowledgeGraph.incomingByNoteId.get(active.id) || [] : []),
    [knowledgeGraph, active?.id],
  );
  const activeOutgoing = useMemo(
    () =>
      active
        ? (knowledgeGraph.outgoingByNoteId.get(active.id) || []).filter(
            (edge) => Boolean(edge.targetId),
          )
        : [],
    [knowledgeGraph, active?.id],
  );
  const activeUnresolved = useMemo(
    () =>
      active ? knowledgeGraph.unresolvedByNoteId.get(active.id) || [] : [],
    [knowledgeGraph, active?.id],
  );
  const activeRelatedNotes = useMemo(
    () => (active ? resolveRelatedNotes(active.id, knowledgeGraph, 6) : []),
    [knowledgeGraph, active?.id],
  );
  const quickSwitchResults = useMemo(
    () => showQuickSwitch ? rankNotesForQuery(notes, deferredQuickSwitchQuery, 12) : [],
    [showQuickSwitch, notes, deferredQuickSwitchQuery],
  );
  const lineNumbersText = active ? analysis.lineNumbersText : "1";

  const allTags = useMemo(() => {
    const set = new Set<string>();
    notes.forEach((n) => n.tags.forEach((t) => set.add(t)));
    return Array.from(set);
  }, [notes]);
  const hiddenSidebarTagCount = Math.max(
    allTags.length - SIDEBAR_TAG_COLLAPSED_COUNT,
    0,
  );
  const shouldShowSidebarTagToggle = hiddenSidebarTagCount > 0;
  const visibleSidebarTags = useMemo(() => {
    if (sidebarTagsExpanded || !shouldShowSidebarTagToggle) return allTags;
    const collapsedTags = allTags.slice(0, SIDEBAR_TAG_COLLAPSED_COUNT);
    if (
      tagFilter &&
      allTags.includes(tagFilter) &&
      !collapsedTags.includes(tagFilter)
    ) {
      return [
        ...collapsedTags.slice(0, SIDEBAR_TAG_COLLAPSED_COUNT - 1),
        tagFilter,
      ];
    }
    return collapsedTags;
  }, [allTags, shouldShowSidebarTagToggle, sidebarTagsExpanded, tagFilter]);

  useEffect(() => {
    if (!shouldShowSidebarTagToggle) setSidebarTagsExpanded(false);
  }, [shouldShowSidebarTagToggle]);

  const openQuickSwitch = useCallback(() => {
    setShowQuickSwitch(true);
    setQuickSwitchQuery("");
    setQuickSwitchCursor(0);
  }, []);

  useLayoutEffect(() => {
    const dialog = quickDialogRef.current;
    if (!showQuickSwitch || !dialog || !activeCommandScope) return;
    const origin = document.activeElement;
    dialog.showModal();
    quickSwitchInputRef.current?.focus();
    return () => {
      dialog.close();
      if (origin instanceof HTMLElement && origin.isConnected) origin.focus({ preventScroll: true });
    };
  }, [showQuickSwitch, activeCommandScope]);

  useLayoutEffect(() => {
    if (!showQuickSwitch || document.activeElement !== quickSwitchInputRef.current) return;
    quickDialogRef.current?.querySelectorAll(".nx-notes-jump-row")[quickSwitchCursor]
      ?.scrollIntoView({ block: "nearest" });
  }, [showQuickSwitch, quickSwitchCursor, quickSwitchResults]);

  const closeQuickSwitch = useCallback(() => {
    setShowQuickSwitch(false);
    setQuickSwitchQuery("");
    setQuickSwitchCursor(0);
  }, []);

  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if (!canHandleViewKeyboardEvent(event, activeCommandScope) || event.altKey || event.shiftKey) return;
      if (showQuickSwitch || showMagic || showSettings || notesEmojiMenuOpen || !(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      const target = event.target;
      const local = target === window || target === document || target === document.body ||
        (target instanceof Node && viewRef.current?.contains(target));
      if (local && key === "s" && active) {
        event.preventDefault();
        void saveActiveNow();
        return;
      }
      if (local && key === "f") {
        event.preventDefault();
        openNoteSearch();
        return;
      }
      if (local && key === "p") {
        event.preventDefault();
        openQuickSwitch();
        return;
      }
      if (isEditableShortcutTarget(target) || isEditableTarget(target)) return;
      if (key === "1") {
        event.preventDefault();
        setMode("preview");
        return;
      }
      if (key === "2") {
        event.preventDefault();
        setMode("split");
        return;
      }
      if (key === "3") {
        event.preventDefault();
        setMode("edit");
      }
    };
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => {
      window.removeEventListener("keydown", onGlobalKeyDown);
    };
  }, [activeCommandScope, active, openQuickSwitch, openNoteSearch, saveActiveNow, showQuickSwitch, showMagic, showSettings, notesEmojiMenuOpen]);

  useEffect(() => {
    if (!showQuickSwitch) return;
    setQuickSwitchCursor((cursor) => {
      if (quickSwitchResults.length === 0) return 0;
      return Math.min(cursor, quickSwitchResults.length - 1);
    });
  }, [showQuickSwitch, quickSwitchResults.length]);

  const jumpToHeading = useCallback(
    (index: number) => {
      if (mode === "preview") {
        scrollToNoteHeading(previewRef.current, index);
        return;
      }
      requestAnimationFrame(() => {
        const textarea = editorRef.current;
        if (!textarea) return;
        textarea.focus();
        textarea.selectionStart = index;
        textarea.selectionEnd = index;
        const contentBefore = draftContentRef.current.slice(0, index);
        const line = (contentBefore.match(/\n/g)?.length ?? 0) + 1;
        const lineHeightPx = t.notes.fontSize * t.notes.lineHeight;
        textarea.scrollTop = Math.max(0, (line - 4) * lineHeightPx);
        syncLineNumberScroll(textarea);
      });
    },
    [mode, syncLineNumberScroll, t.notes.fontSize, t.notes.lineHeight],
  );

  const insertWorkflowTemplate = useCallback(
    (kind: "daily" | "meeting" | "project") => {
      if (!active) return;
      const templates: Record<typeof kind, string> = {
        daily: `\n## Daily Focus\n- Top 3 Prioritäten\n- Blocker\n- Heute erledigt\n\n## Review\n- Was lief gut?\n- Was verbessern?\n`,
        meeting: `\n## Meeting\n- Ziel\n- Teilnehmer\n- Entscheidungen\n- Action Items\n`,
        project: `\n## Projekt Plan\n- Scope\n- Milestones\n- Risiken\n- Nächste Schritte\n\n## Tasks\n- [ ] \n`,
      };
      handleChange(`${draftContentRef.current}${templates[kind]}`);
    },
    [active, handleChange],
  );

  const insertWikilink = useCallback(
    (title: string) => {
      if (!title) return;
      insertFormat(`[[${title}]]`, "", "");
    },
    [insertFormat],
  );

  const [promotionMessage, setPromotionMessage] = useState('');
  const [contextFailure, setContextFailure] = useState('');
  const [contextFocus, setContextFocus] = useState(0), handledContextFocus = useRef(0);
  const contextTitleRef = useRef<HTMLInputElement>(null);
  const contextNavigationMessage = useEntityNavigationTarget('main', 'note', useCallback(ref => {
    if (ref.kind !== 'note') return false;
    if (useApp.getState().notes.filter(note => note.id === ref.id).length !== 1) { setContextFailure('Die verknüpfte Notiz fehlt oder ist nicht eindeutig. Der bisherige Inhalt bleibt geöffnet.'); return true; }
    setContextFailure(''); useApp.getState().openNote(ref.id); useApp.getState().setNote(ref.id); setContextFocus(value => value + 1); return true;
  }, []), activeCommandScope);
  useEffect(() => {
    if (activeCommandScope && contextFocus !== handledContextFocus.current && contextTitleRef.current) { handledContextFocus.current = contextFocus; contextTitleRef.current.focus(); }
  }, [contextFocus, active?.id, activeCommandScope]);
  const convertNoteToTask = useCallback(async () => {
    if (!active) return;
    try { const result = await planningStore.promoteEntity({ kind: 'note', id: active.id }); setPromotionMessage(result.ok === true ? `Aufgabe mit „${active.title || "Ohne Titel"}“ verknüpft.` : result.message); }
    catch (error) { setPromotionMessage(String(error instanceof Error ? error.message : error)); }
  }, [active]);

  const convertNoteToReminder = useCallback(() => {
    if (!active) return;
    const reminderAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    addRem({
      title: active.title || "Note Reminder",
      msg: draftContentRef.current.slice(0, 220),
      datetime: reminderAt,
      repeat: "none",
      linkedNoteId: active.id,
    });
  }, [active, addRem]);

  const promoteMagic = useCallback((lang: string, content: string, source: string, range: SourceRange) => {
    if (!active || draftText.getState() !== source) return;
    const fence = readMagicFence(source, range);
    if (!fence) return;
    const replaceBody = (body: string) => handleChange(replaceSource(source, range, fence.withBody(body)), true);
    if (lang === "nexus-task") {
      const payload = parseNotesTaskMagic(content);
      if (payload.linkedTaskId) return;
      const existing = new Set(useApp.getState().tasks.map(task => task.id));
      addTask(payload.title, payload.status, payload.desc, payload.priority);
      const created = useApp.getState().tasks.find(task => !existing.has(task.id));
      if (!created) return;
      updateTask(created.id, {
        deadline: payload.deadline?.trim() || undefined,
        linkedNoteId: active.id,
        notes: `Erstellt aus Notes Magic: ${active.title || "Unbenannt"}`,
        tags: Array.from(new Set([...(created.tags || []), "notes"])),
      });
      replaceBody(serializeNotesTaskMagic({ ...payload, linkedTaskId: created.id }));
    } else if (lang === "nexus-reminder") {
      const payload = parseNotesReminderMagic(content);
      if (payload.linkedReminderId) return;
      const existing = new Set(useApp.getState().reminders.map(reminder => reminder.id));
      addRem({ title: payload.title, msg: payload.msg, datetime: resolveReminderDatetime(payload.datetime),
        repeat: payload.repeat, linkedNoteId: active.id, linkedTaskId: payload.linkedTaskId });
      const created = useApp.getState().reminders.find(reminder => !existing.has(reminder.id));
      if (!created) return;
      replaceBody(serializeNotesReminderMagic({ ...payload, datetime: created.datetime, linkedReminderId: created.id }));
    }
  }, [active, addRem, addTask, draftText, handleChange, updateTask]);

  const convertNoteToCanvas = useCallback(() => {
    if (!active) return;
    const beforeCanvases = new Set(
      useCanvas.getState().canvases.map((canvas) => canvas.id),
    );
    addCanvas(`${active.title || "Notiz"} Canvas`);
    const stateAfterCanvas = useCanvas.getState();
    const createdCanvas = stateAfterCanvas.canvases.find(
      (canvas) => !beforeCanvases.has(canvas.id),
    );
    if (!createdCanvas) return;
    const captureNewNode = (
      type: "note" | "markdown",
      x: number,
      y: number,
    ) => {
      const beforeNodeIds = new Set(
        (useCanvas.getState().getActiveCanvas()?.nodes || []).map(
          (node) => node.id,
        ),
      );
      useCanvas.getState().addNode(type, x, y);
      const createdNode = (
        useCanvas.getState().getActiveCanvas()?.nodes || []
      ).find((node) => !beforeNodeIds.has(node.id));
      return createdNode?.id || null;
    };
    const noteNodeId = captureNewNode("note", 140, 120);
    if (noteNodeId) {
      useCanvas.getState().updateNode(noteNodeId, {
        title: active.title || "Notiz",
        linkedNoteId: active.id,
        content: draftContentRef.current.slice(0, 1200),
      });
    }
    const markdownNodeId = captureNewNode("markdown", 560, 120);
    if (markdownNodeId) {
      useCanvas.getState().updateNode(markdownNodeId, {
        title: `Kontext: ${active.title || "Notiz"}`,
        linkedNoteId: active.id,
        content: draftContentRef.current,
      });
    }
  }, [active, addCanvas]);

  useEffect(() => {
    if (!showQuickSwitch) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!canHandleViewKeyboardEvent(event, activeCommandScope)) return;
      const target = event.target;
      const isQuickSwitchInput = target === quickSwitchInputRef.current;
      if (isEditableTarget(target) && !isQuickSwitchInput) {
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        closeQuickSwitch();
        return;
      }
      if (!isQuickSwitchInput) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setQuickSwitchCursor((cursor) => {
          if (quickSwitchResults.length === 0) return 0;
          return (cursor + 1) % quickSwitchResults.length;
        });
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setQuickSwitchCursor((cursor) => {
          if (quickSwitchResults.length === 0) return 0;
          return (
            (cursor - 1 + quickSwitchResults.length) % quickSwitchResults.length
          );
        });
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        const selected = quickSwitchResults[quickSwitchCursor];
        if (!selected) return;
        selectListNote(selected.note.id);
        closeQuickSwitch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    activeCommandScope,
    closeQuickSwitch,
    quickSwitchCursor,
    quickSwitchResults,
    selectListNote,
    showQuickSwitch,
  ]);

  const handleApplySettings = () => {
    t.setNotes({
      fontSize: localSettings.fontSize,
      fontFamily: localSettings.fontFamily,
      lineHeight: localSettings.lineHeight,
      mode: localSettings.mode,
    });
    t.setEditor({
      autosave: localSettings.autosave,
      autosaveInterval: localSettings.autosaveInterval,
      wordWrap: localSettings.wordWrap,
      lineNumbers: localSettings.lineNumbers,
      minimap: localSettings.minimap,
      cursorAnimation: localSettings.cursorAnimation,
      tabSize: localSettings.tabSize,
    });
    t.setVisual({
      compactMode: localSettings.compactMode,
      panelRadius: localSettings.panelRadius,
      shadowDepth: localSettings.shadowDepth,
      spacingDensity: localSettings.spacingDensity,
    });
    setShowSettings(false);
  };

  const modeLabel = mode === "edit" ? "Markdown" : mode === "split" ? "Geteilt" : "Ansicht";
  const saveStatusLabel = saving ? "Speichert …"
    : saveError ? "Speichern fehlgeschlagen"
    : draftDirty
    ? "Ungespeichert"
    : lastSavedAt
      ? `Gespeichert ${lastSavedAt}`
      : "Bereit";
  const autosaveLabel = t.editor.autosave
    ? `Auto ${Math.round(t.editor.autosaveInterval / 1000)}s`
    : "Automatisches Speichern aus";
  const words = wordCountLabel(stats.words);
  const noteInfo = words + " · " + stats.chars + " Zeichen · " + noteStats.links + " Links · " + noteStats.tasks + " Aufgaben · " + noteStats.readMins + " Min. Lesezeit";

  const magicPlanningActions = useMemo<NotesMagicPlanningActions>(() => ({ tasks, reminders }), [tasks, reminders]);
  const documentScrollStyle = { fontSize: t.notes.fontSize, lineHeight: t.notes.lineHeight,
    fontFamily: '"' + t.notes.fontFamily + '", system-ui, sans-serif' };
  const showOutline = activeHeadings.length + activeOutgoing.length + activeIncoming.length + activeUnresolved.length + activeRelatedNotes.length > 0;

  return (
    <div
      className="nx-notes-v6 nx-notes-redesign nx-release-view flex h-full gap-2 p-2 relative"
      ref={viewRef}
      data-note-focus={focusMode}
      data-mobile-sidebar={mobileSidebarOpen ? "open" : "closed"}
      style={{ minHeight: 0, "--notes-accent": t.accent } as React.CSSProperties}
    >
      {promotionMessage && <p role="status" style={{ position: 'absolute', bottom: 24, right: 12, zIndex: 200, maxWidth: 360, background: '#172033', padding: 10 }}>{promotionMessage}</p>}
      <ContextNavigationNotice message={contextNavigationMessage || contextFailure} />
      {/* ── SIDEBAR ── */}
      {mobileSidebarOpen ? (
        <button
          type="button"
          className="nx-notes-mobile-sidebar-scrim"
          aria-label="Notizenliste schliessen"
          tabIndex={-1}
          onClick={() => setMobileSidebarOpen(false)}
        />
      ) : null}
      {(!focusMode || mobileSidebarOpen) && (
        <Glass
          ref={mobileSidebarRef}
          className="nx-notes-sidebar flex flex-col shrink-0"
          style={{ width: 302, overflow: "hidden", minHeight: 0 }}
        >
          {/* Header */}
          <div
            className="nx-notes-sidebar-header flex items-center justify-between px-4 py-3 shrink-0"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
          >
            <span style={{ fontSize: 14, fontWeight: 650 }}>
              Notizen
            </span>
            <div className="flex gap-1.5" style={{ position: "relative" }}>
              <button
                type="button"
                className="nx-notes-mobile-sidebar-close"
                aria-label="Notizenliste schliessen"
                title="Notizenliste schliessen"
                onClick={() => setMobileSidebarOpen(false)}
              >
                <X size={16} />
              </button>
              <InteractiveActionButton
                onClick={() => showSearch ? setShowSearch(false) : openNoteSearch()}
                title="Suchen"
                motionId="notes-sidebar-toggle-search"
                selected={showSearch}
                areaHint={46}
                radius={7}
                style={{
                  padding: "5px",
                  borderRadius: 7,
                  border: "none",
                  background: showSearch ? `rgba(${rgb},0.12)` : "transparent",
                  color: showSearch ? t.accent : "inherit",
                  display: "flex",
                }}
              >
                <Search size={14} />
              </InteractiveActionButton>
              <InteractiveActionButton
                onClick={() => openApplicationCapture("main","note",setView)}
                title="Neue Notiz"
                motionId="notes-sidebar-add"
                areaHint={46}
                radius={7}
                style={{
                  padding: "5px",
                  borderRadius: 7,
                  border: "none",
                  background: `rgba(${rgb},0.16)`,
                  color: t.accent,
                  display: "flex",
                }}
              >
                <Plus size={14} />
              </InteractiveActionButton>
              <InteractiveActionButton
                onClick={() => setNotesHeaderMenuOpen((open) => !open)}
                title="Mehr"
                motionId="notes-sidebar-menu"
                selected={notesHeaderMenuOpen}
                areaHint={46}
                radius={7}
                style={{
                  padding: "5px",
                  borderRadius: 7,
                  border: "none",
                  background: notesHeaderMenuOpen
                    ? `rgba(${rgb},0.12)`
                    : "transparent",
                  color: notesHeaderMenuOpen ? t.accent : "inherit",
                  display: "flex",
                }}
              >
                <MoreHorizontal size={14} />
              </InteractiveActionButton>
              {notesHeaderMenuOpen ? (
                <div
                  style={{
                    position: "absolute",
                    top: "calc(100% + 6px)",
                    right: 0,
                    zIndex: 40,
                    minWidth: 170,
                    borderRadius: 10,
                    border: "1px solid rgba(255,255,255,0.14)",
                    background: "rgba(17,20,31,0.96)",
                    backdropFilter: "blur(12px)",
                    padding: 6,
                    boxShadow: "0 14px 34px rgba(0,0,0,0.35)",
                  }}
                >
                  <InteractiveActionButton
                    onClick={() => {
                      document.getElementById(NOTES_IMPORT_INPUT_ID)?.click();
                      setNotesHeaderMenuOpen(false);
                    }}
                    motionId="notes-import-markdown"
                    className="nx-menu-item"
                    areaHint={72}
                    radius={8}
                    style={{
                      width: "100%",
                      border: "none",
                      borderRadius: 8,
                      background: "transparent",
                      color: "inherit",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 10px",
                      fontSize: 12,
                      fontWeight: 650,
                    }}
                  >
                    <Upload size={12} /> Markdown importieren
                  </InteractiveActionButton>
                  <InteractiveActionButton
                    onClick={() => {
                      mobileSidebarRef.current?.querySelector<HTMLElement>('[title="Mehr"]')?.focus();
                      openQuickSwitch();
                      setNotesHeaderMenuOpen(false);
                    }}
                    motionId="notes-quick-switch"
                    className="nx-menu-item"
                    areaHint={72}
                    radius={8}
                    style={{
                      width: "100%",
                      border: "none",
                      borderRadius: 8,
                      background: "transparent",
                      color: "inherit",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 10px",
                      fontSize: 12,
                      fontWeight: 650,
                    }}
                  >
                    <Search size={12} /> Zu Notiz springen ({shortcutLabels.shortcut("P")})
                  </InteractiveActionButton>
                  <InteractiveActionButton
                    onClick={() => {
                      setShowSettings(true);
                      setNotesHeaderMenuOpen(false);
                    }}
                    motionId="notes-open-settings"
                    className="nx-menu-item"
                    areaHint={72}
                    radius={8}
                    style={{
                      width: "100%",
                      border: "none",
                      borderRadius: 8,
                      background: "transparent",
                      color: "inherit",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 10px",
                      fontSize: 12,
                      fontWeight: 650,
                    }}
                  >
                    <Settings size={12} /> Einstellungen
                  </InteractiveActionButton>
                  <div
                    style={{
                      height: 1,
                      background: "rgba(255,255,255,0.08)",
                      margin: "6px 4px",
                    }}
                  />
                  <InteractiveActionButton
                    onClick={() => {
                      convertNoteToTask();
                      setNotesHeaderMenuOpen(false);
                    }}
                    motionId="notes-convert-task"
                    className="nx-menu-item"
                    areaHint={72}
                    radius={8}
                    style={{
                      width: "100%",
                      border: "none",
                      borderRadius: 8,
                      background: "transparent",
                      color: "inherit",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 10px",
                      fontSize: 12,
                      fontWeight: 650,
                    }}
                  >
                    <CheckSquare2 size={12} /> Als Task erstellen
                  </InteractiveActionButton>
                  <InteractiveActionButton
                    onClick={() => {
                      convertNoteToReminder();
                      setNotesHeaderMenuOpen(false);
                    }}
                    motionId="notes-convert-reminder"
                    className="nx-menu-item"
                    areaHint={72}
                    radius={8}
                    style={{
                      width: "100%",
                      border: "none",
                      borderRadius: 8,
                      background: "transparent",
                      color: "inherit",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 10px",
                      fontSize: 12,
                      fontWeight: 650,
                    }}
                  >
                    <AlarmClock size={12} /> Als Reminder planen
                  </InteractiveActionButton>
                  <InteractiveActionButton
                    onClick={() => {
                      convertNoteToCanvas();
                      setNotesHeaderMenuOpen(false);
                    }}
                    motionId="notes-convert-canvas"
                    className="nx-menu-item"
                    areaHint={72}
                    radius={8}
                    style={{
                      width: "100%",
                      border: "none",
                      borderRadius: 8,
                      background: "transparent",
                      color: "inherit",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 10px",
                      fontSize: 12,
                      fontWeight: 650,
                    }}
                  >
                    <Orbit size={12} /> In Canvas abbilden
                  </InteractiveActionButton>
                </div>
              ) : null}
            </div>
          </div>

          {showSearch && (
            <div
              className="nx-notes-sidebar-search px-4 py-3 shrink-0"
              style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
            >
              <input
                ref={searchRef}
                aria-label="Notizen durchsuchen"
                onKeyDown={event => {
                  if (event.key !== "Escape" || event.nativeEvent.isComposing || mobileSidebarOpen) return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (searchQuery) setSearchQuery("");
                  else searchButtonRef.current?.focus({ preventScroll: true });
                }}
                placeholder="Notizen durchsuchen"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  width: "100%",
                  padding: "6px 10px",
                  borderRadius: 8,
                  fontSize: 12,
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  outline: "none",
                  color: "inherit",
                }}
              />
            </div>
          )}

          {allTags.length > 0 && <details className="nx-daily-tag-list" open={Boolean(tagFilter)}><summary>Tags filtern {tagFilter ? "#"+tagFilter : ""}</summary>
            <div
              className="nx-notes-sidebar-tags px-4 py-3 shrink-0 flex flex-wrap gap-1.5"
              data-expanded={sidebarTagsExpanded ? "true" : "false"}
              style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
            >
              {visibleSidebarTags.map((tag) => (
                <InteractiveActionButton
                  key={tag}
                  className="nx-notes-sidebar-tag-chip"
                  onClick={() => setTagFilter(tagFilter === tag ? null : tag)}
                  motionId={`notes-tag-filter-${tag}`}
                  selected={tagFilter === tag}
                  areaHint={52}
                  radius={20}
                  title={`#${tag}`}
                  style={{
                    padding: "2px 8px",
                    borderRadius: 20,
                    fontSize: 10,
                    border: "none",
                    cursor: "pointer",
                    background:
                      tagFilter === tag
                        ? `rgba(${rgb},0.25)`
                        : "rgba(255,255,255,0.06)",
                    color: tagFilter === tag ? t.accent : "inherit",
                    transition: "all 0.15s",
                  }}
                >
                  <span className="nx-notes-sidebar-tag-label">#{tag}</span>
                </InteractiveActionButton>
              ))}
              {shouldShowSidebarTagToggle && (
                <InteractiveActionButton
                  className="nx-notes-sidebar-tags-toggle"
                  onClick={() => setSidebarTagsExpanded((expanded) => !expanded)}
                  motionId="notes-sidebar-tags-toggle"
                  selected={sidebarTagsExpanded}
                  areaHint={58}
                  radius={20}
                  aria-expanded={sidebarTagsExpanded}
                  aria-label={
                    sidebarTagsExpanded
                      ? "Tags einklappen"
                      : `${hiddenSidebarTagCount} weitere Tags anzeigen`
                  }
                  style={{
                    padding: "2px 8px",
                    borderRadius: 20,
                    fontSize: 10,
                    border: "none",
                    cursor: "pointer",
                    background: sidebarTagsExpanded
                      ? `rgba(${rgb},0.18)`
                      : "rgba(255,255,255,0.075)",
                    color: sidebarTagsExpanded ? t.accent : "inherit",
                    transition: "all 0.15s",
                  }}
                >
                  {sidebarTagsExpanded ? "Weniger" : `+${hiddenSidebarTagCount} mehr`}
                  <ChevronDown
                    size={11}
                    style={{
                      transform: sidebarTagsExpanded
                        ? "rotate(180deg)"
                        : "rotate(0deg)",
                      transition: "transform 0.15s ease",
                    }}
                  />
                </InteractiveActionButton>
              )}
            </div>
          </details>}

          <div
            className="nx-notes-sidebar-sort px-4 py-3 shrink-0 flex gap-1.5"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
          >
            {(["updated", "title", "created"] as const).map((s) => (
              <InteractiveActionButton
                key={s}
                onClick={() => setSortBy(s)}
                motionId={`notes-sort-${s}`}
                selected={sortBy === s}
                areaHint={52}
                radius={6}
                style={{
                  padding: "4px 9px",
                  borderRadius: 7,
                  fontSize: 10.5,
                  border: "none",
                  cursor: "pointer",
                  background:
                    sortBy === s ? `rgba(${rgb},0.15)` : "transparent",
                  color: sortBy === s ? t.accent : "inherit",
                  transition: "all 0.15s",
                }}
              >
                {s === "updated" ? "Aktuell" : s === "title" ? "A-Z" : "Neu"}
              </InteractiveActionButton>
            ))}
          </div>

          {/* Scrollable list — overflow-y:auto always shows scrollbar when needed */}
          <div
            className="nx-notes-list"
            style={{
              flex: 1,
              overflowY: "auto",
              overflowX: "hidden",
              padding: "12px",
              minHeight: 0,
            }}
          >
            <NotesListRows notes={filteredNotes} activeId={activeNoteId} onSelect={selectListNote}
              updateNote={updateNote} delNote={delNote} accent={t.accent} rgb={rgb} />
            {filteredNotes.length === 0 && (
              <div
                style={{
                  fontSize: 11,
                  opacity: 0.35,
                  textAlign: "center",
                  padding: "24px 0",
                }}
              >
                {searchQuery ? "Keine Ergebnisse" : "Keine Notizen"}
              </div>
            )}
          </div>
        </Glass>
      )}

      {/* ── MAIN PANEL ── */}
      {active ? (
        <div
          className="nx-notes-main flex-1 flex flex-col gap-2"
          style={{ minHeight: 0, overflow: "visible" }}
        >
          <header className="nx-notes-bar">
            <div className="nx-notes-title-row">
              <button ref={mobileSidebarTriggerRef} type="button" className="nx-notes-mobile-sidebar-trigger"
                aria-expanded={mobileSidebarOpen} aria-label="Notizenliste öffnen" onClick={() => { searchReturn.current = null; setMobileSidebarOpen(true); }}>
                <Menu size={18} />
              </button>
              <input ref={contextTitleRef} className="nx-notes-name" value={active.title} placeholder="Unbenannte Notiz" title={active.title || "Unbenannt"}
                onChange={event => updateNote(active.id, { title: event.target.value })} aria-label="Notiztitel umbenennen" />
              <div className="nx-note-save-group" data-state={saving ? "saving" : saveError ? "error" : draftDirty ? "dirty" : lastSavedAt ? "saved" : "ready"}>
                <button type="button" className="nx-notes-button nx-note-save"
                  aria-keyshortcuts={shortcutLabels.saveKeys} aria-label={saveError ? "Erneut versuchen" : shortcutLabels.save}
                  aria-busy={saving} aria-disabled={saving} title={saveStatusLabel + " · " + shortcutLabels.save} aria-describedby={saveStatusId}
                  data-dirty={draftDirty} onClick={() => { if (!saving) void saveActiveNow(); }}>
                  {saving ? <LoaderCircle size={16} /> : saveError ? <AlertCircle size={16} /> : <Save size={16} />}
                  <span>{saveError ? "Erneut versuchen" : "Speichern"}</span>
                </button>
                <span className="nx-notes-save-status" id={saveStatusId} role="status" title={autosaveLabel}
                  data-error={saveError} data-dirty={draftDirty}>{saveStatusLabel}</span>
              </div>
              <button type="button" className="nx-notes-icon-button nx-notes-focus" onClick={() => setFocusMode(!focusMode)}
                aria-pressed={focusMode} aria-label={focusMode ? "Fokus beenden" : "Fokusmodus"} title={focusMode ? "Fokus beenden" : "Fokusmodus"}>
                {focusMode ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
              </button>
              <NotesMenu label="Aktionen" icon={<MoreHorizontal size={17}/>}>
                <span className="nx-notes-menu-group">Bearbeiten</span>
                <button type="button" onClick={handleUndo}><RotateCcw size={16}/> Rückgängig <kbd>{shortcutLabels.shortcut("Z")}</kbd></button>
                <button type="button" onClick={handleRedo}><RotateCcw size={16} style={{ transform: "scaleX(-1)" }}/> Wiederholen <kbd>{shortcutLabels.redo}</kbd></button>
                <button type="button" onClick={openQuickSwitch}><ArrowUpRight size={16}/> Zu Notiz springen <kbd>{shortcutLabels.shortcut("P")}</kbd></button>
                <span className="nx-notes-menu-group">Mit der Notiz arbeiten</span>
                <button type="button" onClick={() => insertWorkflowTemplate("daily")}><Calendar size={16}/> Tagesvorlage</button>
                <button type="button" onClick={convertNoteToTask}><CheckSquare2 size={16}/> Aufgabe aus Notiz</button>
                <button type="button" onClick={() => navigator.clipboard.writeText(draftText.getState())}><Copy size={16}/> Inhalt kopieren</button>
                <button type="button" onClick={saveAsFile}><Download size={16}/> Markdown exportieren</button>
                <span className="nx-notes-menu-group">Notizinfo</span>
                <span className="nx-notes-infobox">{noteInfo}<br/>{autosaveLabel}</span>
              </NotesMenu>
            </div>
            {saveError && !saving && <span className="nx-note-save-explanation" aria-hidden="true">
              Speichern fehlgeschlagen. Tippe auf das Warnsymbol, um es erneut zu versuchen.
            </span>}
            <div className="nx-notes-actions" role="group" aria-label="Notizwerkzeuge">
              <div className="nx-notes-authoring" role="group" aria-label="Darstellung">
                <button type="button" className="nx-notes-button nx-note-write" aria-pressed={mode === "edit"} aria-label="Schreiben" title="In Markdown schreiben"
                  onClick={() => {
                    if (mode === "edit") editorRef.current?.focus({ preventScroll: true });
                    else {
                      writingRequested.current = true;
                      setMode("edit");
                    }
                  }}><Edit3 size={16}/><span>Schreiben</span></button>
                <NotesMenu label={modeLabel} icon={mode === "preview" ? <Eye size={17} /> : mode === "edit" ? <Code2 size={17} /> : <Columns2 size={17} />}>
                  {([
                    ["preview", Eye, "Ansicht", shortcutLabels.shortcut("1")],
                    ["split", Columns2, "Geteilt", shortcutLabels.shortcut("2")],
                    ["edit", Code2, "Markdown", shortcutLabels.shortcut("3")],
                  ] as const).map(([value, Icon, label, shortcut]) => <button type="button" key={value} onClick={() => setMode(value)}
                    aria-pressed={mode === value}><Icon size={16} /> {label} {mode === value ? <Check size={15} className="nx-notes-menu-end" /> : <kbd>{shortcut}</kbd>}</button>)}
                </NotesMenu>
              </div>
              <div className="nx-notes-commands" role="group" aria-label="Text bearbeiten">
                <div className="nx-note-quick-format">
                  <button type="button" className="nx-notes-icon-button" aria-label="Fett" title={"Fett · " + shortcutLabels.shortcut("B")}
                    onClick={() => insertFormat("**", "**", "fett")}><Bold size={16} /></button>
                  <button type="button" className="nx-notes-icon-button" aria-label="Kursiv" title={"Kursiv · " + shortcutLabels.shortcut("I")}
                    onClick={() => insertFormat("*", "*", "kursiv")}><Italic size={16} /></button>
                  <button type="button" className="nx-notes-icon-button" aria-label="Link einfügen" title={"Link einfügen · " + shortcutLabels.shortcut("K")}
                    onClick={() => insertFormat("[", "](url)", "Link-Text")}><Link size={16} /></button>
                </div>
                <div ref={emojiTriggerRef} data-notes-emoji-trigger>
                  <NotesMenu label="Format" icon={<Type size={17} />}>
                    <button type="button" aria-haspopup="dialog" onClick={() => {
                      rememberEditorSelection();
                      repositionEmojiPicker();
                      setNotesEmojiMenuOpen(true);
                    }}><Smile size={17} /> Emojis</button>
                    {[
                      [Heading, "Überschrift", "\n## ", "", "Überschrift"],
                      [Bold, "Fett", "**", "**", "fett"],
                      [Italic, "Kursiv", "*", "*", "kursiv"],
                      [Strikethrough, "Durchgestrichen", "~~", "~~", "Text"],
                      [Code, "Inline-Code", "`", "`", "Code"],
                      [Link, "Link", "[", "](url)", "Link-Text"],
                      [Quote, "Zitat", "\n> ", "", "Zitat"],
                      [List, "Aufzählung", "\n- ", "", "Eintrag"],
                      [ListOrdered, "Nummerierte Liste", "\n1. ", "", "Eintrag"],
                      [CheckSquare2, "Aufgabenliste", "\n- [ ] ", "", "Aufgabe"],
                      [Code2, "Codeblock", "\n```text\n", "\n```\n", "Code"],
                      [Table, "Tabelle", "\n| Kopf | Kopf |\n| --- | --- |\n| Zelle | Zelle |\n", "", ""],
                      [Minus, "Trennlinie", "\n---\n", "", ""],
                    ].map(([Icon, label, prefix, suffix, placeholder]: [typeof Type, string, string, string, string]) => (
                      <button type="button" key={label} onClick={() => insertFormat(prefix, suffix, placeholder, /^(\n`{3}|\n\||\n---)/.test(prefix))}>
                        <Icon size={16} /> {label}
                      </button>
                    ))}
                  </NotesMenu>
                </div>
                <button type="button" className="nx-notes-button nx-notes-magic-trigger" aria-label="Magic" title="Magic" aria-haspopup="dialog"
                  onClick={() => { rememberEditorSelection(); setShowMagic(true); }}><Sparkles size={16} /><span>Magic</span></button>
              </div>
              <div className="nx-notes-navigation" role="group" aria-label="In der Notiz navigieren">
                <NotesMenu label="Gliederung und Verweise" icon={<ListTree size={17} />} compact disabled={!showOutline}>
                  {() => <>
                  {activeHeadings.length > 0 && <span className="nx-notes-menu-group">Überschriften</span>}
                  {activeHeadings.map(heading => <button type="button" key={heading.id} onClick={() => {
                    const source = draftText.getState();
                    const current = source === previewContent ? heading : extractHeadings(source, 4).find(item => item.id === heading.id);
                    if (current) jumpToHeading(current.index);
                  }}><ListTree size={15} /> {heading.text}</button>)}
                  {activeOutgoing.length > 0 && <span className="nx-notes-menu-group">Verlinkt in dieser Notiz</span>}
                  {activeOutgoing.map(edge => <button type="button" key={"out-" + edge.targetId + edge.targetTitle}
                    onClick={() => edge.targetId && setNote(edge.targetId)}><ArrowUpRight size={15} /> {edge.targetTitle}</button>)}
                  {activeIncoming.length > 0 && <span className="nx-notes-menu-group">Verweise auf diese Notiz</span>}
                  {activeIncoming.map(edge => <button type="button" key={"in-" + edge.sourceId + edge.targetTitle}
                    onClick={() => setNote(edge.sourceId)}><Link size={15} /> {edge.sourceTitle}</button>)}
                  {activeRelatedNotes.length > 0 && <span className="nx-notes-menu-group">Verwandte Notizen</span>}
                  {activeRelatedNotes.map(note => <button type="button" key={"rel-" + note.id}
                    onClick={() => setNote(note.id)}><Link size={15} /> {note.title}</button>)}
                  {activeUnresolved.length > 0 && <span className="nx-notes-menu-group">Fehlende Ziele</span>}
                  {activeUnresolved.map(edge => <button type="button" key={"missing-" + edge.targetTitle}
                    onClick={() => insertWikilink(edge.targetTitle)}><Link size={15} /> {edge.targetTitle} einfügen</button>)}
                  </>}
                </NotesMenu>
                <button type="button" className="nx-notes-icon-button" ref={searchButtonRef} onClick={openNoteSearch}
                  aria-label="Notizen durchsuchen" aria-keyshortcuts={shortcutLabels.searchKeys}
                  title={"Notizen durchsuchen (" + shortcutLabels.shortcut("F") + ")"}><Search size={17}/></button>
              </div>
            </div>
          </header>

          {/* ── EDITOR / PREVIEW ── */}

          <div
            className="nx-notes-editor-grid"
            data-mode={mode}
            style={{
              display: "flex",
              gap: 7,
              flex: 1,
              minHeight: 0,
              overflow: "visible",
              "--nx-notes-editor-flex":
                mode === "split" ? `0 0 ${splitEditorRatio}%` : undefined,
              "--nx-notes-preview-flex":
                mode === "split" ? `0 0 ${100 - splitEditorRatio}%` : undefined,
            } as React.CSSProperties}
          >
            {/* Editor */}
            {(mode === "edit" || mode === "split") && (
              <Glass
                className="nx-notes-editor-pane flex-1 flex flex-col"
                style={{
                  minHeight: 0,
                  overflow: "hidden",
                }}
              >
                {t.editor.lineNumbers ? (
                  <div
                    style={{
                      display: "flex",
                      flex: 1,
                      minHeight: 0,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      className="nx-notes-line-numbers"
                      style={{
                        flexShrink: 0,
                        paddingTop: 20,
                        paddingBottom: 20,
                        paddingLeft: 10,
                        paddingRight: 6,
                        textAlign: "right",
                        userSelect: "none",
                        fontSize: t.notes.fontSize - 1,
                        lineHeight: `${t.notes.lineHeight * t.notes.fontSize}px`,
                        fontFamily: "'Fira Code', monospace",
                        opacity: 0.18,
                        width: 36,
                        overflowY: "hidden",
                      }}
                    >
                      <pre
                        ref={lineNumbersRef}
                        style={{
                          margin: 0,
                          whiteSpace: "pre",
                          fontFamily: "inherit",
                          fontSize: "inherit",
                          lineHeight: "inherit",
                          willChange: "transform",
                        }}
                      >
                        {lineNumbersText}
                      </pre>
                    </div>
                    <NoteTextArea
                      ref={editorRef}
                      aria-label="Markdown-Editor"
                      className="nx-notes-editor-textarea"
                      style={{
                        flex: 1,
                        background: "transparent",
                        resize: "none",
                        outline: "none",
                        padding: "16px 14px 16px 4px",
                        overflowY: "auto",
                        overflowX: "hidden",
                        minHeight: 0,
                        fontSize: t.notes.fontSize,
                        fontFamily: `"${t.notes.fontFamily}", ui-monospace, Menlo, monospace`,
                        lineHeight: t.notes.lineHeight,
                        tabSize: t.editor.tabSize,
                        whiteSpace: t.editor.wordWrap ? "pre-wrap" : "pre",
                        overflowWrap: t.editor.wordWrap
                          ? "break-word"
                          : "normal",
                        color: "inherit",
                        border: "none",
                      }}
                      draftText={draftText}
                      onChange={(e) => handleChange(e.target.value)}
                      onKeyDown={handleKeyDown}
                      onScroll={(e) => syncLineNumberScroll(e.currentTarget)}
                    />
                  </div>
                ) : (
                  <NoteTextArea
                    ref={editorRef}
                      aria-label="Markdown-Editor"
                      className="nx-notes-editor-textarea"
                    style={{
                      flex: 1,
                      background: "transparent",
                      resize: "none",
                      outline: "none",
                      padding: 16,
                      overflowY: "auto",
                      overflowX: "hidden",
                      minHeight: 0,
                      fontSize: t.notes.fontSize,
                      fontFamily: `"${t.notes.fontFamily}", ui-monospace, Menlo, monospace`,
                      lineHeight: t.notes.lineHeight,
                      tabSize: t.editor.tabSize,
                      whiteSpace: t.editor.wordWrap ? "pre-wrap" : "pre",
                      overflowWrap: t.editor.wordWrap ? "break-word" : "normal",
                      color: "inherit",
                      border: "none",
                    }}
                    draftText={draftText}
                    onChange={(e) => handleChange(e.target.value)}
                    onKeyDown={handleKeyDown}
                  />
                )}
              </Glass>
            )}

            {mode === "split" && (
              <div
                className="nx-notes-split-resizer"
                role="separator"
                aria-label="Editor und Preview Breite anpassen"
                aria-orientation="vertical"
                title="Ziehen, um Editor und Preview breiter oder schmaler zu machen"
                onPointerDown={handleSplitResizePointerDown}
                onDoubleClick={() => setSplitEditorRatio(46)}
              >
                <span />
              </div>
            )}

            {(mode === "preview" || mode === "split") && (
              <div ref={previewRef} className="nx-notes-document-pane" style={documentScrollStyle}>
                <article className="nx-notes-document" aria-label="Notizinhalt">
                  <NotesDocument key={active.id} content={deferredDraftContent} accent={t.accent}
                    getDraft={draftText.getState} subscribe={draftText.subscribe} onChange={handleChange}
                    onSave={saveActiveNow} planning={magicPlanningActions} onPromoteMagic={promoteMagic}
                    selection={visualSelection} />
                </article>
              </div>
            )}
          </div>

          <footer className="nx-notes-footer">
            <span className="nx-notes-word-count" title={noteInfo + " · " + autosaveLabel}>{words}</span>
            {!t.editor.autosave && <span className="nx-note-manual" title={autosaveLabel}>Auto aus</span>}
            <div className="nx-notes-status-tags">
              <Hash size={10} style={{ opacity: 0.45 }} />
              {active.tags.map((tag) => (
                <InteractiveActionButton
                  key={tag}
                  onClick={() =>
                    updateNote(active.id, {
                      tags: active.tags.filter((t) => t !== tag),
                    })
                  }
                  motionId={`notes-remove-tag-status-${tag}`}
                  areaHint={46}
                  radius={20}
                  style={{
                    fontSize: 10,
                    padding: "2px 8px",
                    borderRadius: 20,
                    cursor: "pointer",
                    border: `1px solid rgba(${rgb},0.18)`,
                    background: `rgba(${rgb},0.1)`,
                    color: t.accent,
                    transition: "opacity 0.15s",
                  }}
                  title="Tag entfernen"
                >
                  {tag} x
                </InteractiveActionButton>
              ))}
              {editingTags ? (
                <input
                  autoFocus
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newTag.trim()) {
                      if (!active.tags.includes(newTag.trim()))
                        updateNote(active.id, {
                          tags: [...active.tags, newTag.trim()],
                        });
                      setNewTag("");
                      setEditingTags(false);
                    }
                    if (e.key === "Escape") {
                      setEditingTags(false);
                      setNewTag("");
                    }
                  }}
                  onBlur={() => {
                    setEditingTags(false);
                    setNewTag("");
                  }}
                  style={{
                    fontSize: 10,
                    padding: "2px 8px",
                    borderRadius: 20,
                    width: 78,
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    outline: "none",
                    color: "inherit",
                  }}
                  placeholder="tag..."
                />
              ) : (
                <InteractiveActionButton
                  onClick={() => setEditingTags(true)}
                  motionId="notes-add-tag-status"
                  className="nx-icon-fade"
                  areaHint={46}
                  radius={14}
                  style={{
                    fontSize: 10,
                    ["--nx-idle-opacity" as any]: 0.58,
                    background: "rgba(255,255,255,0.035)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    color: "inherit",
                    borderRadius: 999,
                    padding: "2px 8px",
                  }}
                >
                  + Tag
                </InteractiveActionButton>
              )}
            </div>
            <ContextUsagePanel target={{ kind: "note", id: active.id }} navigate={setView} />
          </footer>
        </div>
      ) : (
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: 0.2,
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div style={{ fontSize: 32 }}>📝</div>
          <div
            style={{
              fontSize: 12,
              letterSpacing: "0.1em",
              textTransform: "uppercase",
            }}
          >
            Keine Notiz ausgewählt
          </div>
          <InteractiveActionButton
            onClick={addNote}
            motionId="notes-empty-add"
            areaHint={96}
            radius={20}
            style={{
              marginTop: 8,
              padding: "8px 18px",
              borderRadius: 20,
              border: "none",
              cursor: "pointer",
              background: `rgba(${rgb},0.2)`,
              color: t.accent,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            + Neue Notiz
          </InteractiveActionButton>
        </div>
      )}

      {showQuickSwitch &&
        createPortal(
          <dialog ref={quickDialogRef} className="nx-notes-jump" data-light={t.mode === "light"} aria-label="Notiz wechseln"
            onCancel={closeQuickSwitch}
            onClick={event => { if (event.target === event.currentTarget) closeQuickSwitch(); }}
            onKeyDown={event => {
              if (event.key !== "Tab") return;
              const stops = event.currentTarget.querySelectorAll<HTMLElement>("input,button:not(:disabled)");
              const end = stops.length - 1;
              if (event.target === stops[event.shiftKey ? 0 : end]) {
                event.preventDefault();
                stops[event.shiftKey ? end : 0]?.focus();
              }
            }}>
            <Glass
              className="flex flex-col"
              style={{
                width: "min(680px, calc(100vw - 44px))",
                maxHeight: "66vh",
                overflow: "hidden",
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <div
                style={{
                  padding: "12px 12px 8px",
                  borderBottom: "1px solid rgba(255,255,255,0.08)",
                }}
              >
                <div className="nx-notes-jump-heading">
                  <strong>Notiz wechseln</strong><kbd>{shortcutLabels.shortcut("P")}</kbd>
                  <span role="status">{quickSwitchResults.length} {quickSwitchQuery ? "Treffer" : "zuletzt bearbeitet"}</span>
                </div>
                <input
                  aria-label="Notiz suchen"
                  ref={quickSwitchInputRef}
                  value={quickSwitchQuery}
                  onChange={(event) => {
                    setQuickSwitchQuery(event.target.value);
                    setQuickSwitchCursor(0);
                  }}
                  placeholder="Titel, Schlagwort oder Inhalt suchen …"
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: 10,
                    border: `1px solid rgba(${rgb},0.28)`,
                    background: `rgba(${rgb},0.08)`,
                    color: "inherit",
                    fontSize: 13,
                    outline: "none",
                  }}
                />
              </div>
              <div style={{ overflowY: "auto", maxHeight: "52vh", padding: 8 }}>
                {quickSwitchResults.length > 0 ? (
                  quickSwitchResults.map((result, index) => (
                    <InteractiveActionButton
                      key={result.note.id}
                      onMouseEnter={() => setQuickSwitchCursor(index)}
                      onClick={() => {
                        selectListNote(result.note.id);
                        closeQuickSwitch();
                      }}
                      motionId={`notes-quick-switch-row-${result.note.id}`}
                      selected={index === quickSwitchCursor}
                      areaHint={72}
                      radius={10}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        border: "1px solid rgba(255,255,255,0.08)",
                        borderRadius: 10,
                        background:
                          index === quickSwitchCursor
                            ? `rgba(${rgb},0.16)`
                            : "rgba(255,255,255,0.04)",
                        padding: "9px 10px",
                        marginBottom: 6,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "flex-start",
                        gap: 3,
                        cursor: "pointer",
                      }}
                    >
                      <span className="nx-notes-jump-row">
                        <strong title={result.note.title}>{result.note.title || "Unbenannt"}</strong>
                        <span>{result.preview}</span>
                        <small>{notesMatchLabel(result.reason)}</small>
                      </span>
                    </InteractiveActionButton>
                  ))
                ) : (
                  <div
                    style={{ fontSize: 12, opacity: 0.5, padding: "10px 4px" }}
                  >
                    Keine passenden Notizen gefunden.
                  </div>
                )}
              </div>
            </Glass>
          </dialog>,
          document.body,
        )}

      <NotesSettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        theme={{ mode: t.mode, accent: t.accent, accent2: t.accent2 }}
        localSettings={localSettings}
        setLocalSettings={setLocalSettings}
        onApply={handleApplySettings}
      />

      {/* ══════════════════════════════════════
          ✦ MAGIC ELEMENT BUILDER MODAL
          Rendered at top level — always above everything
      ══════════════════════════════════════ */}
      <input
        id={NOTES_IMPORT_INPUT_ID}
        type="file"
        accept=".md,text/markdown"
        onChange={importMarkdownFile}
        style={{ display: "none" }}
      />
      {notesEmojiMenuOpen && floatingMenuPlacement && createPortal(
        <Suspense fallback={<div className="nx-notes-emoji-picker nx-notes-overlay" style={floatingMenuPlacement} role="status">Emojis werden geladen …</div>}>
          <NotesEmojiPicker style={{ ...floatingMenuPlacement, "--notes-accent": t.accent } as React.CSSProperties}
            light={t.mode === "light"} onClose={() => closeEmojiPicker(true)}
            onInsert={symbol => { insertFormat(symbol, "", "", false, true); closeEmojiPicker(); }} />
        </Suspense>, document.body,
      )}
      <AnimatePresence>
        {showMagic && (
          <Suspense fallback={null}>
            <MagicElementModal
              accent={t.accent}
              light={t.mode === "light"}
              onClose={() => setShowMagic(false)}
              onInsert={(snippet) => {
                insertFormat(snippet, "", "", snippet.includes("\n"));
                setShowMagic(false);
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>
    </div>
  );
}
