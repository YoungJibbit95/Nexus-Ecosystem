import React, {
  Suspense,
  lazy,
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
} from "react";
import {
  useCanvas,
  DEFAULT_NODE_SIZES,
  type Canvas,
  type CanvasNode,
  type CanvasNodeStatus,
} from "../store/canvasStore";
import { useTheme } from "../store/themeStore";
import { hexToRgb } from "../lib/utils";
import { shallow } from "zustand/shallow";
import type { MagicTemplateId } from "./canvas/CanvasMagicModal";
import {
  animateCanvasViewport,
  loadCanvasUiPreferences,
  saveCanvasUiPreferences,
  shouldRenderCanvasMiniMap,
} from "@nexus/core";
import { safeJsonParse } from "@nexus/core/settings";
import { MiniMap } from "./canvas/components/MiniMap";
import { useApp } from "../store/appStore";
import { fitCards } from "./canvas/cardSizing";
import { nodeNotes, nodeCodes, nodeTasks, nodeReminders } from "./canvas/nodeSources";
import { createCanvasVisibility } from "./canvas/canvasVisibility";
import { CanvasQuickAddMenu } from "./canvas/components/CanvasQuickAddMenu";
import { CanvasProjectPanel } from "./canvas/components/CanvasProjectPanel";
import { CanvasSidebar } from "./canvas/components/CanvasSidebar";
import { CanvasTopBar } from "./canvas/components/CanvasTopBar";
import { CanvasStage } from "./canvas/components/CanvasStage";
import { CanvasEmptyState } from "./canvas/components/CanvasEmptyState";
import { CanvasInspector } from "./canvas/components/CanvasInspector";
import {
  BOARD_LANES,
  CANVAS_NODE_OVERSCAN_MAX_PX,
  CANVAS_NODE_OVERSCAN_PX,
  QUICK_WIDGET_TYPES,
  WIDGET_TYPES,
} from "./canvas/constants";
import { parseDueDateTs } from "./canvas/layoutHelpers";
import {
  applyCanvasAutoLayout,
  buildCanvasLayoutGuides,
  type CanvasLayoutMode,
} from "./canvas/canvasAutoLayout";
import {
  createCanvasExportArtifacts,
  parseCanvasImportPayload,
  triggerTextDownload,
} from "./canvas/canvasExport";
import { buildMotionRuntime } from "../lib/motionEngine";
import { useCanvasPanAndWheel } from "./canvas/useCanvasPanAndWheel";
import { useCanvasKeyboardShortcuts } from "./canvas/useCanvasKeyboardShortcuts";
import { useCanvasNodeActions } from "./canvas/useCanvasNodeActions";
import { useEntityNavigationTarget } from '@nexus/core/planning/entityNavigation';
import { useActiveViewCommandScope } from '../app/ViewCommandScope';
import { ContextUsagePanel, ContextNavigationNotice } from './context/ContextRelations';
import { planningStore } from '../store/planningStore';

const CANVAS_UI_PREFS_KEY = "nexus-main-canvas-ui-v2";

