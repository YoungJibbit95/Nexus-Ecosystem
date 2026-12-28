import React from "react";
import type { CanvasLayoutGuides } from "../canvasAutoLayout";
import { canvasDetail, type CanvasDetail } from "../canvasZoom";
import type { MotionRuntime } from "../../../lib/motionEngine";
import { Link } from "lucide-react";
import type { CanvasConnection, CanvasNode } from "../../../store/canvasStore";
import { ConnectionLine } from "./ConnectionLine";
import { NodeWidget } from "./NodeWidget";

const GRID_BASE_SIZE = 24;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 3;
const ZOOM_PRECISION = 1000;
const PIXEL_PRECISION = 2;

const stabilizeZoom = (zoom: number) =>
  Math.round(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)) * ZOOM_PRECISION) /
  ZOOM_PRECISION;
const stabilizePixel = (value: number) =>
  Math.round(value * PIXEL_PRECISION) / PIXEL_PRECISION;

// Changing the inverse content scale runs container queries and wraps text
// in every card. Let the camera handle small intermediate steps on large
// boards. Reflow on a detail change, large jump, or at the exact final zoom.
function useCardMagnification(zoom: number, detail: CanvasDetail, batch: boolean) {
  const scale = 1 / Math.min(1, zoom);
  const [layout, setLayout] = React.useState({ scale, detail });
  const immediate = !batch || detail !== layout.detail ||
    Math.max(scale / layout.scale, layout.scale / scale) > 1.25;
  React.useLayoutEffect(() => {
    if (!batch || (layout.scale === scale && layout.detail === detail)) return;
    if (immediate) {
      setLayout({ scale, detail });
      return;
    }
    const timer = window.setTimeout(() => setLayout({ scale, detail }), 120);
    return () => window.clearTimeout(timer);
  }, [scale, detail, immediate, layout, batch]);
  return immediate ? scale : layout.scale;
}

