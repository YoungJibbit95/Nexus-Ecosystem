import React, { useCallback, useEffect, useRef, useState } from "react";

import type { PanelRenderer, ThreePanelEffectProps } from "../render/panelRenderer";
import { StaticGlassPanel } from "./StaticGlassPanel";

const ACTIVE_WEBGL_IDS = new Set<number>();
let NEXT_WEBGL_ID = 1;
const CONTEXT_LIMIT_LIQUID = 10;
const CONTEXT_LIMIT_DEFAULT = 14;

const acquireWebGlSlot = (
  mode: "glass" | "glow" | "liquid",
  quality: "fidelity" | "performance",
) => {
  const limit =
    mode === "liquid"
      ? quality === "fidelity"
        ? Math.max(4, CONTEXT_LIMIT_LIQUID - 2)
        : CONTEXT_LIMIT_LIQUID
      : CONTEXT_LIMIT_DEFAULT;
  if (ACTIVE_WEBGL_IDS.size >= limit) return null;
  const id = NEXT_WEBGL_ID++;
  ACTIVE_WEBGL_IDS.add(id);
  return id;
};

const releaseWebGlSlot = (id: number | null) => {
  if (id === null) return;
  ACTIVE_WEBGL_IDS.delete(id);
};

export function ThreePanelEffect(props: ThreePanelEffectProps) {
  return props.mode === "glass" ? <StaticGlassPanel {...props} /> : <AnimatedPanel {...props} />;
}

