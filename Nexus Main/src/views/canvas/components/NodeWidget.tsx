import React, { useMemo, useState } from "react";
import { Bell, CheckSquare, Edit3, FileText, Flag, Link, Type } from "lucide-react";
import { shallow } from "zustand/shallow";
import { CANVAS_MAGIC_HUB_QUICK_ACTIONS, type CanvasMagicHubQuickActionId } from "@nexus/core/canvas/magicHubTemplates";
import { Glass } from "../../../components/Glass";
import { useCanvas, type CanvasNode } from "../../../store/canvasStore";
import { useTheme } from "../../../store/themeStore";
import { useApp } from "../../../store/appStore";
import { hexToRgb } from "../../../lib/utils";
import { WIDGET_TYPES } from "../constants";
import type { CanvasDetail } from "../canvasZoom";
import { nodeNotes, nodeTasks, nodeCodes, nodeReminders } from "../nodeSources";
import { NodeContent, describeNode } from "./nodeWidget/renderNodeWidgetContent";
import { NodeConnectionPort } from "./nodeWidget/NodeConnectionPort";
import { useNodeWidgetTransforms } from "./nodeWidget/useNodeWidgetTransforms";
import "./nodeWidget/NodeCard.css";

const HUB_ACTION_ICONS = { note: FileText, task: CheckSquare, decision: Flag, risk: Bell } as const;

