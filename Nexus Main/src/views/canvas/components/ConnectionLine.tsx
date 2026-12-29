import React, { useState } from "react";
import { useTheme } from "../../../store/themeStore";
import type { CanvasConnection, CanvasNode } from "../../../store/canvasStore";

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 3;
const COORD_PRECISION = 2;

const clampZoom = (zoom: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
const crispCoord = (value: number) =>
  Math.round(value * COORD_PRECISION) / COORD_PRECISION;

const ConnectionLine = React.memo(function ConnectionLine({
  conn,
  fromNode,
  toNode,
  zoom,
  interactive,
  onDelete,
  reduceEffects,
}: {
  conn: CanvasConnection;
  fromNode: CanvasNode;
  toNode: CanvasNode;
  zoom?: number;
  interactive: boolean;
  onDelete: (id: string) => void;
  reduceEffects?: boolean;
}) {
  const t = useTheme();

  const safeZoom = clampZoom(zoom || 1);
  // Meet the facing sides of the cards. Reversed links must not loop
  // through either participant, and the arrow must stay outside the card.
  const ax = fromNode.x + fromNode.width / 2, ay = fromNode.y + fromNode.height / 2;
  const bx = toNode.x + toNode.width / 2, by = toNode.y + toNode.height / 2;
  const horizontal = Math.abs(bx - ax) - (fromNode.width + toNode.width) / 2 >
    Math.abs(by - ay) - (fromNode.height + toNode.height) / 2;
  const sideX = horizontal ? Math.sign(bx - ax) : 0;
  const sideY = horizontal ? 0 : Math.sign(by - ay);
  const x1 = crispCoord(ax + sideX * fromNode.width / 2);
  const x2 = crispCoord(bx - sideX * toNode.width / 2);
  const y1 = crispCoord(ay + sideY * fromNode.height / 2);
  const y2 = crispCoord(by - sideY * toNode.height / 2);
  const dx = horizontal ? (x2 - x1) / 2 : 0;
  const dy = horizontal ? 0 : (y2 - y1) / 2;
  const path = `M ${x1} ${y1} C ${x1 + dx} ${y1 + dy}, ${x2 - dx} ${y2 - dy}, ${x2} ${y2}`;

  const [hovered, setHovered] = useState(false);
  const connColor = conn.color || t.accent;
  const [focused, setFocused] = useState(false);
  const showDetail = interactive && (hovered || focused);
  const lowZoom = safeZoom < 0.7;
  const showGlow = showDetail && !lowZoom && !reduceEffects;
  const lineOpacity = showDetail ? (lowZoom ? 0.86 : 0.95) : reduceEffects ? 0.58 : 0.5;
  // A plain overview path has no fill, filter or opacity transition.
  // Applying alpha to its stroke avoids compositing each SVG path separately.
  const plainStroke = reduceEffects && !interactive;
  const hitStrokeWidth = reduceEffects ? "var(--edge-hit)" : 18 / safeZoom;
  const lineStrokeWidth = reduceEffects ? "var(--edge-line)" : (showDetail ? 2.35 : lowZoom ? 1.25 : 1.45) / safeZoom;
  const glowStrokeWidth = 4.5 / safeZoom;
  const dashSize = `${Math.max(5, 8 / safeZoom)} ${Math.max(3, 4 / safeZoom)}`;

  return (
    <g
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={`Verbindung von ${fromNode.title} zu ${toNode.title} entfernen`}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onKeyDown={event => {
        if (interactive && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          event.stopPropagation();
          onDelete(conn.id);
        }
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {interactive && <path
        d={path}
        stroke="transparent"
        strokeWidth={hitStrokeWidth}
        fill="none"
        strokeLinecap="round"
        style={{ cursor: "default" }}
      />}
      {showGlow && (
        <path
          d={path}
          stroke={connColor}
          strokeWidth={glowStrokeWidth}
          fill="none"
          opacity={0.16}
          strokeLinecap="round"
          style={{ filter: `blur(${Math.min(2.5, 1.8 / safeZoom)}px)` }}
        />
      )}
      <path
        d={path}
        stroke={connColor}
        strokeWidth={lineStrokeWidth}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={
          reduceEffects
            ? "none"
            : showDetail
              ? "none"
              : dashSize
        }
        opacity={plainStroke ? undefined : lineOpacity}
        strokeOpacity={plainStroke ? lineOpacity : undefined}
        style={{
          transition: reduceEffects ? "none" : "opacity 0.16s, stroke-width 0.16s",
          filter: showGlow
            ? `drop-shadow(0 0 ${Math.min(3, 2.2 / safeZoom)}px ${connColor})`
            : "none",
        }}
      />
      {showDetail &&
        (() => {
          const angle = Math.atan2(sideY, sideX);
          const ax = x2 - (8 / safeZoom) * Math.cos(angle);
          const ay = y2 - (8 / safeZoom) * Math.sin(angle);
          return (
            <polygon
              points={`${x2},${y2} ${ax - (5 / safeZoom) * Math.sin(angle)},${ay + (5 / safeZoom) * Math.cos(angle)} ${ax + (5 / safeZoom) * Math.sin(angle)},${ay - (5 / safeZoom) * Math.cos(angle)}`}
              fill={connColor}
              opacity={lowZoom ? 0.72 : 0.86}
            />
          );
        })()}
      {showDetail && (
        <g
          transform={`translate(${(x1 + x2) / 2},${(y1 + y2) / 2})`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(conn.id);
          }}
          style={{ cursor: "pointer" }}
        >
          <circle r={10 / safeZoom} fill="#FF3B30" opacity={0.88} />
          <line
            x1={-4 / safeZoom}
            y1={-4 / safeZoom}
            x2={4 / safeZoom}
            y2={4 / safeZoom}
            stroke="white"
            strokeWidth={1.5 / safeZoom}
            strokeLinecap="round"
          />
          <line
            x1={4 / safeZoom}
            y1={-4 / safeZoom}
            x2={-4 / safeZoom}
            y2={4 / safeZoom}
            stroke="white"
            strokeWidth={1.5 / safeZoom}
            strokeLinecap="round"
          />
        </g>
      )}
      {conn.label && <title>{conn.label}</title>}
      {conn.label && interactive && (showDetail || (!reduceEffects && safeZoom >= 0.74 && (horizontal ? Math.abs(x2 - x1) : Math.abs(y2 - y1)) * safeZoom > Math.max(50, conn.label.length * 7))) && (
        <text
          x={(x1 + x2) / 2}
          y={(y1 + y2) / 2 - 14 / safeZoom}
          textAnchor="middle"
          fill={t.mode === "dark" ? "#fff" : "#000"}
          fontSize={12 / safeZoom}
          pointerEvents="none"
          opacity={lowZoom ? 0.56 : 0.68}
        >
          {conn.label}
        </text>
      )}
    </g>
  );
});
ConnectionLine.displayName = "ConnectionLine";

// ─── CONNECTION PORT ───

export { ConnectionLine };
