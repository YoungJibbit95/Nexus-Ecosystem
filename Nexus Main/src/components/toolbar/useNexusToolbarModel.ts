import { useCloudHubAvailable } from '@nexus/core/cloud/hubAccess'
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { type CaptureIntent } from "@nexus/core";
import { openApplicationCapture } from '@nexus/core/application/captureNavigation';
import { shallow } from "zustand/shallow";
import { useTheme } from "../../store/themeStore";
import { useTerminal } from "../../store/terminalStore";
import { useApp } from "../../store/appStore";
import { useCanvas } from "../../store/canvasStore";
import { hexToRgb } from "../../lib/utils";
import { buildMotionRuntime } from "../../lib/motionEngine";
import {
  VIEW_ITEMS,
  SPOTLIGHT_PINS_KEY,
  SPOTLIGHT_RECENTS_KEY,
  parseStoredList,
  type ToolbarViewItem,
  type ViewId,
} from "./constants";
import type { CommandItem } from "./types";
import { buildToolbarCommands, buildToolbarSuggestions } from "./toolbarCommandModel";

type SetView = ((view: any) => void) | undefined;

type UseNexusToolbarModelArgs = {
  forceSpotlight?: boolean;
  setView?: (view: any) => void;
  activeView?: string;
  availableViews?: string[];
};

