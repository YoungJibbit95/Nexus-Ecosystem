import React from "react";
import type { Theme } from "../store/themeStore";
import type { MotionRuntime } from "../lib/motionEngine";
import type { displayPolicy } from "../lib/displayPolicy";
import { useSurfaceMode } from "../lib/useDisplayPolicy";
import { resourceIcons } from "../components/mobile/resourceIcons";
import "./mobile.css";

type Props = {
  theme: Theme;
  motionRuntime: MotionRuntime;
  motionCssVars: React.CSSProperties;
  backgroundStyles: React.CSSProperties;
  effects: ReturnType<typeof displayPolicy>["effects"];
  accentRgb: string;
  accent2Rgb: string;
  fontSize: string;
  children: React.ReactNode;
};

export function MobileShellLayout({
  theme: t,
  motionRuntime,
  motionCssVars,
  backgroundStyles,
  effects,
  accentRgb,
  accent2Rgb,
  fontSize,
  children,
}: Props) {
  useSurfaceMode(t.mode === "light");
  const glass = t.glassmorphism;
  const full = effects === "full";
  const frosted = full && glass.panelRenderer === "blur" && glass.frostedGlass && t.blur.panelBlur > 0;
  const glow = full && t.glow.mode !== "off" ? Math.min(1, Math.max(0, t.glow.intensity)) : 0;
  const animated = full && !motionRuntime.reduced && (t.background.mode === "animated-gradient" || t.background.animated);
  return (
    <div
      className="nx-app-shell nx-motion-root"
      data-mode={t.mode}
      data-nx-effects={effects}
      data-nx-frosted={frosted}
      data-nx-motion-profile={motionRuntime?.profile || "balanced"}
      data-nx-motion-reduced={motionRuntime?.reduced ? "1" : "0"}
      style={{
        ...motionCssVars,
        ["--nx-brand" as string]: t.accent,
        ["--nx-notes-hue" as string]: resourceIcons.notes.color,
        ["--nx-tasks-hue" as string]: resourceIcons.tasks.color,
        ["--nx-dock-blur" as string]: Math.min(8, t.blur.panelBlur) + "px",
        ["--nx-dock-glow" as string]: glow
          ? `0 0 ${Math.min(12, t.glow.radius)}px rgba(${accentRgb},${0.21 * glow})`
          : "none",
        ["--nx-view-ms" as string]: Math.min(210, Math.max(110, motionRuntime.quickMs)) + "ms",
        display: "flex",
        flexDirection: "column",
        width: "var(--nx-mobile-vw, 100vw)",
        minWidth: "var(--nx-mobile-vw, 100vw)",
        maxWidth: "var(--nx-mobile-vw, 100vw)",
        height: "var(--nx-mobile-vh, 100dvh)",
        minHeight: "var(--nx-mobile-vh, 100dvh)",
        maxHeight: "var(--nx-mobile-vh, 100dvh)",
        overflow: "hidden",
        position: "relative",
        color: t.mode === "dark" ? "#fff" : "#0a0a0a",
        ...backgroundStyles,
        // Keep the theme's colours without repainting a viewport-sized gradient every frame.
        animation: "none",
        backgroundSize: "100% 100%",
        fontSize,
      }}
    >
      {full && (
        <div
          aria-hidden
          className="nx-ambient"
          data-animated={animated}
          style={{
            backgroundImage: `radial-gradient(ellipse at 12% 0%, rgba(${accentRgb},.30), transparent 49%),
              radial-gradient(ellipse at 95% 100%, rgba(${accent2Rgb},.22), transparent 46%)`,
          }}
        />
      )}
      <div
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          flexDirection: "column",
          width: "100%",
          height: "100%",
          minHeight: 0,
        }}
      >
        {children}
      </div>
    </div>
  );
}
