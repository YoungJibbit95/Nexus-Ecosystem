import type { Viewport } from "../../store/canvasStore";

export type CanvasDetail = "title" | "summary" | "detail";

// Screen pixels, not the saved sizes or positions, determine legibility.
// Leave a dead band around each transition for trackpad jitter.
export function canvasDetail(zoom: number, previous?: CanvasDetail): CanvasDetail {
  if (zoom < (previous === "title" ? 0.43 : 0.39)) return "title";
  if (zoom < (previous === "detail" ? 0.74 : 0.78)) return "summary";
  return "detail";
}

export function zoomTarget(viewport: Viewport, x: number, y: number, target: number): Viewport {
  const zoom = Math.round(Math.max(0.15, Math.min(3, target)) * 1000) / 1000;
  const ratio = zoom / viewport.zoom;
  return { zoom, panX: x - (x - viewport.panX) * ratio, panY: y - (y - viewport.panY) * ratio };
}

export function canvasSummary(content: string): string {
  // Avoid copying full documents during camera movements.
  return content.slice(0, 1000)
    .replace(/^```.*$/gm, "")
    .replace(/^\s*(?:#{1,6}|>|[-*+] (?:\[[xX ]\])?)\s*/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]|\b(?:info|warning|success|error)\s*\|/gi, "")
    .replace(/\s*\|\s*(true|false)\b/gi, "")
    .replace(/\s*\|\s*/g, " · ")
    .replace(/\s+/g, " ").trim().slice(0, 180);
}
