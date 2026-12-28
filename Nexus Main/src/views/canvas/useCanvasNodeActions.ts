import { useCallback } from "react";
import { cardDimensions, freeCardPosition } from "./cardSizing";
import type { MagicTemplatePayload } from "./CanvasMagicModal";
import type { CanvasNode, NodeType, Viewport } from "../../store/canvasStore";
import { useCanvas } from "../../store/canvasStore";
import { createMagicTemplateFromPayload } from "./magic/createMagicTemplate";
import {
  getCanvasMagicHubQuickAction,
  type CanvasMagicHubQuickActionId,
} from "@nexus/core/canvas/magicHubTemplates";
import { createCanvasStarterPack } from "./canvasStarterPack";

export const useCanvasNodeActions = ({
  addNode,
  visibleLayout,
  selectedNodeId,
  fitView,
  setSelectedNodeId,
  setShowMagicBuilder,
  setQuickAddPos,
  canvasSize,
  viewport,
}: {
  visibleLayout: CanvasNode[];
  addNode: (type: NodeType, x?: number, y?: number) => void;
  selectedNodeId: string | null;
  fitView: () => void;
  setSelectedNodeId: (id: string | null) => void;
  setShowMagicBuilder: (value: boolean) => void;
  setQuickAddPos: (value: { x: number; y: number } | null) => void;
  canvasSize: { w: number; h: number };
  viewport: Viewport;
}) => {
  const addWidgetNode = useCallback(
    (type: NodeType | "sticky", x?: number, y?: number) => {
      const state = useCanvas.getState();
      const vp = state.viewport;
      const index = state.getActiveCanvas()?.nodes.length;
      if (index == null) return;
      const centerX = (canvasSize.w * 0.5 - vp.panX) / vp.zoom;
      const centerY = (canvasSize.h * 0.5 - vp.panY) / vp.zoom;
      addNode(type === "sticky" ? "text" : type, x ?? centerX, y ?? centerY);
      const created = state.getActiveCanvas()?.nodes[index];
      if (!created) return;
      const size = cardDimensions(created);
      const origin = { x: x ?? centerX - size.width / 2, y: y ?? centerY - size.height / 2 };
      state.updateNode(created.id, {
        autoSize: true,
        ...(type === "sticky" ? { color: "#FFCC00", title: "Sticky Note" } : {}),
        ...freeCardPosition({ ...origin, ...size }, visibleLayout),
      });
      setSelectedNodeId(created.id);
    },
    [addNode, canvasSize, setSelectedNodeId, visibleLayout],
  );

  const spawnNode = useCallback(
    (
      type: NodeType,
      opts: {
        x: number;
        y: number;
        title?: string;
        patch?: Partial<CanvasNode>;
      },
    ) => {
      const state = useCanvas.getState();
      state.addNode(type, opts.x, opts.y);
      const active = state.getActiveCanvas();
      const created = active?.nodes[active.nodes.length - 1];
      if (!created) return null;
      const patch: Partial<CanvasNode> = { ...(opts.patch || {}) };
      if (opts.title) patch.title = opts.title;
      if (Object.keys(patch).length) state.updateNode(created.id, patch);
      return created.id;
    },
    [],
  );

  const connectNodes = useCallback((links: Array<[string | null, string | null]>) => {
    const state = useCanvas.getState();
    links.forEach(([from, to]) => {
      if (from && to) state.addConnection(from, to);
    });
  }, []);

  const createStarterPack = useCallback(
    (origin?: { x: number; y: number }) => {
      const state = useCanvas.getState();
      createCanvasStarterPack({
        origin,
        viewport,
        canvasSize,
        existingNodes: state.getActiveCanvas()?.nodes ?? [],
        spawnNode,
        connectNodes,
        addChecklistItem: state.addChecklistItem,
        setSelectedNodeId,
        fitView,
      });
    },
    [canvasSize, connectNodes, fitView, setSelectedNodeId, spawnNode, viewport],
  );

  const createMagicTemplate = useCallback(
    (payload: MagicTemplatePayload) => {
      createMagicTemplateFromPayload({
        payload,
        canvasSize,
        viewport,
        spawnNode,
        connectNodes,
        addChecklistItem: useCanvas.getState().addChecklistItem,
        fitView,
        setSelectedNodeId,
        setShowMagicBuilder,
        setQuickAddPos,
      });
    },
    [
      canvasSize,
      connectNodes,
      fitView,
      setQuickAddPos,
      setSelectedNodeId,
      setShowMagicBuilder,
      spawnNode,
      viewport,
    ],
  );

  const handleHubQuickAction = useCallback(
    (hubNode: CanvasNode, action: CanvasMagicHubQuickActionId) => {
      const state = useCanvas.getState();
      const target = getCanvasMagicHubQuickAction(action);
      if (!target) return;
      const nextX = hubNode.x + hubNode.width + 88;
      const nextY = hubNode.y + target.yOffset;
      state.addNode(target.nodeType as NodeType, nextX, nextY);
      const activeCanvas = state.getActiveCanvas();
      const created = activeCanvas?.nodes[activeCanvas.nodes.length - 1];
      if (!created) return;
      state.updateNode(created.id, {
        ...freeCardPosition({ x: nextX, y: nextY, ...cardDimensions({ ...created, content: target.content }) }, visibleLayout),
        title: target.title,
        color: target.color,
        content: target.content,
        status: target.status as any,
        priority: target.priority as any,
        progress: typeof target.progress === "number" ? target.progress : 0,
      });
      state.addConnection(hubNode.id, created.id);
      setSelectedNodeId(created.id);
    },
    [setSelectedNodeId, visibleLayout],
  );

  const duplicateSelectedNode = useCallback(() => {
    if (!selectedNodeId) return;
    const state = useCanvas.getState();
    const source = visibleLayout.find((node) => node.id === selectedNodeId);
    if (!source) return;

    const position = freeCardPosition({ ...source, x: source.x + source.width + 32 }, visibleLayout);
    state.addNode(source.type, position.x, position.y);
    const next = state.getActiveCanvas();
    const created = next?.nodes[next.nodes.length - 1];
    if (!created) return;

    const duplicateItems = source.items?.map((item, index) => ({
      ...item,
      id: `${item.id}-copy-${index}-${Date.now().toString(36)}`,
    }));
    state.updateNode(created.id, {
      title: `${source.title} · Kopie`,
      width: source.width,
      height: source.height,
      autoSize: source.autoSize,
      nodeScale: source.nodeScale,
      color: source.color,
      content: source.content,
      items: duplicateItems,
      codeLang: source.codeLang,
      status: source.status,
      priority: source.priority,
      progress: source.progress,
      dueDate: source.dueDate,
      owner: source.owner,
      tags: source.tags ? [...source.tags] : undefined,
      effort: source.effort,
      lane: source.lane,
      icon: source.icon,
      linkedCodeId: source.linkedCodeId,
      linkedNoteId: source.linkedNoteId,
      linkedReminderId: source.linkedReminderId,
      linkedTaskId: source.linkedTaskId,
    });
    setSelectedNodeId(created.id);
  }, [selectedNodeId, setSelectedNodeId, visibleLayout]);

  const autoLinkWikiRefs = useCallback(() => {
    const state = useCanvas.getState();
    const active = state.getActiveCanvas();
    if (!active) return;
    const byTitle = new globalThis.Map(
      active.nodes.map((node) => [node.title.trim().toLowerCase(), node.id] as const),
    );
    active.nodes.forEach((node) => {
      const content = node.content || "";
      const refs = Array.from(content.matchAll(/\[\[([^\]]+)\]\]/g)).map((m) =>
        m[1].trim().toLowerCase(),
      );
      refs.forEach((ref) => {
        const toId = byTitle.get(ref);
        if (toId && toId !== node.id) {
          state.addConnection(node.id, toId);
        }
      });
    });
  }, []);

  return {
    addWidgetNode,
    spawnNode,
    connectNodes,
    createStarterPack,
    createMagicTemplate,
    handleHubQuickAction,
    duplicateSelectedNode,
    autoLinkWikiRefs,
  };
};
