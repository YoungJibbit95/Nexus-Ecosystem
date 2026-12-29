import type { CanvasNode, CanvasNodeStatus } from "../../store/canvasStore";
import { BOARD_LANES } from "./constants";
import { laneForNode, timelineSortKey } from "./layoutHelpers";

export type CanvasLayoutMode = "mindmap" | "timeline" | "board";

export type CanvasLayoutGuides =
  | null
  | {
      type: "timeline";
      rows: Array<{ y: number; start: number; end: number; points: number[] }>;
    }
  | {
      type: "board";
      lanes: Array<{
        id: CanvasNodeStatus;
        label: string;
        color: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }>;
    };

// Uniform lane origins keep the guides aligned even when a lane is empty.
function boardLayout(nodes: CanvasNode[]) {
  const pitch = nodes.reduce((size, node) => Math.max(size, node.width + 64), 344);
  const lanes = BOARD_LANES.map(lane => ({ ...lane, items: [] as CanvasNode[] }));
  nodes.forEach((node, i) => lanes.find(lane => lane.id === laneForNode(node, i))!.items.push(node));
  const first = lanes.findIndex(lane => lane.items.length);
  const minX = Math.min(...nodes.map(node => node.x));
  // Long lists wrap into adjacent columns inside their own status lane.
  const count = Math.max(12, Math.ceil(Math.sqrt(nodes.length * 3)));
  let x = minX - first * pitch;
  return lanes.map(({ items, ...lane }) => {
    const width = Math.max(1, Math.ceil(items.length / count)) * pitch;
    const origin = x;
    x += width;
    return { ...lane, x: origin, width, items, count, pitch };
  });
}

export const applyCanvasAutoLayout = ({
  mode, nodes, moveNode,
}: {
  mode: CanvasLayoutMode;
  nodes: CanvasNode[];
  moveNode: (id: string, x: number, y: number) => void;
}) => {
  if (nodes.length <= 1) return;
  const minX = Math.min(...nodes.map(node => node.x));
  const minY = Math.min(...nodes.map(node => node.y));

  if (mode === "timeline") {
    const ordered = nodes.map((node, index) => ({ node, key: timelineSortKey(node, index) }))
      .sort((a, b) => a.key - b.key);
    const perRow = Math.max(10, Math.ceil(Math.sqrt(nodes.length * 2)));
    let x = minX, y = minY, height = 0;
    ordered.forEach(({ node }, i) => {
      if (i && i % perRow === 0) {
        y += height + 84;
        x = minX;
        height = 0;
      }
      moveNode(node.id, x, y);
      x += node.width + 64;
      height = Math.max(height, node.height);
    });
    return;
  }

  if (mode === "board") {
    for (const {items, x, pitch, count} of boardLayout(nodes)) {
      let y = minY;
      items.forEach((node, index) => {
        if (index % count === 0) y = minY;
        moveNode(node.id, x + Math.floor(index / count) * pitch, y);
        y += node.height + 28;
      });
    }
    return;
  }

  // Pack around the original root. A ring holds only as many cards as
  // its shortest chord permits, including the corner of the largest card.
  const root = nodes[0];
  const pitch = nodes.reduce((distance, n) => Math.max(distance, Math.hypot(n.width, n.height) + 32), 0);
  let index = 1;
  for (let ring = 1; index < nodes.length; ring++) {
    const radius = pitch * ring;
    const capacity = Math.floor(Math.PI / Math.asin(pitch / (2 * radius)) + 1e-8);
    const count = Math.min(capacity, nodes.length - index);
    for (let i = 0; i < count; i++) {
      const n = nodes[index++];
      const angle = 2 * Math.PI * i / count;
      moveNode(n.id, root.x + (root.width - n.width) / 2 + Math.cos(angle) * radius,
        root.y + (root.height - n.height) / 2 + Math.sin(angle) * radius);
    }
  }
};

export const buildCanvasLayoutGuides = ({
  nodes,
  layoutMode,
}: {
  nodes: CanvasNode[];
  layoutMode: CanvasLayoutMode;
}): CanvasLayoutGuides => {
  if (nodes.length === 0 || layoutMode === "mindmap") {
    return null;
  }

  if (layoutMode === "timeline") {
    const rows = new Map<number, number[]>();
    for (const node of nodes) {
      const row = rows.get(node.y) ?? [];
      row.push(node.x + node.width / 2);
      rows.set(node.y, row);
    }
    return { type: "timeline", rows: Array.from(rows, ([y, points]) => ({
      y: y - 24, points, start: Math.min(...points), end: Math.max(...points),
    })) };
  }

  const minY = Math.min(...nodes.map(n => n.y));
  const maxY = Math.max(...nodes.map(n => n.y + n.height));
  return {
    type: "board",
    lanes: boardLayout(nodes).map(({ id, label, color, x, width }) => ({
      id, label, color, x: x - 16, y: minY - 52, width: width - 32,
      height: Math.max(300, maxY - minY + 72),
    })),
  };
};