export function useNexusToolbarModel({
  forceSpotlight,
  setView,
  activeView,
  availableViews,
}: UseNexusToolbarModelArgs) {
  const t = useTheme();
  const terminal = useTerminal(
    (s) => ({
      isOpen: s.isOpen,
      setOpen: s.setOpen,
      executeCommand: s.executeCommand,
    }),
    shallow,
  );
  const app = useApp(
    (s) => ({
      notes: s.notes,
      tasks: s.tasks,
      codes: s.codes,
      reminders: s.reminders,
      addNote: s.addNote,
      addTask: s.addTask,
      addRem: s.addRem,
      addCode: s.addCode,
    }),
    shallow,
  );
  const canvases = useCanvas((s) => s.canvases);
  const addCanvas = useCanvas((s) => s.addCanvas);

  const rgb = hexToRgb(t.accent);

  const [expanded, setExpanded] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selIdx, setSelIdx] = useState(0);
  const [lastShift, setLastShift] = useState(0);
  const [shiftDownAt, setShiftDownAt] = useState(0);
  const [time, setTime] = useState(new Date());
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const islandRef = useRef<HTMLDivElement>(null);
  const [islandCompact, setIslandCompact] = useState(false);
  const [islandWidth, setIslandWidth] = useState(0);

  const toolbarMode = t.toolbar?.toolbarMode ?? "island";
  const isSpotlight = toolbarMode === "spotlight" || !!forceSpotlight;
  const isFullWidth = toolbarMode === "full-width";
  const isBottom = (t.toolbar?.position ?? "bottom") === "bottom";
  const reducedMotion = t.qol?.reducedMotion ?? false;
  const motionRuntime = useMemo(() => buildMotionRuntime(t), [t]);
  const viewItems = useMemo<ToolbarViewItem[]>(() => {
    if (!Array.isArray(availableViews) || availableViews.length === 0) {
      return [...VIEW_ITEMS];
    }
    const allowed = new Set(availableViews);
    return VIEW_ITEMS.filter((item) => allowed.has(item.id));
  }, [availableViews]);
  const activeToolbarView = useMemo(
    () =>
      activeView && viewItems.some((item) => item.id === activeView)
        ? (activeView as ViewId)
        : undefined,
    [activeView, viewItems],
  );

  useEffect(() => {
    const element = islandRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextWidth = Math.round(entry.contentRect.width || 0);
        setIslandWidth(nextWidth);
        setIslandCompact(nextWidth < 910);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [toolbarMode]);

  useEffect(() => {
    setPinnedIds(parseStoredList(localStorage.getItem(SPOTLIGHT_PINS_KEY)).slice(0, 20));
    setRecentIds(parseStoredList(localStorage.getItem(SPOTLIGHT_RECENTS_KEY)).slice(0, 20));
  }, []);

  useEffect(() => {
    const syncSpotlightStorage = () => {
      setPinnedIds(parseStoredList(localStorage.getItem(SPOTLIGHT_PINS_KEY)).slice(0, 20));
      setRecentIds(parseStoredList(localStorage.getItem(SPOTLIGHT_RECENTS_KEY)).slice(0, 20));
    };
    window.addEventListener(
      "nx-spotlight-storage-updated",
      syncSpotlightStorage as EventListener,
    );
    return () => {
      window.removeEventListener(
        "nx-spotlight-storage-updated",
        syncSpotlightStorage as EventListener,
      );
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(SPOTLIGHT_PINS_KEY, JSON.stringify(pinnedIds.slice(0, 20)));
  }, [pinnedIds]);

  useEffect(() => {
    localStorage.setItem(SPOTLIGHT_RECENTS_KEY, JSON.stringify(recentIds.slice(0, 20)));
  }, [recentIds]);

  useEffect(() => {
    const id = setInterval(() => setTime(new Date()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (event.key === "Shift" && shiftDownAt === 0) setShiftDownAt(Date.now());
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPanelOpen(true);
        setExpanded(true);
      }
      if (event.key === "Escape") {
        setPanelOpen(false);
        setExpanded(false);
        setSearch("");
      }
    };

    const up = (event: KeyboardEvent) => {
      if (event.key !== "Shift") return;
      const now = Date.now();
      if (now - shiftDownAt < 260 && now - lastShift < 360) {
        const next = !panelOpen;
        setPanelOpen(next);
        setExpanded(next);
      }
      setLastShift(now);
      setShiftDownAt(0);
    };

    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [lastShift, shiftDownAt, panelOpen]);

  useEffect(() => {
    if (!panelOpen) {
      setSearch("");
      setSelIdx(0);
    }
  }, [panelOpen]);

  useEffect(() => {
    const onOpenSpotlight = (event: Event) => {
      const custom = event as CustomEvent<{ query?: string }>;
      setPanelOpen(true);
      setExpanded(true);
      if (typeof custom.detail?.query === "string") {
        setSearch(custom.detail.query);
        setSelIdx(0);
      }
    };

    window.addEventListener("nx-open-spotlight", onOpenSpotlight as EventListener);
    return () => {
      window.removeEventListener("nx-open-spotlight", onOpenSpotlight as EventListener);
    };
  }, []);

  const doneTasks = app.tasks.filter((task) => task.status === "done").length;
  const pendingTasks = Math.max(0, app.tasks.length - doneTasks);
  const overdueReminders = app.reminders.filter(
    (reminder) => !reminder.done && new Date(reminder.snoozeUntil || reminder.datetime) < new Date(),
  ).length;

  const runCaptureIntent = useCallback(
    (intent: CaptureIntent) => {
      switch (intent.type) {
        case "note": {
          openApplicationCapture('main', 'note', setView, intent.title);
          return;
        }
        case "task": {
          openApplicationCapture('main', 'task', setView, intent.title);
          return;
        }
        case "event": {
          openApplicationCapture('main', 'event', setView, intent.title);
          return;
        }
        case "reminder": {
          openApplicationCapture('main', 'reminder', setView, intent.title);
          return;
        }
        case "code": {
          const baseName = (intent.title?.trim() || "quick-snippet")
            .replace(/\s+/g, "-")
            .toLowerCase();
          const hasExt = /\.[a-z0-9]+$/i.test(baseName);
          app.addCode(hasExt ? baseName : `${baseName}.ts`, "typescript");
          setView?.((intent.targetView || "code") as any);
          return;
        }
        case "canvas": {
          addCanvas(intent.title?.trim() || "Neue Idee");
          setView?.((intent.targetView || "canvas") as any);
          return;
        }
        default:
          return;
      }
    },
    [addCanvas, app, setView],
  );

  const cloudHub = useCloudHubAvailable() && Boolean(availableViews?.includes("settings"));
  const commands: CommandItem[] = useMemo(
    () =>
      buildToolbarCommands({
        cloudHub,
        t,
        terminal,
        app,
        canvases,
        addCanvas,
        runCaptureIntent,
        setView,
        viewItems,
      }),
    [addCanvas, app, canvases, cloudHub, runCaptureIntent, setView, terminal, t, viewItems],
  );

  // Resolve stored IDs against available commands at render time. A temporary
  // change in available views must not erase the user's pins.
  const isPinned = useCallback((id: string) => pinnedIds.includes(id), [pinnedIds]);

  const togglePin = useCallback((id: string) => {
    setPinnedIds((prev) =>
      prev.includes(id)
        ? prev.filter((entry) => entry !== id)
        : [id, ...prev.filter((entry) => entry !== id)].slice(0, 20),
    );
  }, []);

  const rememberRecent = useCallback((item: CommandItem) => {
    if (item.type !== "command" || /^(capture-|terminal-cmd-)/.test(item.id)) return;
    const id = item.id.replace(/^goto-direct-/, "goto-");
    setRecentIds(prev => [id, ...prev.filter(entry => entry !== id)].slice(0, 20));
  }, []);

  const runTerminalCommand = useCallback(
    (rawCommand: string) => {
      const normalized = String(rawCommand || "").trim();
      if (!normalized) return;
      terminal.setOpen(true);
      terminal.executeCommand(normalized, {
        setView: (nextView: any) => setView?.(nextView),
        t: useTheme.getState(),
        app: useApp.getState(),
      });
    },
    [setView, terminal],
  );

  const commandsById = useMemo(
    () => new Map(commands.map((item) => [item.id, item] as const)),
    [commands],
  );

  const pinnedCommands = useMemo(
    () => pinnedIds.map((id) => commandsById.get(id)).filter(Boolean) as CommandItem[],
    [pinnedIds, commandsById],
  );

  const recentCommands = useMemo(
    () => recentIds.map((id) => commandsById.get(id)).filter(Boolean) as CommandItem[],
    [recentIds, commandsById],
  );

  const commandList = useMemo(() => {
    const navigation = commands.filter(item =>
      item.id.startsWith("goto-") && item.id !== `goto-${activeToolbarView}`);
    const ranked = [...pinnedCommands, ...recentCommands.slice(0, 6), ...navigation, ...commands];
    return Array.from(new Map(ranked.map(item => [item.id, item])).values());
  }, [activeToolbarView, commands, pinnedCommands, recentCommands]);

  const suggestions = useMemo(
    () =>
      buildToolbarSuggestions({
        search,
        commands,
        app,
        canvases,
        setView,
        viewItems,
        runCaptureIntent,
        runTerminalCommand,
      }),
    [search, commands, app, canvases, setView, viewItems, runCaptureIntent, runTerminalCommand],
  );

  const list = search.trim() ? suggestions : commandList;
  const selection = Math.max(0, Math.min(selIdx, list.length - 1));

  const runItem = useCallback(
    (item?: CommandItem) => {
      if (!item) return;
      item.action();
      rememberRecent(item);
      setPanelOpen(false);
      setExpanded(false);
    },
    [rememberRecent],
  );

  const handleKey = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (!list.length || event.nativeEvent.isComposing) return;

      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSelIdx((selection + 1) % list.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setSelIdx((selection - 1 + list.length) % list.length);
      } else if (event.key === "Enter") {
        event.preventDefault();
        runItem(list[selection]);
      }
    },
    [list, selection, runItem],
  );

  const timeStr = time.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return {
    t,
    rgb,
    terminal,
    motionRuntime,
    inputRef,
    islandRef,
    expanded,
    setExpanded,
    panelOpen,
    setPanelOpen,
    search,
    setSearch,
    selIdx: selection,
    setSelIdx,
    isSpotlight,
    isFullWidth,
    isBottom,
    reducedMotion,
    activeToolbarView,
    viewItems,
    pendingTasks,
    doneTasks,
    overdueReminders,
    timeStr,
    islandCompact,
    islandWidth,
    list,
    handleKey,
    runItem,
    togglePin,
    isPinned,
    pinnedCommands,
    recentCommands,
    setView: setView as SetView,
  };
}