const CanvasMagicModal = lazy(() =>
  import("./canvas/CanvasMagicModal").then((m) => ({ default: m.CanvasMagicModal })),
);
export function CanvasView({ setView }: { setView?: (view: string) => void } = {}) {
  const activeContextScope = useActiveViewCommandScope();
  const [contextFailure, setContextFailure] = useState('');
  const [contextFocus, setContextFocus] = useState(0), handledContextFocus = useRef(0);
  const contextTargetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeContextScope && contextFocus !== handledContextFocus.current && contextTargetRef.current) { handledContextFocus.current = contextFocus; contextTargetRef.current.focus({ preventScroll: true }); }
  }, [activeContextScope, contextFocus]);
  const t = useTheme();
  const rgb = hexToRgb(t.accent);
  const motion = useMemo(() => buildMotionRuntime(t), [t]);
  const {
    canvases,
    activeCanvasId,
    viewport,
    addCanvas,
    deleteCanvas,
    setActiveCanvas,
    renameCanvas,
    addNode,
    deleteConnection,
    setPan,
    addConnection,
    canvasHistory,
    undo,
    redo,
  } = useCanvas(
    (s) => ({
      canvases: s.canvases,
      activeCanvasId: s.activeCanvasId,
      viewport: s.viewport,
      addCanvas: s.addCanvas,
      deleteCanvas: s.deleteCanvas,
      setActiveCanvas: s.setActiveCanvas,
      renameCanvas: s.renameCanvas,
      addNode: s.addNode,
      deleteConnection: s.deleteConnection,
      setPan: s.setPan,
      addConnection: s.addConnection,
      canvasHistory: s.canvasHistory,
      undo: s.undo,
      redo: s.redo,
    }),
    shallow,
  );

  const storedCanvas = canvases.find(entry => entry.id === activeCanvasId);
  const sources = useApp(({ notes, tasks, reminders, codes }) => ({ notes, tasks, reminders, codes }), shallow);
  const sizeCards = useCallback((nodes: Canvas["nodes"], constrain: boolean) =>
    fitCards(nodes, node => {
      const preset = DEFAULT_NODE_SIZES[node.type];
      const legacyDefault = node.width === preset.w && node.height === preset.h && (node.nodeScale ?? 1) === 1;
      if (!(node.autoSize ?? legacyDefault)) return undefined;
      return {
        note: node.linkedNoteId ? nodeNotes(sources.notes, node.linkedNoteId).find(item => item.id === node.linkedNoteId) : undefined,
        task: node.linkedTaskId ? nodeTasks(sources.tasks, node.linkedTaskId).find(item => item.id === node.linkedTaskId) : undefined,
        code: node.linkedCodeId ? nodeCodes(sources.codes, node.linkedCodeId).find(item => item.id === node.linkedCodeId) : undefined,
        reminder: node.linkedReminderId ? nodeReminders(sources.reminders, node.linkedReminderId).find(item => item.id === node.linkedReminderId) : undefined,
      };
    }, constrain), [sources]);
  const canvas = useMemo(() => storedCanvas && ({ ...storedCanvas, nodes: sizeCards(storedCanvas.nodes, true) }),
    [storedCanvas, sizeCards]);
  const currentCanvas = useRef(canvas);
  React.useLayoutEffect(() => { currentCanvas.current = canvas; }, [canvas]);
  const activeHistory = activeCanvasId ? canvasHistory[activeCanvasId] : undefined;
  const undoDepth = activeHistory?.past.length ?? 0;
  const redoDepth = activeHistory?.future.length ?? 0;
  useEffect(() => {
    if (canvases.length === 0) return
    if (canvas) return
    setActiveCanvas(canvases[0].id)
  }, [canvas, canvases, setActiveCanvas]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const canvasImportInputRef = useRef<HTMLInputElement>(null);
  const canvasNoticeTimerRef = useRef<number | null>(null);
  const initialCanvasUiPrefsRef = useRef<ReturnType<typeof loadCanvasUiPreferences> | null>(null);
  if (!initialCanvasUiPrefsRef.current) {
    initialCanvasUiPrefsRef.current = loadCanvasUiPreferences(CANVAS_UI_PREFS_KEY, {
      showSidebar: false,
      showProjectPanel: false,
    });
  }
  const initialCanvasUiPrefs = initialCanvasUiPrefsRef.current;

  const [spaceHeld, setSpaceHeld] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);
  const [editCanvasName, setEditCanvasName] = useState(false);
  const [showCanvasList, setShowCanvasList] = useState(initialCanvasUiPrefs.showSidebar);
  const [gridMode, setGridMode] = useState<"dots" | "lines" | "none">(initialCanvasUiPrefs.gridMode);
  const [showMiniMap, setShowMiniMap] = useState(initialCanvasUiPrefs.showMiniMap);
  const [canvasSize, setCanvasSize] = useState({ w: 800, h: 600 });
  const [quickAddPos, setQuickAddPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [snapToGrid, setSnapToGrid] = useState(initialCanvasUiPrefs.snapToGrid);
  const [showMagicBuilder, setShowMagicBuilder] = useState(false);
  const [layoutMode, setLayoutMode] = useState<CanvasLayoutMode>(initialCanvasUiPrefs.layoutMode);
  const [showProjectPanel, setShowProjectPanel] = useState(initialCanvasUiPrefs.showProjectPanel);
  const [projectSearchFocusToken, setProjectSearchFocusToken] = useState(0);
  const [pmStatusFilter, setPmStatusFilter] = useState<
    "all" | CanvasNodeStatus
  >("all");
  const [focusNodeOnly, setFocusNodeOnly] = useState(false);
  const [canvasNotice, setCanvasNotice] = useState<string | null>(null);

  const cameraAnimationCancelRef = useRef<(() => void) | null>(null);

  const projectNodes = useMemo(() => {
    if (!canvas) return [] as CanvasNode[];
    return canvas.nodes.filter(
      (node) =>
        node.type === "project" ||
        node.type === "goal" ||
        node.type === "milestone" ||
        node.type === "decision" ||
        node.type === "risk" ||
        node.type === "task" ||
        node.type === "checklist",
    );
  }, [canvas]);

  const selectedNode = useMemo(
    () => canvas?.nodes.find((node) => node.id === selectedNodeId) ?? null,
    [canvas, selectedNodeId],
  );

  useEffect(() => {
    if (selectedNodeId && !canvas?.nodes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeId(null);
      setFocusNodeOnly(false);
    }
    if (connectingFrom && !canvas?.nodes.some((node) => node.id === connectingFrom)) {
      setConnectingFrom(null);
    }
  }, [canvas, connectingFrom, selectedNodeId]);

  const filteredProjectNodes = useMemo(() => {
    if (pmStatusFilter === "all") return projectNodes;
    return projectNodes.filter((node) => node.status === pmStatusFilter);
  }, [projectNodes, pmStatusFilter]);

  const timelineNodes = useMemo(
    () =>
      [...filteredProjectNodes]
        .filter((node) => !!node.dueDate)
        .sort((a, b) => parseDueDateTs(a.dueDate) - parseDueDateTs(b.dueDate))
        .slice(0, 8),
    [filteredProjectNodes],
  );

  const focusNodeIds = useMemo(() => {
    if (!canvas || !focusNodeOnly || !selectedNodeId) return null;
    const linked = new Set<string>([selectedNodeId]);
    canvas.connections.forEach((conn) => {
      if (conn.fromId === selectedNodeId) linked.add(conn.toId);
      if (conn.toId === selectedNodeId) linked.add(conn.fromId);
    });
    return linked;
  }, [canvas, focusNodeOnly, selectedNodeId]);

  const visibleBounds = useMemo(() => {
    const zoom = Math.max(0.0001, viewport.zoom);
    const overscan = Math.min(
      CANVAS_NODE_OVERSCAN_MAX_PX,
      Math.max(CANVAS_NODE_OVERSCAN_PX, 560 / Math.max(0.2, zoom)),
    );
    const worldLeft = -viewport.panX / zoom;
    const worldTop = -viewport.panY / zoom;
    const worldRight = worldLeft + canvasSize.w / zoom;
    const worldBottom = worldTop + canvasSize.h / zoom;
    return {
      left: worldLeft - overscan,
      top: worldTop - overscan,
      right: worldRight + overscan,
      bottom: worldBottom + overscan,
    };
  }, [viewport.panX, viewport.panY, viewport.zoom, canvasSize.w, canvasSize.h]);

  const queryVisibility = useMemo(
    () => createCanvasVisibility(canvas?.nodes ?? [], canvas?.connections ?? [], focusNodeIds),
    [canvas?.nodes, canvas?.connections, focusNodeIds],
  );
  const { visibleNodes, visibleNodeById, visibleConnections } = useMemo(
    () => queryVisibility(visibleBounds), [queryVisibility, visibleBounds],
  );

  const cameraTarget = useRef<typeof viewport | null>(null);
  const stopCamera = useCallback(() => {
    cameraAnimationCancelRef.current?.();
    cameraAnimationCancelRef.current = null;
    cameraTarget.current = null;
  }, []);
  useEffect(() => stopCamera, [activeCanvasId, stopCamera]);

  const focusInspectorTitle = useCallback(() => {
    const field = canvasRef.current?.closest(".nx-canvas-workspace")
      ?.querySelector<HTMLInputElement>('.nx-canvas-inspector input[aria-label="Titel"]');
    if (!field) return;
    field.focus({ preventScroll: true });
    field.select();
    field.closest(".nx-canvas-inspector-body")?.scrollTo(0, 0);
  }, []);
  const requestedTitle = useRef<string | null>(null);
  const editNode = useCallback((id: string) => {
    // Re-select immediately for another click on the same card. For a new
    // inspector, focus during commit, before the next keystroke can arrive.
    const current = canvasRef.current?.closest(".nx-canvas-workspace")?.querySelector(".nx-canvas-inspector");
    if (current?.getAttribute("data-node-id") === id) {
      focusInspectorTitle();
      return;
    }
    requestedTitle.current = id;
    setShowProjectPanel(false);
    setSelectedNodeId(id);
  }, [focusInspectorTitle]);

  const runViewportTransition = useCallback(
    (
      nextViewport: { panX: number; panY: number; zoom: number },
      opts?: { durationMs?: number },
    ) => {
      stopCamera();
      cameraTarget.current = nextViewport;
      const from = useCanvas.getState().viewport;
      const cancel = animateCanvasViewport({
        from,
        to: nextViewport,
        onUpdate: (vp) => {
          if (vp === nextViewport) cameraTarget.current = null;
          useCanvas.setState({ viewport: vp });
        },
        durationMs: opts?.durationMs ?? 280,
        reducedMotion: motion.reduced || window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
      cameraAnimationCancelRef.current = cancel;
    },
    [motion.reduced, stopCamera],
  );

  const resetViewport = useCallback(() => {
    runViewportTransition({ zoom: 1, panX: 0, panY: 0 });
  }, [runViewportTransition]);

  const {
    panning,
    wheelPanning,
    zoomAtPoint,
    handleCanvasMouseDown,
    handleWheel,
  } = useCanvasPanAndWheel({
    cameraTarget, stopCamera, runViewportTransition, quickMs: motion.quickMs,
    canvasRef,
    canvasSize,
    viewport,
    spaceHeld,
    setPan,
    setSelectedNodeId,
    setConnectingFrom,
    setQuickAddPos,
  });

  const reduceNodeEffects =
    (canvas?.nodes.length ?? 0) > 70 || viewport.zoom < 0.35;
  const reduceConnectionEffects =
    reduceNodeEffects ||
    panning ||
    wheelPanning ||
    (canvas?.connections.length ?? 0) > 140;
  const miniMapNodes =
    canvas && canvas.nodes.length > 320 ? visibleNodes : canvas?.nodes ?? [];
  const shouldShowMiniMap = shouldRenderCanvasMiniMap({
    userPreference: showMiniMap,
    width: canvasSize.w,
    height: canvasSize.h,
    nodeCount: miniMapNodes.length,
  });
  // The inspector changes the stage size. Gating on that measurement can
  // repeatedly mount and unmount the inspector near a size threshold.
  const shouldShowInspector = Boolean(selectedNode) && !showProjectPanel;
  React.useLayoutEffect(() => {
    if (!shouldShowInspector || requestedTitle.current !== selectedNodeId) return;
    requestedTitle.current = null;
    focusInspectorTitle();
  }, [selectedNodeId, shouldShowInspector, focusInspectorTitle]);

  const hasCanvas = Boolean(canvas);
  // Track the real drawing area even if the first canvas is created after mount.
  useEffect(() => {
    if (!canvasRef.current) return;
    const obs = new ResizeObserver((entries) => {
      const rect = entries[entries.length - 1]?.contentRect;
      // A hidden pane has no usable viewport. Keep its last culling window
      // so returning to the canvas doesn't recreate all the same cards.
      if (!rect?.width || !rect.height) return;
      const { width: w, height: h } = rect;
      setCanvasSize(previous => previous.w === w && previous.h === h ? previous : { w, h });
    });
    obs.observe(canvasRef.current);
    return () => obs.disconnect();
  }, [hasCanvas]);

  useEffect(() => {
    saveCanvasUiPreferences(CANVAS_UI_PREFS_KEY, {
      version: 1,
      gridMode,
      showMiniMap,
      snapToGrid,
      layoutMode,
      showSidebar: showCanvasList,
      showProjectPanel,
    });
  }, [gridMode, layoutMode, showCanvasList, showMiniMap, showProjectPanel, snapToGrid]);

  useEffect(() => {
    if (!showCanvasList || typeof window === "undefined") return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (!window.matchMedia("(max-width: 760px)").matches) return;
      setShowCanvasList(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [showCanvasList]);

  const resolveFitViewport = useCallback(
    (targetCanvas: Canvas | null | undefined = currentCanvas.current) => {
      if (!targetCanvas || targetCanvas.nodes.length === 0) return null;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const n of targetCanvas.nodes) {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
      }
      const pad = 60;
      const zoom = Math.max(0.15, Math.min(
        (canvasSize.w - pad * 2) / Math.max(100, maxX - minX),
        (canvasSize.h - pad * 2) / Math.max(100, maxY - minY),
        1.5,
      ));
      const centerX = (minX + maxX) * 0.5;
      const centerY = (minY + maxY) * 0.5;
      return {
        zoom,
        panX: canvasSize.w * 0.5 - centerX * zoom,
        panY: canvasSize.h * 0.5 - centerY * zoom,
      };
    },
    [canvas, canvasSize.h, canvasSize.w],
  );

  const resolveFocusViewport = useCallback(
    (nodeId: string) => {
      const target = canvas?.nodes.find((node) => node.id === nodeId);
      if (!target) return null;
      const nextZoom = Math.max(0.15, Math.min(
        1.35, Math.max(1, viewport.zoom),
        (canvasSize.w - 40) / Math.max(1, target.width),
        (canvasSize.h - 40) / Math.max(1, target.height),
      ));
      return {
        zoom: nextZoom,
        panX: canvasSize.w * 0.5 - (target.x + target.width * 0.5) * nextZoom,
        panY: canvasSize.h * 0.5 - (target.y + target.height * 0.5) * nextZoom,
      };
    },
    [canvas, canvasSize.h, canvasSize.w, viewport.zoom],
  );

  useEffect(
    () => () => {
      cameraAnimationCancelRef.current?.();
      cameraAnimationCancelRef.current = null;
      if (canvasNoticeTimerRef.current) {
        window.clearTimeout(canvasNoticeTimerRef.current);
        canvasNoticeTimerRef.current = null;
      }
    },
    [],
  );

  const openQuickAddMenuFromToolbar = useCallback(() => {
    setQuickAddPos((current) => {
      if (current) return null;
      const rect = canvasRef.current?.getBoundingClientRect();
      const viewportWidth = rect?.width ?? canvasSize.w;
      const viewportHeight = rect?.height ?? canvasSize.h;
      return {
        x: Math.max(24, viewportWidth * 0.5),
        y: Math.max(72, Math.min(viewportHeight * 0.24, 172)),
      };
    });
  }, [canvasSize.h, canvasSize.w]);

  const showCanvasNotice = useCallback((message: string) => {
    setCanvasNotice(message);
    if (canvasNoticeTimerRef.current) window.clearTimeout(canvasNoticeTimerRef.current);
    canvasNoticeTimerRef.current = window.setTimeout(() => {
      setCanvasNotice(null);
      canvasNoticeTimerRef.current = null;
    }, 3600);
  }, []);

  const openCanvasImport = useCallback(() => {
    canvasImportInputRef.current?.click();
  }, []);

  const safeCreateCanvas = useCallback(() => {
    try {
      addCanvas();
      requestAnimationFrame(() => {
        const active = useCanvas.getState().activeCanvasId;
        if (!active) {
          const first = useCanvas.getState().canvases[0];
          if (first) useCanvas.getState().setActiveCanvas(first.id);
        }
      });
    } catch (error) {
      console.error("[Canvas] create canvas failed", error);
      showCanvasNotice("Canvas konnte nicht erstellt werden.");
    }
  }, [addCanvas, showCanvasNotice]);

  const setZoomCentered = useCallback((amount: number, kind: "absolute" | "step" = "absolute") => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    zoomAtPoint(rect.left + rect.width / 2, rect.top + rect.height / 2, amount, kind);
  }, [zoomAtPoint]);

  const handleStartConnect = useCallback(
    (nodeId: string) => setConnectingFrom(nodeId),
    [],
  );
  const handleEndConnect = useCallback(
    (nodeId: string) => {
      if (connectingFrom && connectingFrom !== nodeId)
        addConnection(connectingFrom, nodeId);
      setConnectingFrom(null);
    },
    [connectingFrom, addConnection],
  );

  // Fit view to all nodes
  const fitView = useCallback(() => {
    const target = resolveFitViewport();
    if (!target) {
      resetViewport();
      return;
    }
    runViewportTransition(target, { durationMs: 320 });
  }, [resetViewport, resolveFitViewport, runViewportTransition]);

  const focusNode = useCallback(
    (nodeId: string) => {
      const target = resolveFocusViewport(nodeId);
      if (!target) return;
      runViewportTransition(target, { durationMs: 280 });
    },
    [resolveFocusViewport, runViewportTransition],
  );
  // Follow a focused node through stage/inspector resizes without undoing a manual pan.
  const previousStage = useRef(canvasSize);
  React.useLayoutEffect(() => {
    const before = previousStage.current;
    previousStage.current = canvasSize;
    if (!selectedNode || !shouldShowInspector || panning || wheelPanning ||
        !before.w || !before.h || !canvasSize.w || !canvasSize.h ||
        (before.w === canvasSize.w && before.h === canvasSize.h)) return;
    const { panX, panY, zoom } = useCanvas.getState().viewport;
    const x = panX + (selectedNode.x + selectedNode.width / 2) * zoom;
    const y = panY + (selectedNode.y + selectedNode.height / 2) * zoom;
    if (x < 0 || y < 0 || x > before.w || y > before.h) return;
    const centered = Math.abs(x - before.w / 2) < 2 && Math.abs(y - before.h / 2) < 2;
    if (!centered && x < canvasSize.w && y < canvasSize.h) return;
    const target = resolveFocusViewport(selectedNode.id);
    if (!target) return;
    stopCamera();
    useCanvas.setState({ viewport: target });
  }, [canvasSize, selectedNode, shouldShowInspector, panning, wheelPanning, resolveFocusViewport]);

  const nodeNavigationMessage = useEntityNavigationTarget('main', 'canvas-node', useCallback(ref => {
    if (ref.kind !== 'canvas-node') return false;
    const state = useCanvas.getState(), targets = state.canvases.filter(item => item.id === ref.canvasId), targetCanvas = targets[0];
    if (targets.length !== 1 || targetCanvas.nodes.filter(node => node.id === ref.id).length !== 1) { setContextFailure('Der Canvas-Knoten fehlt oder ist nicht eindeutig. Die Referenz bleibt erhalten.'); return true; }
    if (state.activeCanvasId !== ref.canvasId || canvas?.id !== ref.canvasId) { state.setActiveCanvas(ref.canvasId); return false; }
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height || Math.abs(bounds.width - canvasSize.w) > 1 || Math.abs(bounds.height - canvasSize.h) > 1) return false;
    if (selectedNodeId !== ref.id || showProjectPanel) {
      setSelectedNodeId(ref.id);
      setPmStatusFilter('all');
      setShowProjectPanel(false);
      return false;
    }
    setContextFailure(''); focusNode(ref.id); setContextFocus(value => value + 1); return true;
  }, [canvas?.id, canvasSize.w, canvasSize.h, selectedNodeId, showProjectPanel, focusNode]), activeContextScope);
  const canvasNavigationMessage = useEntityNavigationTarget('main', 'canvas', useCallback(ref => {
    const state = useCanvas.getState(), targets = state.canvases.filter(item => item.id === ref.id);
    if (targets.length !== 1) { setContextFailure('Dieses Canvas ist nicht mehr eindeutig verfügbar.'); return true; }
    if (state.activeCanvasId !== ref.id || canvas?.id !== ref.id) { state.setActiveCanvas(ref.id); return false; }
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height || Math.abs(bounds.width - canvasSize.w) > 1 || Math.abs(bounds.height - canvasSize.h) > 1) return false;
    if (selectedNodeId !== null || !showProjectPanel) { setSelectedNodeId(null); setShowProjectPanel(true); return false; }
    setContextFailure(''); fitView(); setContextFocus(value => value + 1); return true;
  }, [canvas?.id, canvasSize.w, canvasSize.h, selectedNodeId, showProjectPanel, fitView]), activeContextScope);

  const zoomFromCenterBy = useCallback((delta: number) => {
    setZoomCentered(delta, "step");
  }, [setZoomCentered]);

  const exportCanvas = useCallback(() => {
    if (!canvas) return;
    const exportFiles = createCanvasExportArtifacts(canvas, viewport);
    triggerTextDownload(
      exportFiles.jsonFilename,
      exportFiles.jsonContent,
      "application/json;charset=utf-8",
    );
    triggerTextDownload(
      exportFiles.markdownFilename,
      exportFiles.markdownContent,
      "text/markdown;charset=utf-8",
    );
    showCanvasNotice("Canvas als JSON und Markdown exportiert.");
  }, [canvas, showCanvasNotice, viewport]);

  const importCanvasFile = useCallback(
    (file: File | null | undefined) => {
      if (!file) return;
      if (!file.name.toLowerCase().endsWith(".json")) {
        showCanvasNotice("Bitte eine Canvas-JSON-Datei waehlen.");
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        showCanvasNotice("Canvas Import ist zu gross fuer den direkten Restore.");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const parsed = safeJsonParse<unknown>(String(reader.result || ""), null);
        if (!parsed) {
          showCanvasNotice("Canvas JSON konnte nicht gelesen werden.");
          return;
        }
        const result = parseCanvasImportPayload(parsed);
        if (result.ok === false) {
          showCanvasNotice(result.message);
          return;
        }
        const nextViewport = result.viewport ?? resolveFitViewport(result.canvas) ?? {
          panX: 0,
          panY: 0,
          zoom: 1,
        };
        useCanvas.setState((state) => {
          const { [result.canvas.id]: _staleHistory, ...canvasHistory } = state.canvasHistory;
          return {
            canvases: [result.canvas, ...state.canvases.filter((entry) => entry.id !== result.canvas.id)],
            activeCanvasId: result.canvas.id,
            viewport: nextViewport,
            canvasHistory,
          };
        });
        setSelectedNodeId(result.canvas.nodes[0]?.id ?? null);
        setQuickAddPos(null);
        showCanvasNotice(
          result.warnings.length
            ? `Canvas importiert (${result.warnings.length} Hinweise bereinigt).`
            : "Canvas importiert.",
        );
      };
      reader.onerror = () => showCanvasNotice("Canvas Import wurde abgebrochen.");
      reader.readAsText(file);
    },
    [resolveFitViewport, showCanvasNotice],
  );

  const {
    addWidgetNode,
    createStarterPack,
    createMagicTemplate,
    handleHubQuickAction,
    duplicateSelectedNode,
    autoLinkWikiRefs,
  } = useCanvasNodeActions({
    addNode,
    visibleLayout: canvas?.nodes ?? [],
    selectedNodeId,
    fitView,
    setSelectedNodeId: editNode,
    setShowMagicBuilder,
    setQuickAddPos,
    canvasSize,
    viewport,
  });

  const createTextNodeAtCenter = useCallback(() => {
    const run = () => {
      const state = useCanvas.getState();
      const vp = state.viewport;
      const zoom = Math.max(0.15, vp.zoom);
      const x = Math.round((-vp.panX + canvasSize.w * 0.5) / zoom);
      const y = Math.round((-vp.panY + canvasSize.h * 0.42) / zoom);
      addWidgetNode("text", x, y);
      const active = useCanvas.getState().getActiveCanvas();
      const created = active?.nodes[active.nodes.length - 1];
      if (created) setSelectedNodeId(created.id);
      setQuickAddPos(null);
      showCanvasNotice("Text-Node erstellt.");
    };
    if (!useCanvas.getState().getActiveCanvas()) {
      addCanvas("Neues Canvas");
      requestAnimationFrame(run);
      return;
    }
    run();
  }, [addCanvas, addWidgetNode, canvasSize.h, canvasSize.w, showCanvasNotice]);

  const createStarterTemplateAtCenter = useCallback(() => {
    const run = () => {
      createMagicTemplate({
        template: "mindmap",
        title: "Canvas Starter",
        includeNotes: true,
        includeTasks: true,
      });
      setQuickAddPos(null);
      showCanvasNotice("Starter-Template eingefuegt.");
    };
    if (!useCanvas.getState().getActiveCanvas()) {
      addCanvas("Canvas Starter");
      requestAnimationFrame(run);
      return;
    }
    run();
  }, [addCanvas, createMagicTemplate, showCanvasNotice]);
  const applyAutoLayout = useCallback(
    (mode: CanvasLayoutMode, opts?: { fitView?: boolean }) => {
      const state = useCanvas.getState();
      const active = state.getActiveCanvas();
      if (!active || active.nodes.length === 0) return;

      if (active.nodes.length === 1) {
        if (opts?.fitView !== false) requestAnimationFrame(() => fitView());
        return;
      }

      const positions = new globalThis.Map<string, { x: number; y: number }>();
      applyCanvasAutoLayout({
        mode,
        nodes: sizeCards(active.nodes, false),
        moveNode: (id, x, y) => { positions.set(id, { x, y }); },
      });
      state.applyLayout(positions);
      if (opts?.fitView !== false) requestAnimationFrame(() => fitView());
    },
    [fitView, sizeCards],
  );

  const openProjectSearch = useCallback(() => {
    setShowProjectPanel(true);
    setProjectSearchFocusToken((value) => value + 1);
  }, []);

  useCanvasKeyboardShortcuts({
    selectedNodeId,
    setSpaceHeld,
    setConnectingFrom,
    setSelectedNodeId,
    setQuickAddPos,
    setShowMagicBuilder,
    setShowProjectPanel,
    setGridMode,
    setLayoutMode,
    applyAutoLayout,
    openProjectSearch,
    resetViewport,
    fitView,
    focusNode,
    zoomFromCenterBy,
    deleteSelectedNode: (nodeId) => useCanvas.getState().deleteNode(nodeId),
    undo,
    redo,
  });

  const layoutGuides = useMemo(
    () =>
      buildCanvasLayoutGuides({
        nodes: canvas?.nodes ?? [],
        layoutMode,
      }),
    [canvas?.nodes, layoutMode],
  );

  useEffect(() => {
    const onCanvasCommand = (event: Event) => {
      const detail = (event as CustomEvent<any>).detail || {};

      if (detail.action === "focus") {
        fitView();
        return;
      }

      if (detail.action === "layout") {
        const mode = detail.mode as "mindmap" | "timeline" | "board";
        if (mode === "mindmap" || mode === "timeline" || mode === "board") {
          setLayoutMode(mode);
          applyAutoLayout(mode);
        }
        return;
      }

      if (detail.action === "template") {
        const template = detail.template as MagicTemplateId;
        if (!template) return;
        createMagicTemplate({
          template,
          title: detail.title || "Terminal Template",
          includeNotes: detail.includeNotes !== false,
          includeTasks: detail.includeTasks !== false,
        });
      }
    };
    window.addEventListener(
      "nx-canvas-command",
      onCanvasCommand as EventListener,
    );
    return () =>
      window.removeEventListener(
        "nx-canvas-command",
        onCanvasCommand as EventListener,
      );
  }, [createMagicTemplate, applyAutoLayout, fitView]);

  const renderCanvasImportInput = () => (
    <input
      ref={canvasImportInputRef}
      type="file"
      accept="application/json,.json"
      hidden
      onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        importCanvasFile(file);
      }}
    />
  );

  const renderCanvasNotice = () => <><ContextNavigationNotice message={nodeNavigationMessage || canvasNavigationMessage || contextFailure} />{
    canvasNotice ? (
      <div
        className="nx-canvas-notice"
        style={{
          position: "absolute",
          right: 16,
          bottom: 16,
          zIndex: 420,
          maxWidth: 340,
          padding: "9px 12px",
          borderRadius: 10,
          border: `1px solid rgba(${rgb},0.28)`,
          background: t.mode === "dark" ? "rgba(12,14,24,0.92)" : "rgba(255,255,255,0.92)",
          color: "inherit",
          fontSize: 12,
          fontWeight: 700,
          boxShadow: "0 10px 32px rgba(0,0,0,0.22)",
          backdropFilter: "blur(18px)",
          pointerEvents: "none",
          ["--nx-canvas-notice-rgb" as any]: rgb,
        }}
      >
        {canvasNotice}
      </div>
    ) : null}</>;
  // Empty state
  if (canvases.length === 0) {
    return (
      <div
        className="nx-canvas-v6 nx-release-view"
        style={{
          width: "100%",
          height: "100%",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <CanvasEmptyState
          accent={t.accent}
          accent2={t.accent2}
          rgb={rgb}
          onCreateText={createTextNodeAtCenter}
          onUseTemplate={createStarterTemplateAtCenter}
          onImportRestore={openCanvasImport}
        />
        {renderCanvasImportInput()}
        {renderCanvasNotice()}
      </div>
    );
  }

  return (
    <div
      className="nx-canvas-v6 nx-release-view"
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        overflow: "hidden",
      }}
    >
      {showCanvasList ? (
        <button
          type="button"
          className="nx-canvas-sidebar-scrim"
          aria-label="Canvas Library schliessen"
          tabIndex={-1}
          onClick={() => setShowCanvasList(false)}
        />
      ) : null}
      <CanvasSidebar
        visible={showCanvasList}
        mode={t.mode}
        accent={t.accent}
        rgb={rgb}
        canvases={canvases}
        activeCanvasId={activeCanvasId}
        addCanvas={safeCreateCanvas}
        setActiveCanvas={setActiveCanvas}
        deleteCanvas={deleteCanvas}
        onClose={() => setShowCanvasList(false)}
      />

      {/* ── Main Canvas ── */}
      <div
        className="nx-canvas-main"
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <CanvasTopBar
          mode={t.mode}
          accent={t.accent}
          rgb={rgb}
          canvas={canvas}
          showCanvasList={showCanvasList}
          setShowCanvasList={setShowCanvasList}
          editCanvasName={editCanvasName}
          setEditCanvasName={setEditCanvasName}
          renameCanvas={renameCanvas}
          quickWidgetTypes={QUICK_WIDGET_TYPES}
          widgets={WIDGET_TYPES}
          addWidgetNode={addWidgetNode}
          onOpenQuickAddMenu={openQuickAddMenuFromToolbar}
          createStarterPack={() => createStarterPack()}
          openProjectSearch={openProjectSearch}
          showProjectPanel={showProjectPanel}
          setShowProjectPanel={setShowProjectPanel}
          autoLinkWikiRefs={autoLinkWikiRefs}
          duplicateSelectedNode={duplicateSelectedNode}
          selectedNodeId={selectedNodeId}
          showMagicBuilder={showMagicBuilder}
          setShowMagicBuilder={setShowMagicBuilder}
          gridMode={gridMode}
          setGridMode={setGridMode}
          showMiniMap={showMiniMap}
          setShowMiniMap={setShowMiniMap}
          snapToGrid={snapToGrid}
          setSnapToGrid={setSnapToGrid}
          layoutMode={layoutMode}
          setLayoutMode={setLayoutMode}
          applyAutoLayout={applyAutoLayout}
          autoArrangeByStatus={() => { setLayoutMode("board"); applyAutoLayout("board"); }}
          fitView={fitView}
          onFocusSelection={() =>
            selectedNodeId ? focusNode(selectedNodeId) : fitView()
          }
          viewportZoom={viewport.zoom}
          setZoomCentered={setZoomCentered}
          resetViewport={resetViewport}
          exportCanvas={exportCanvas}
          quickAddOpen={Boolean(quickAddPos)}
          undo={undo}
          redo={redo}
          undoDepth={undoDepth}
          redoDepth={redoDepth}
        />

        <div className="nx-canvas-workspace">
          <div className="nx-canvas-plane">
            <CanvasStage
              canvasRef={canvasRef}
              mode={t.mode}
              accent={t.accent}
              accent2={t.accent2}
              rgb={rgb}
              connectingFrom={connectingFrom}
              setConnectingFrom={setConnectingFrom}
              spaceHeld={spaceHeld}
              panning={panning}
              wheelPanning={wheelPanning}
              gridMode={gridMode}
              viewport={viewport}
              onCanvasMouseDown={handleCanvasMouseDown}
              onCanvasWheel={handleWheel}
              setQuickAddPos={setQuickAddPos}
              layoutGuides={layoutGuides}
              reduceConnectionEffects={reduceConnectionEffects}
              visibleConnections={visibleConnections}
              visibleNodeById={visibleNodeById}
              deleteConnection={deleteConnection}
              visibleNodes={visibleNodes}
              selectedNodeId={selectedNodeId}
              onEditNode={editNode}
              motion={motion}
              handleStartConnect={handleStartConnect}
              handleEndConnect={handleEndConnect}
              onHubQuickAction={handleHubQuickAction}
              snapToGrid={snapToGrid}
              reduceNodeEffects={reduceNodeEffects}
            />

            {canvas && canvas.nodes.length === 0 && (
              <div
                className="nx-canvas-empty-overlay"
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 120,
                  pointerEvents: "none",
                }}
              >
                <CanvasEmptyState
                  accent={t.accent}
                  accent2={t.accent2}
                  rgb={rgb}
                  onCreateText={createTextNodeAtCenter}
                  onUseTemplate={createStarterTemplateAtCenter}
                  onImportRestore={openCanvasImport}
                />
              </div>
            )}
            {renderCanvasImportInput()}
            {renderCanvasNotice()}
              <CanvasQuickAddMenu
                quickAddPos={quickAddPos}
                canvasSize={canvasSize}
                viewport={viewport}
                widgets={WIDGET_TYPES}
                rgb={rgb}
                accent={t.accent}
                mode={t.mode}
                addWidgetNode={addWidgetNode}
                setQuickAddPos={setQuickAddPos}
                createStarterPack={createStarterPack}
                createMagicTemplate={createMagicTemplate}
              />
              <CanvasProjectPanel
                relatedWork={canvas ? <div ref={contextTargetRef} tabIndex={-1} aria-label={`Kontext: ${selectedNode?.title || canvas.name}`}><ContextUsagePanel target={selectedNode ? { kind: 'canvas-node', canvasId: canvas.id, id: selectedNode.id } : { kind: 'canvas', id: canvas.id }} navigate={setView} /></div> : null}
                open={showProjectPanel}
                canvas={canvas}
                accent={t.accent}
                rgb={rgb}
                mode={t.mode}
                projectNodes={projectNodes}
                selectedNode={selectedNode}
                focusNodeOnly={focusNodeOnly}
                onToggleFocusOnly={() => setFocusNodeOnly((s) => !s)}
                onClose={() => setShowProjectPanel(false)}
                lanes={BOARD_LANES}
                pmStatusFilter={pmStatusFilter}
                setPmStatusFilter={setPmStatusFilter}
                timelineNodes={timelineNodes}
                setSelectedNodeId={setSelectedNodeId}
                focusNode={focusNode}
                searchFocusToken={projectSearchFocusToken}
              />

              {/* Mini-map */}
              {shouldShowMiniMap && (
                <MiniMap
                  nodes={miniMapNodes}
                  viewport={viewport}
                  canvasW={canvasSize.w}
                  canvasH={canvasSize.h}
                />
              )}

          </div>
          <CanvasInspector
            navigate={setView}
            key={selectedNode?.id}
            relatedWork={canvas && selectedNode ? <div ref={contextTargetRef} tabIndex={-1} aria-label={`Kontext: ${selectedNode.title}`}><ContextUsagePanel target={{ kind: 'canvas-node', canvasId: canvas.id, id: selectedNode.id }} navigate={setView} /></div> : null}
            onPromoteNode={async () => {
              if (!canvas || !selectedNode) return;
              try { const result = await planningStore.promoteEntity({ kind: 'canvas-node', canvasId: canvas.id, id: selectedNode.id }); showCanvasNotice(result.ok === true ? `Aufgabe dauerhaft bestätigt: ${result.ids.join(', ')}.` : result.message); }
              catch (error) { showCanvasNotice(String(error instanceof Error ? error.message : error)); }
            }}
            node={shouldShowInspector ? selectedNode : null}
            mode={t.mode}
            accent={t.accent}
            rgb={rgb}
            onUpdateNode={(patch) => {
              if (!selectedNode) return;
              useCanvas.getState().updateNode(selectedNode.id, patch);
            }}
            onMoveNode={(x, y) => {
              if (!selectedNode) return;
              useCanvas.getState().moveNode(selectedNode.id, x, y);
            }}
            onResizeNode={(width, height) => {
              if (!selectedNode) return;
              useCanvas.getState().resizeNode(selectedNode.id, width, height);
            }}
            onDuplicateNode={duplicateSelectedNode}
            onDeleteNode={() => {
              if (!selectedNode) return;
              useCanvas.getState().deleteNode(selectedNode.id);
              setSelectedNodeId(null);
            }}
            onFocusNode={() => {
              if (selectedNode) focusNode(selectedNode.id);
            }}
            onClose={() => setSelectedNodeId(null)}
          />
        </div>
        </div>
      {showMagicBuilder && (
        <Suspense fallback={null}>
          <CanvasMagicModal
            open={showMagicBuilder}
            onClose={() => setShowMagicBuilder(false)}
            onCreate={createMagicTemplate}
          />
        </Suspense>
      )}
    </div>
  );
}
