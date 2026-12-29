import type { CanvasNode, NodeType } from "../../store/canvasStore";
import type { NodeSource } from "./components/nodeWidget/renderNodeWidgetContent";

// Working widths and minimum heights in canvas units. Never measure transformed
// DOM boxes here: zooming must not move links, change history or write a layout.
const templates: Record<NodeType, [number, number]> = {
  text: [240, 104], markdown: [336, 156], checklist: [280, 128], image: [344, 244],
  code: [392, 156], note: [320, 140], codefile: [420, 184], task: [304, 136],
  reminder: [272, 152], goal: [308, 168], milestone: [312, 156], decision: [332, 136],
  risk: [292, 168], project: [364, 184],
};

export function cardDimensions(node: CanvasNode, source: NodeSource = {}) {
  const { task, code, note, reminder } = source;
  const text = note?.content ?? code?.content ?? task?.desc ?? reminder?.msg ?? node.content ?? "";
  const document = node.type === "note" || node.type === "markdown";
  const snippet = node.type === "code" || node.type === "codefile";
  const [baseWidth, minHeight] = templates[node.type];
  const sample = text.slice(0, 3600);
  const blocks = document ? (sample.match(/^```nexus-/gm)?.length ?? 0) : 0;
  const title = task?.title || reminder?.title || note?.title || code?.name || node.title;
  let width = baseWidth;
  if (blocks || (document && text.length > 420)) width += 76;
  else if (node.type !== "image" && (text.length > 180 || title.length > 42)) width += 44;
  const cols = Math.max(12, Math.floor((width - 32) / (snippet ? 7.3 : 6.8)));
  // Measure the rendered block, not fences, separators and blank Markdown lines.
  let magicHeight = 0;
  const prose = document ? sample.replace(/^`{3}nexus-([\w-]+)[^\n]*\n([\s\S]*?)^`{3}[ \t]*$/gm, (_, kind, content: string) => {
    const rows = content.trim().split("\n");
    if (kind === "metrics") magicHeight += 90 * Math.ceil(rows.length / 2);
    else if (kind === "checklist") magicHeight += 46 + rows.length * 42;
    else if (kind === "callout") magicHeight += 46 + rows.reduce((n, row) => n + 20 * Math.max(1, Math.ceil(row.length / cols)), 0);
    else magicHeight += 72 + rows.length * 28;
    return "";
  }).replace(/\n{2,}/g, "\n").trim() : sample;
  const lines = prose.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / cols)), 0);
  const header = title.length > (width - 128) / 7 ? 72 : 54;
  let height = header + 32 + lines * 20;
  if (document) height += 12 + magicHeight;
  if (snippet) height += 36;
  if (node.type === "image") height = minHeight;
  if (node.type === "checklist") height += (text ? 30 : 10) + (node.items || []).reduce((sum, item) =>
    sum + 28 + Math.floor(item.text.length / cols) * 20, 0);
  if (node.type === "task") height += 36 + (task?.deadline || node.dueDate ? 28 : 0)
    + (task?.subtasks?.length ? 40 + task.subtasks.length * 28 : 0) + (task?.tags?.length || node.tags?.length ? 32 : 0);
  if (node.type === "reminder") height += 84;
  if (["goal", "project", "decision", "milestone", "risk"].includes(node.type)) height += (node.type === "risk" ? 92 : 76) + (node.dueDate ? 28 : 0);
  const scale = Math.max(.65, Math.min(2.4, node.nodeScale || 1));
  return { width: Math.round(width * scale), height: Math.round(Math.max(minHeight, Math.min(document || snippet ? 440 : 356, Math.ceil(height / 8) * 8)) * scale) };
}

// Compute natural sizes first. Compare both neighbours at their requested
// sizes, including cards growing toward one another on a diagonal.
export function fitCards(nodes: CanvasNode[], resolve: (node: CanvasNode) => NodeSource | undefined, constrain = true) {
  const sized = nodes.map(node => {
    const source = resolve(node);
    return source ? { ...node, autoSize: true, ...cardDimensions(node, source) } : node;
  });
  if (!constrain) return sized;
  const sorted = [...sized].sort((a, b) => a.x - b.x);
  for (let i = 0; i < sorted.length; i++) {
    const left = sorted[i];
    for (let j = i + 1; j < sorted.length; j++) {
      const right = sorted[j];
      const dx = right.x - left.x;
      if (dx >= left.width + 16) break;
      const top = left.y <= right.y ? left : right;
      const dy = Math.abs(right.y - left.y);
      if (dy >= top.height + 16) continue;
      const fitWidth = left.autoSize && dx >= 120;
      const fitHeight = top.autoSize && dy >= 80;
      if (fitWidth && (!fitHeight || dx / left.width > dy / top.height)) {
        left.width = Math.min(left.width, Math.max(120, dx - 16));
      } else if (fitHeight) {
        top.height = Math.min(top.height, Math.max(80, dy - 16));
      }
    }
  }
  return sized;
}

// Search only on insertion, never while panning or editing. Project each
// neighbour onto the horizontal and vertical lines through the insertion point.
type Box = Pick<CanvasNode, "x" | "y" | "width" | "height">;
export function freeCardPosition(box: Box, neighbours: Box[]) {
  const gap = 24;
  const horizontal: [number, number][] = [], vertical: [number, number][] = [];
  for (const n of neighbours) {
    const left = n.x - box.width - gap, right = n.x + n.width + gap;
    const top = n.y - box.height - gap, bottom = n.y + n.height + gap;
    if (box.y > top && box.y < bottom) horizontal.push([left, right]);
    if (box.x > left && box.x < right) vertical.push([top, bottom]);
  }
  const nearest = (origin: number, intervals: [number, number][]) => {
    let a = Infinity, b = -Infinity;
    for (const [low, high] of intervals.sort((x, y) => x[0] - y[0])) {
      if (low >= b) {
        if (b > origin) break;
        a = low;
      }
      b = Math.max(b, high);
    }
    return origin <= a || origin >= b ? origin : b - origin <= origin - a ? b : a;
  };
  const x = nearest(box.x, horizontal), y = nearest(box.y, vertical);
  return Math.abs(x - box.x) <= Math.abs(y - box.y) ? { x, y: box.y } : { x: box.x, y };
}