export const NodeWidget = React.memo(function NodeWidget({
  node, detail, isSelected, onEdit, onStartConnect, onEndConnect, connectingFrom,
  snapToGrid, reduceEffects, onHubQuickAction,
}: {
  node: CanvasNode;
  detail: CanvasDetail;
  isSelected: boolean;
  onEdit: (id: string) => void;
  onStartConnect: (id: string) => void;
  onEndConnect: (id: string) => void;
  connectingFrom: string | null;
  snapToGrid?: boolean;
  reduceEffects?: boolean;
  onHubQuickAction?: (node: CanvasNode, action: CanvasMagicHubQuickActionId) => void;
}) {
  const t = useTheme();
  const source = useApp(s => ({
    note: node.type === "note" && node.linkedNoteId ? nodeNotes(s.notes, node.linkedNoteId).find(item => item.id === node.linkedNoteId) : undefined,
    task: node.type === "task" && node.linkedTaskId ? nodeTasks(s.tasks, node.linkedTaskId).find(item => item.id === node.linkedTaskId) : undefined,
    reminder: node.type === "reminder" && node.linkedReminderId ? nodeReminders(s.reminders, node.linkedReminderId).find(item => item.id === node.linkedReminderId) : undefined,
    code: node.type === "codefile" && node.linkedCodeId ? nodeCodes(s.codes, node.linkedCodeId).find(item => item.id === node.linkedCodeId) : undefined,
  }), shallow);
  const preset = WIDGET_TYPES.find(entry => entry.type === node.type);
  const Icon = preset?.icon || Type;
  const accent = node.color || preset?.accent || t.accent;
  const sticky = node.type === "text" && node.color === "#FFCC00";
  const { title, subtitle, summary } = useMemo(() => describeNode(node, source), [node, source]);
  const hub = node.tags?.some(tag => tag === "magic-hub" || tag.startsWith("preset:"));
  const [hovered, setHovered] = useState(false);
  const { moveNode, resizeNode, updateNode } = useCanvas.getState();
  const {
    dragging, resizing, scalingNode, dragPreview, resizePreview, scalePreview,
    handleDragStart, handleResizeStart, handleScaleResizeStart, moved,
  } = useNodeWidgetTransforms({ node, snapToGrid, moveNode, resizeNode, updateNode });

  const liveScale = Math.max(0.65, Math.min(2.4, scalePreview?.scale ?? node.nodeScale ?? 1));
  const full = detail === "detail";
  const previous = React.useRef(detail);
  const surface = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    // Animate crossings only. A card entering the viewport while panning
    // should already be fully visible.
    if (surface.current && previous.current !== detail) surface.current.dataset.from = previous.current;
    previous.current = detail;
  }, [detail]);
  const active = dragging || resizing || scalingNode;
  const tools = full && (hovered || isSelected || active);
  const click = () => {
    if (connectingFrom) onEndConnect(node.id);
    else onEdit(node.id);
  };
  const frame = <div className="nx-node-layout" key={detail}>
    {full ? <>
      <div className="nx-node-head" onMouseDown={handleDragStart}>
        <span className="nx-node-icon" title={preset?.label}><Icon size={16} /></span>
        <strong title={title}>{title}</strong>
        <button type="button" className="node-interactive" title="Verbinden" aria-label={`${title} verbinden`}
          aria-pressed={connectingFrom === node.id} onClick={() => connectingFrom ? onEndConnect(node.id) : onStartConnect(node.id)}><Link size={15} /></button>
        <button type="button" className="node-interactive nx-node-pencil" title="Im Inspector bearbeiten"
          aria-label={`${title} bearbeiten`} onClick={click}><Edit3 size={15} /></button>
      </div>
      <div className="nx-node-read" data-node-scroll>
        {subtitle && <strong className="nx-node-linked-title"><Link size={13} />{subtitle}</strong>}
        {hub && onHubQuickAction && <div className="nx-node-meta">
          {CANVAS_MAGIC_HUB_QUICK_ACTIONS.map(({ id, label }) => {
            const Action = HUB_ACTION_ICONS[id];
            return <button type="button" key={id} onClick={() => onHubQuickAction(node, id)}><Action size={13} />{label}</button>;
          })}
        </div>}
        <NodeContent node={node} {...source} accent={accent} />
      </div>
    </> : <button type="button" className="nx-node-label" onMouseDown={handleDragStart}
        aria-label={`${title} bearbeiten`} title={detail === "summary" ? title : undefined} onClick={event => {
          if (!event.detail || !moved.current) click();
        }}>
      <strong>{title}</strong>
      {detail === "summary" && (subtitle || summary) && <span>{subtitle || summary}</span>}
    </button>}
  </div>;

  return <div ref={surface} className="nx-canvas-node" data-node-id={node.id} data-kind={node.type} data-detail={detail}
    data-sticky={sticky} data-rich={Boolean((node.type === "note" || node.type === "markdown") && /`{3}nexus-/.test((source.note?.content ?? node.content).slice(0, 3600)))} data-selected={isSelected} data-theme={t.mode} data-moving={active}
    onMouseDownCapture={() => { moved.current = false; }}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onClick={event => {
      if (!full || moved.current || (event.target as HTMLElement).closest("a, button, input, textarea, select, summary, .node-interactive")) return;
      if (!window.getSelection()?.isCollapsed) return;
      click();
    }}
    style={{
      position: "absolute", pointerEvents: "auto",
      left: scalePreview?.x ?? dragPreview?.x ?? node.x, top: dragPreview?.y ?? node.y,
      width: scalePreview?.width ?? resizePreview?.width ?? node.width,
      height: scalePreview?.height ?? resizePreview?.height ?? node.height,
      zIndex: isSelected || active ? 100 : 1,
      "--node-color": accent, "--node-rgb": hexToRgb(accent), "--local-scale": full ? liveScale : 1,
      "--card-radius": `${Math.min(20, t.visual.panelRadius)}px`,
    } as React.CSSProperties}>
    {full && (isSelected || connectingFrom) && (["top", "right", "bottom", "left"] as const).map(side =>
      <NodeConnectionPort key={side} side={side} nodeId={node.id} onStartConnect={onStartConnect}
        onEndConnect={onEndConnect} connecting={connectingFrom === node.id} />)}
    {full && !reduceEffects ?
      <Glass type="panel" glow={isSelected} className="nx-node-glass" style={{ width: "100%", height: "100%", borderRadius: "inherit" }}>{frame}</Glass>
      : frame}
    {detail === "title" && !active && <span className="nx-node-caption" aria-hidden="true">{title}</span>}
    {tools && <>
      <div className="node-interactive nx-node-handle" onMouseDown={handleResizeStart} title="Rahmengröße ändern" />
      <div className="node-interactive nx-node-handle nx-node-scale" onMouseDown={handleScaleResizeStart} title="Karte und Inhalt skalieren" />
    </>}
  </div>;
});