function AnimatedPanel({
  mode,
  quality = "performance",
  colorA,
  colorB,
  intensity,
  depth = 1.0,
  reflection = false,
  active,
}: ThreePanelEffectProps) {
  const [disabled, setDisabled] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const runtimeRef = useRef<PanelRenderer | null>(null);
  const instanceIdRef = useRef<number | null>(null);
  const resizeObsRef = useRef<ResizeObserver | null>(null);
  const visibilityObsRef = useRef<IntersectionObserver | null>(null);
  const resizeRafRef = useRef(0);
  const rafRef = useRef(0);
  const runningRef = useRef(false);
  const disposedRef = useRef(false);
  const viewportVisibleRef = useRef(true);
  const lastFrameRef = useRef(0);
  const liquidBurstUntilRef = useRef(0);
  const latestRef = useRef({ mode, quality, colorA, colorB, intensity, depth, reflection, active });

  const startLiquidBurst = useCallback((durationMs: number) => {
    const now = performance.now();
    liquidBurstUntilRef.current = Math.max(liquidBurstUntilRef.current, now + durationMs);
  }, []);

  const renderNow = useCallback((timeMs: number) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.uniforms.uTime.value = timeMs * 0.001;
    runtime.renderer.render(runtime.scene, runtime.camera);
  }, []);

  const stopLoop = useCallback(() => {
    runningRef.current = false;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  }, []);

  const applyUniforms = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const current = latestRef.current;
    runtime.setProps(current);
  }, []);

  const syncLoopState = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!runtime || disposedRef.current) {
      stopLoop();
      return;
    }

    const current = latestRef.current;
    const now = performance.now();
    const liquidWindowActive =
      current.mode === "liquid" &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches &&
      (current.quality === "fidelity" || now < liquidBurstUntilRef.current);

    const shouldAnimate =
      viewportVisibleRef.current &&
      document.visibilityState !== "hidden" &&
      (current.mode === "glow" || liquidWindowActive);

    if (shouldAnimate && !runningRef.current) {
      runningRef.current = true;
      lastFrameRef.current = 0;
      rafRef.current = window.requestAnimationFrame((timeMs) => tickRef.current(timeMs));
      return;
    }

    if (!shouldAnimate && runningRef.current) {
      stopLoop();
      renderNow(performance.now());
    }
  }, [renderNow, stopLoop]);

  const tickRef = useRef<(timeMs: number) => void>(() => {});
  tickRef.current = (timeMs: number) => {
    if (disposedRef.current || !runningRef.current) return;

    const current = latestRef.current;
    if (
      current.mode === "liquid" &&
      current.quality !== "fidelity" &&
      timeMs >= liquidBurstUntilRef.current
    ) {
      stopLoop();
      renderNow(timeMs);
      return;
    }

    const targetFps =
      current.mode === "liquid"
        ? current.quality === "fidelity"
          ? current.active
            ? 48
            : 36
          : current.active
            ? 34
            : 24
        : current.mode === "glow"
          ? 45
          : 36;

    if (timeMs - lastFrameRef.current >= 1000 / targetFps) {
      lastFrameRef.current = timeMs;
      renderNow(timeMs);
    }

    rafRef.current = window.requestAnimationFrame((next) => tickRef.current(next));
  };

  useEffect(() => {
    latestRef.current = { mode, quality, colorA, colorB, intensity, depth, reflection, active };
    if (mode === "liquid") {
      startLiquidBurst(quality === "fidelity" ? 1200 : active ? 480 : 120);
    }
    applyUniforms();
    if (!runningRef.current) {
      renderNow(performance.now());
    }
    syncLoopState();
  }, [active, applyUniforms, colorA, colorB, intensity, depth, reflection, mode, quality, renderNow, startLiquidBurst, syncLoopState]);

  useEffect(() => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined" || runtimeRef.current) return;

    const acquiredId = acquireWebGlSlot(mode, quality);
    if (acquiredId === null) {
      return;
    }

    instanceIdRef.current = acquiredId;
    disposedRef.current = false;

    let removeVisibilityListener: (() => void) | null = null;
    let cancelled = false;

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      stopLoop();
      setDisabled(true);
    };

    canvas.addEventListener("webglcontextlost", handleContextLost, {
      passive: false,
    });

    void import("../render/panelRenderer")
      .then(({ createPanelRenderer }) => {
        try {
          if (cancelled || !canvas.parentElement) return;
          const parent = canvas.parentElement;
          const runtime = createPanelRenderer(canvas, latestRef.current);
          const { renderer } = runtime;
          runtimeRef.current = runtime;

          const resize = () => {
            if (!parent) return;
            const w = Math.max(1, Math.floor(parent.clientWidth));
            const h = Math.max(1, Math.floor(parent.clientHeight));

            const maxPixelRatio =
              mode === "liquid"
                ? (import.meta as any).env?.PROD
                  ? quality === "fidelity"
                    ? 1.06
                    : 0.92
                  : quality === "fidelity"
                    ? 1.2
                    : 1.05
                : (import.meta as any).env?.PROD
                  ? 1.15
                  : 1.35;

            const maxPixels =
              mode === "liquid"
                ? (import.meta as any).env?.PROD
                  ? quality === "fidelity"
                    ? 300000
                    : 170000
                  : quality === "fidelity"
                    ? 420000
                    : 240000
                : (import.meta as any).env?.PROD
                  ? 280000
                  : 380000;

            const basePixelRatio = Math.min(window.devicePixelRatio || 1, maxPixelRatio);
            const estimatedPixels = w * h * basePixelRatio * basePixelRatio;
            const budgetScale =
              estimatedPixels > maxPixels ? Math.sqrt(maxPixels / estimatedPixels) : 1;
            const nextPixelRatio = Math.max(
              mode === "liquid"
                ? quality === "fidelity"
                  ? 0.74
                  : 0.62
                : 0.72,
              basePixelRatio * budgetScale,
            );

            if (Math.abs(renderer.getPixelRatio() - nextPixelRatio) > 0.01) {
              renderer.setPixelRatio(nextPixelRatio);
            }
            renderer.setSize(w, h, false);

            if (mode === "liquid") {
              startLiquidBurst(quality === "fidelity" ? 700 : 140);
            }
            renderNow(performance.now());
            syncLoopState();
          };

          const scheduleResize = () => {
            if (resizeRafRef.current) return;
            resizeRafRef.current = window.requestAnimationFrame(() => {
              resizeRafRef.current = 0;
              resize();
            });
          };

          applyUniforms();
          scheduleResize();
          resizeObsRef.current = new ResizeObserver(scheduleResize);
          resizeObsRef.current.observe(parent);

          visibilityObsRef.current = new IntersectionObserver(
            (entries) => {
              viewportVisibleRef.current = entries.some((entry) => entry.isIntersecting);
              syncLoopState();
            },
            { threshold: 0.02 },
          );
          visibilityObsRef.current.observe(parent);

          const visibilityHandler = () => {
            syncLoopState();
          };
          document.addEventListener("visibilitychange", visibilityHandler);
          removeVisibilityListener = () => {
            document.removeEventListener("visibilitychange", visibilityHandler);
          };

          renderNow(0);
          if (mode === "liquid") {
            startLiquidBurst(quality === "fidelity" ? 1300 : 220);
          }
          syncLoopState();
        } catch {
          if (!cancelled) setDisabled(true);
        }
      })
      .catch(() => {
        if (!cancelled) setDisabled(true);
      });

    return () => {
      cancelled = true;
      disposedRef.current = true;
      stopLoop();
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      removeVisibilityListener?.();
      if (resizeRafRef.current) {
        cancelAnimationFrame(resizeRafRef.current);
        resizeRafRef.current = 0;
      }
      resizeObsRef.current?.disconnect();
      resizeObsRef.current = null;
      visibilityObsRef.current?.disconnect();
      visibilityObsRef.current = null;
      runtimeRef.current?.dispose();
      runtimeRef.current = null;
      releaseWebGlSlot(instanceIdRef.current);
      instanceIdRef.current = null;
    };
  }, [applyUniforms, disabled, mode, quality, renderNow, startLiquidBurst, stopLoop, syncLoopState]);

  if (disabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: mode === "glow" ? -3 : 0,
        width: mode === "glow" ? "calc(100% + 6px)" : "100%",
        height: mode === "glow" ? "calc(100% + 6px)" : "100%",
        left: mode === "glow" ? -3 : 0,
        top: mode === "glow" ? -3 : 0,
        pointerEvents: "none",
        zIndex: mode === "glow" ? -1 : mode === "liquid" ? 2 : 1,
        borderRadius: "inherit",
        mixBlendMode: mode === "glow" ? "screen" : mode === "liquid" ? "screen" : "normal",
        transform: "translateZ(0)",
      }}
    />
  );
}