export function CanvasStage({
  canvasRef,
  mode,
  accent,
  accent2,
  rgb,
  connectingFrom,
  setConnectingFrom,
  spaceHeld,
  panning,
  wheelPanning,
  gridMode,
  viewport,
  onCanvasMouseDown,
  onCanvasWheel,
  setQuickAddPos,
  layoutGuides,
  reduceConnectionEffects,
  visibleConnections,
  visibleNodeById,
  deleteConnection,
  visibleNodes,
  selectedNodeId,
  onEditNode,
  motion,
  handleStartConnect,
  handleEndConnect,
  onHubQuickAction,
  snapToGrid,
  reduceNodeEffects,
}: {
  canvasRef: React.RefObject<HTMLDivElement>;
  mode: "dark" | "light";
  accent: string;
  accent2: string;
  rgb: string;
  connectingFrom: string | null;
  setConnectingFrom: (next: string | null) => void;
  spaceHeld: boolean;
  panning: boolean;
  wheelPanning: boolean;
  gridMode: "dots" | "lines" | "none";
  viewport: { panX: number; panY: number; zoom: number };
  onCanvasMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  onCanvasWheel: (event: WheelEvent) => void;
  setQuickAddPos: (next: { x: number; y: number } | null) => void;
  layoutGuides: CanvasLayoutGuides;
  reduceConnectionEffects: boolean;
  visibleConnections: CanvasConnection[];
  visibleNodeById: globalThis.Map<string, CanvasNode>;
  deleteConnection: (id: string) => void;
  visibleNodes: CanvasNode[];
  selectedNodeId: string | null;
  onEditNode: (id: string) => void;
  motion: MotionRuntime;
  handleStartConnect: (id: string) => void;
  handleEndConnect: (id: string) => void;
  onHubQuickAction: (
    node: CanvasNode,
    action: "note" | "task" | "decision" | "risk",
  ) => void;
  snapToGrid: boolean;
  reduceNodeEffects: boolean;
}) {
  const stableZoom = stabilizeZoom(viewport.zoom);
  const lastDetail = React.useRef<CanvasDetail>(undefined);
  const detail = canvasDetail(stableZoom, lastDetail.current);
  const magnification = useCardMagnification(stableZoom, detail, reduceNodeEffects && !motion.reduced);
  React.useLayoutEffect(() => { lastDetail.current = detail; }, [detail]);

  // React wheel handlers are passive. Own the gesture here to prevent
  // Ctrl+wheel from also zooming the entire Electron window.
  React.useEffect(() => {
    const element = canvasRef.current;
    element?.addEventListener("wheel", onCanvasWheel, { passive: false });
    return () => element?.removeEventListener("wheel", onCanvasWheel);
  }, [canvasRef, onCanvasWheel]);
  const stablePanX = stabilizePixel(viewport.panX);
  const stablePanY = stabilizePixel(viewport.panY);
  const stableGridSize = Math.max(
    8,
    stabilizePixel(GRID_BASE_SIZE * stableZoom),
  );
  const gridAlpha =
    stableZoom < 0.65 ? 0.055 : stableZoom > 1.35 ? 0.075 : 0.065;
  const gridColor =
    mode === "dark"
      ? `rgba(255,255,255,${gridAlpha})`
      : `rgba(0,0,0,${gridAlpha + 0.01})`;
  const dotColor =
    mode === "dark"
      ? `rgba(255,255,255,${Math.min(gridAlpha + 0.045, 0.12)})`
      : `rgba(0,0,0,${Math.min(gridAlpha + 0.035, 0.11)})`;
  const gridBackgroundImage =
    gridMode === "dots"
      ? `radial-gradient(circle, ${dotColor} 1px, transparent 1px)`
      : gridMode === "lines"
        ? `linear-gradient(${gridColor} 1px, transparent 1px), linear-gradient(90deg, ${gridColor} 1px, transparent 1px)`
        : "none";
  const sceneTransform = `translate(${stablePanX}px, ${stablePanY}px) scale(${stableZoom})`;
  // In the overview the SVG owns stroke widths, so paths stay memoized.
  const edgeZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, viewport.zoom || 1));
  const detailZoom = detail === "detail" || !reduceConnectionEffects ? edgeZoom : undefined;
  const edges = React.useMemo(() => visibleConnections.map(conn => (
    <ConnectionLine
      key={conn.id}
      conn={conn}
      fromNode={visibleNodeById.get(conn.fromId)!}
      toNode={visibleNodeById.get(conn.toId)!}
      zoom={detailZoom}
      interactive={detail === "detail"}
      onDelete={deleteConnection}
      reduceEffects={reduceConnectionEffects}
    />
  )), [visibleConnections, visibleNodeById, detailZoom, detail, deleteConnection, reduceConnectionEffects]);
  const cards = React.useMemo(() => visibleNodes.map(node => (
    <NodeWidget
      key={node.id}
      node={node}
      isSelected={selectedNodeId === node.id}
      detail={detail}
      onEdit={onEditNode}
      onStartConnect={handleStartConnect}
      onEndConnect={handleEndConnect}
      connectingFrom={connectingFrom}
      onHubQuickAction={onHubQuickAction}
      snapToGrid={snapToGrid}
      reduceEffects={reduceNodeEffects}
    />
  )), [visibleNodes, selectedNodeId, detail, onEditNode, handleStartConnect,
    handleEndConnect, connectingFrom, onHubQuickAction, snapToGrid, reduceNodeEffects]);

  return (
    <div
      className="nx-canvas-stage-wrap"
      style={{ flex: 1, position: "relative", overflow: "hidden" }}
    >
      {connectingFrom && (
        <div
          className="nx-canvas-connection-banner"
          style={{
            position: "absolute",
            bottom: 20,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 200,
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "10px 18px",
            borderRadius: 12,
            background: `rgba(${rgb}, 0.25)`,
            border: `1px solid ${accent}`,
            backdropFilter: "blur(12px)",
            fontSize: 12,
            fontWeight: 500,
            boxShadow: `0 4px 20px rgba(${rgb}, 0.3)`,
            animation: "nexus-fade-up 0.25s both",
          }}
        >
          <Link size={14} style={{ color: accent }} />
          Zielkarte auswählen
          <button
            type="button"
            onClick={() => setConnectingFrom(null)}
            style={{
              background: "rgba(255,255,255,0.12)",
              border: "none",
              borderRadius: 6,
              padding: "2px 10px",
              cursor: "pointer",
              color: "inherit",
              fontSize: 11,
            }}
          >
            Abbrechen
          </button>
        </div>
      )}

      {spaceHeld && (
        <div
          className="nx-canvas-pan-banner"
          style={{
            position: "absolute",
            top: 12,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 200,
            padding: "4px 12px",
            borderRadius: 8,
            background: "rgba(0,0,0,0.5)",
            fontSize: 11,
            opacity: 0.7,
            pointerEvents: "none",
          }}
        >
          Canvas verschieben
        </div>
      )}

      <div
        ref={canvasRef}
        className="w-full h-full relative nx-canvas-grid nx-canvas-stage-surface"
        style={{
          cursor: connectingFrom ? "crosshair" : panning || wheelPanning ? "grabbing" : "grab",
          touchAction: "none",
          overscrollBehavior: "none",
          contain: "layout paint",
        }}
        onMouseDown={onCanvasMouseDown}
        onDoubleClick={(event) => {
          const target = event.target as HTMLElement;
          const isInsideNode = Boolean(target.closest(".nx-canvas-node"));
          const isCanvasBackground =
            !isInsideNode &&
            (target === event.currentTarget ||
              target.dataset.canvasScene === "true" ||
              Boolean(target.closest("#nexus-canvas-inner")));
          if (!isCanvasBackground) return;
          const rect = canvasRef.current?.getBoundingClientRect();
          if (!rect) return;
          setQuickAddPos({
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
          });
        }}
      >
        {/* Only the grid needs a temporary layer while panning. A permanent
            promotion of the scene splits sparse cards and paths into layers
            even when the camera is stationary. */}
        <div
          aria-hidden="true"
          data-canvas-layer="background-grid"
          style={{
            position: "absolute",
            inset: -stableGridSize,
            pointerEvents: "none",
            backgroundImage: gridBackgroundImage,
            transform: `translate(${stablePanX % stableGridSize}px, ${stablePanY % stableGridSize}px)`,
            backgroundSize: `${stableGridSize}px ${stableGridSize}px`,
            willChange: gridMode !== "none" && (panning || wheelPanning) ? "transform" : "auto",
          }}
        />
        <div
          id="nexus-canvas-inner"
          data-canvas-scene="true"
          data-canvas-layer="scene"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            transform: sceneTransform,
            ["--node-duration" as string]: motion.reduced ? "0ms" : `${motion.regularMs}ms`,
            ["--node-ease" as string]: motion.settleEase,
            transformOrigin: "0 0",
          }}
        >
          {layoutGuides?.type === "board" && detail !== "title" && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                zIndex: 0,
              }}
              data-canvas-layer="guides"
            >
              {layoutGuides.lanes.map((lane) => (
                <div
                  key={lane.id}
                  style={{
                    position: "absolute",
                    left: lane.x,
                    top: lane.y,
                    width: lane.width,
                    height: lane.height,
                    borderRadius: 14,
                    border: `1px solid ${lane.color}40`,
                    background: `${lane.color}10`,
                    boxShadow: `inset 0 0 0 1px ${lane.color}14`,
                  }}
                >
                  <div
                    style={{
                      position: "sticky",
                      top: 0,
                      margin: 10,
                      padding: "4px 9px",
                      borderRadius: 999,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      background: `${lane.color}24`,
                      border: `1px solid ${lane.color}55`,
                      color: lane.color,
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: 0.2,
                    }}
                  >
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background: lane.color,
                        boxShadow: `0 0 10px ${lane.color}`,
                      }}
                    />
                    {lane.label}
                  </div>
                </div>
              ))}
            </div>
          )}

          {layoutGuides?.type === "timeline" && detail !== "title" && (
            <div style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 0 }} data-canvas-layer="guides">
              {layoutGuides.rows.map(row => (
                <div key={row.y} style={{
                  position: "absolute", top: row.y, left: row.start, width: row.end - row.start, height: 2,
                  background: `linear-gradient(90deg, ${accent}, ${accent2})`,
                }}>
                  {row.points.map((x, i) => <i key={i} style={{
                    position: "absolute", left: x - row.start - 6, top: -5, width: 12, height: 12,
                    borderRadius: "50%", background: accent, boxShadow: `0 0 12px rgba(${rgb},.45)`,
                  }} />)}
                </div>
              ))}
            </div>
          )}

          {visibleConnections.length > 0 && (
            <svg
              data-canvas-layer="edges"
              shapeRendering="geometricPrecision"
              style={{
                ["--edge-hit" as string]: reduceConnectionEffects && detail === "detail" ? 14 / edgeZoom : undefined,
                ["--edge-line" as string]: reduceConnectionEffects ? (edgeZoom < 0.7 ? 1.25 : 1.45) / edgeZoom : undefined,
                position: "absolute",
                left: 0,
                top: 0,
                width: "100%",
                height: "100%",
                overflow: "visible",
                pointerEvents: detail === "detail" ? "auto" : "none",
                zIndex: 1,
              }}
            >
              {edges}
            </svg>
          )}

          <div
            data-canvas-layer="nodes"
            style={{
              ["--node-magnify" as string]: magnification,
              position: "absolute",
              inset: 0,
              zIndex: 2,
              pointerEvents: "none",
            }}
          >
            {cards}
          </div>
        </div>
      </div>
    </div>
  );
}
