import React, { useEffect, useRef } from "react";
import type { PanelRenderer, ThreePanelEffectProps } from "../render/panelRenderer";
import { glassBufferSize } from "../render/glassBufferSize";

// The glass branch of the shader is independent of uTime. A single WebGL
// drawing buffer can paint every visible panel, including different themes.
// Each panel owns only its final transparent image, never a GL context.
let shared: PanelRenderer | undefined;
const redraws = new Set<() => void>();
let releaseTimer: number | undefined;

function refreshPanels() {
  for (const schedule of redraws) schedule();
}

function retainRenderer(schedule: () => void) {
  if (!redraws.size) document.addEventListener("visibilitychange", refreshPanels);
  redraws.add(schedule);
  window.clearTimeout(releaseTimer);
  return () => {
    redraws.delete(schedule);
    if (redraws.size) return;
    document.removeEventListener("visibilitychange", refreshPanels);
    // Keep the program warm across a view transition or a short scroll.
    releaseTimer = window.setTimeout(() => {
      if (!shared) return;
      shared.renderer.domElement.removeEventListener("webglcontextrestored", refreshPanels);
      shared.dispose();
      shared.renderer.forceContextLoss();
      shared = undefined;
    }, 1000);
  };
}

type RendererModule = typeof import("../render/panelRenderer");

function paint(module: RendererModule, target: HTMLCanvasElement,
  props: ThreePanelEffectProps, width: number, height: number) {
  const context = target.getContext("2d");
  if (!context) return;
  if (!shared) {
    shared = module.createPanelRenderer(document.createElement("canvas"), props);
    shared.renderer.domElement.addEventListener("webglcontextrestored", refreshPanels);
  }
  const { renderer, scene, camera } = shared;
  if (renderer.getContext().isContextLost()) return;
  const buffer = renderer.domElement;
  if (buffer.width !== width || buffer.height !== height) renderer.setSize(width, height, false);
  shared.setProps(props);
  renderer.render(scene, camera);
  if (target.width !== width) target.width = width;
  if (target.height !== height) target.height = height;
  context.globalCompositeOperation = "copy";
  context.drawImage(buffer, 0, 0);
}

export function StaticGlassPanel(props: ThreePanelEffectProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  const invalidate = useRef<() => void>(undefined);
  useEffect(() => {
    latest.current = props;
    invalidate.current?.();
  }, [props.active, props.colorA, props.colorB, props.depth, props.intensity, props.reflection]);

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let active = true;
    let frame = 0;
    let width = 0;
    let height = 0;
    let panel: RendererModule | undefined;
    const draw = () => {
      frame = 0;
      if (!panel || !active || document.hidden || !width || !height) return;
      try {
        paint(panel, target, latest.current, width, height);
      } catch {
        // The CSS glass and its blur remain available without WebGL.
        panel = undefined;
      }
    };
    const schedule = () => {
      if (panel && !frame && !document.hidden) frame = requestAnimationFrame(draw);
    };
    invalidate.current = schedule;
    const observer = new ResizeObserver(([entry]) => {
      const rect = entry.contentRect;
      const size = glassBufferSize(rect.width, rect.height, window.devicePixelRatio, (import.meta as any).env?.PROD);
      if (size.width === width && size.height === height) return;
      width = size.width;
      height = size.height;
      schedule();
    });
    observer.observe(target);
    const release = retainRenderer(schedule);
    void import("../render/panelRenderer").then(module => {
      if (!active) return;
      panel = module;
      schedule();
    }).catch(() => { /* Preserve the CSS surface. */ });
    return () => {
      active = false;
      invalidate.current = undefined;
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      release();
    };
  }, []);

  return <canvas aria-hidden="true" ref={canvas} style={{
    position: "absolute", inset: 0, width: "100%", height: "100%",
    pointerEvents: "none", zIndex: 1, borderRadius: "inherit",
  }} />;
}
