import React, { Suspense } from "react";
import { motion, MotionConfig } from "framer-motion";
import "./workspaceControls.css";
import { Sidebar, type View } from "../components/Sidebar";
import { TitleBar } from "../components/TitleBar";
import { hexToRgb } from "../lib/utils";
import { buildAppShellSurfaceTokens, buildBackgroundLayers, buildPanelSurfaceTokens } from "../lib/visualUtils";
import { NexusTerminal, NexusToolbar } from "./viewPreload";
import { getNexusViewManifest } from "@nexus/core";

type ViewGuardState = {
  checking: boolean;
  blockedView: string | null;
  requiredTier: string | null;
  reason: string | null;
};

type Props = {
  theme: any;
  lowPowerMode: boolean;
  motionCssVars: React.CSSProperties;
  accentRgb: string;
  accent2Rgb: string;
  sidebarLeft: boolean;
  sidebarAutoHideEnabled: boolean;
  sidebarExpanded: boolean;
  effectiveSidebarWidth: number;
  toolbarBottom: boolean;
  toolbarVisible: boolean;
  terminalOpen: boolean;
  view: View;
  availableViews: View[];
  viewGuardState: ViewGuardState;
  motionRuntime: any;
  showDiagnosticsButton?: boolean;
  releaseId?: string | null;
  bootNotice?: string | null;
  authenticated?: boolean;
  logoutPending?: boolean;
  onRequestViewChange: (viewId: View | string) => void;
  onPrefetchView: (viewId: View) => void;
  onSidebarAutoPeek: (next: boolean) => void;
  onOpenDiagnostics?: () => void;
  onLogout?: () => void;
  mainViewNode: React.ReactNode;
};

export function MainShellLayout({
  theme: t,
  lowPowerMode,
  motionCssVars,
  accentRgb,
  accent2Rgb,
  sidebarLeft,
  sidebarAutoHideEnabled,
  sidebarExpanded,
  effectiveSidebarWidth,
  toolbarBottom,
  toolbarVisible,
  terminalOpen,
  view,
  availableViews,
  viewGuardState,
  motionRuntime,
  showDiagnosticsButton = false,
  releaseId = null,
  bootNotice = null,
  authenticated = false,
  logoutPending = false,
  onRequestViewChange,
  onPrefetchView,
  onSidebarAutoPeek,
  onOpenDiagnostics,
  onLogout,
  mainViewNode,
}: Props) {
  const isDark = t.mode === "dark";
  const [responsiveShellMode, setResponsiveShellMode] = React.useState<
    "desktop" | "compact" | "narrow"
  >(() => {
    if (typeof window === "undefined") return "desktop";
    if (window.innerWidth <= 760) return "narrow";
    if (window.innerWidth <= 980) return "compact";
    return "desktop";
  });
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const compactQuery = window.matchMedia("(max-width: 980px)");
    const narrowQuery = window.matchMedia("(max-width: 760px)");
    const syncResponsiveShellMode = () => {
      setResponsiveShellMode(
        narrowQuery.matches
          ? "narrow"
          : compactQuery.matches
            ? "compact"
            : "desktop",
      );
    };
    syncResponsiveShellMode();
    compactQuery.addEventListener("change", syncResponsiveShellMode);
    narrowQuery.addEventListener("change", syncResponsiveShellMode);
    return () => {
      compactQuery.removeEventListener("change", syncResponsiveShellMode);
      narrowQuery.removeEventListener("change", syncResponsiveShellMode);
    };
  }, []);
  const shellRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const shell = shellRef.current;
    const syncVisibility = () => shell?.toggleAttribute("data-art-paused", document.hidden);
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);
  const responsiveSidebarWidth =
    responsiveShellMode === "narrow"
      ? Math.min(effectiveSidebarWidth, 62)
      : responsiveShellMode === "compact"
        ? Math.min(effectiveSidebarWidth, 76)
        : effectiveSidebarWidth;
  const activeViewManifest = React.useMemo(
    () => getNexusViewManifest(view),
    [view],
  );
  const panelSurfaceTokens = React.useMemo(
    () =>
      buildPanelSurfaceTokens({
        mode: t.background?.panelBgMode || "glass",
        accent: t.accent,
        accent2: t.accent2,
        appBg: t.bg,
        colorMode: t.mode,
        backgroundVisibility: t.background?.overlayOpacity,
      }),
    [
      t.accent,
      t.accent2,
      t.background?.overlayOpacity,
      t.background?.panelBgMode,
      t.bg,
      t.mode,
    ],
  );
  const background = React.useMemo(
    () => buildBackgroundLayers(t.background, t.bg, t.mode),
    [t.background, t.bg, t.mode],
  );
  const appShellSurfaceTokens = React.useMemo(
    () =>
      buildAppShellSurfaceTokens({
        background: t.background,
        accent: t.accent,
        accent2: t.accent2,
        appBg: t.bg,
        colorMode: t.mode,
      }),
    [t.accent, t.accent2, t.background, t.bg, t.mode],
  );
  const backgroundVisibility = Math.max(
    0,
    Math.min(1, Number(t.background?.overlayOpacity) || 0),
  );
  const safeFontSize = Math.max(12, Math.min(18, Number(t.qol?.fontSize) || 14));
  const safePanelRadius = Math.max(4, Math.min(32, Number(t.visual?.panelRadius) || 14));
  const viewContract = activeViewManifest ?? {
    title: view === "diagnostics" ? "Diagnostics" : String(view),
    subtitle: "Lokaler Entwicklungs-View",
    category: "system",
    desktopMode: "diagnostics",
    mobileMode: "stack",
    defaultActionId: "inspect",
    actions: [],
    panels: [],
    shortcuts: [],
    statusSignals: ["debug"],
  };

  const toolbarEl = (
    <div
      className={toolbarVisible ? "nx-shell-toolbar-slot" : "nx-commands-only"}
      data-position={toolbarBottom ? "bottom" : "top"}
      style={{
        position: "relative",
        zIndex: 500,
        display: "flex",
        justifyContent: "center",
        padding: !toolbarVisible ? 0 : toolbarBottom ? "0 0 3px" : "3px 0 0",
        pointerEvents: "none",
        flexShrink: 0,
        minWidth: 0,
        maxWidth: "100%",
      }}
    >
      <div style={{ pointerEvents: "auto", width: "100%" }}>
        <Suspense fallback={null}>
          <NexusToolbar
            commandsOnly={!toolbarVisible}
            sidebarNavigation={!sidebarAutoHideEnabled && responsiveSidebarWidth >= 48}
            activeView={view}
            availableViews={availableViews}
            setView={(v: any) => {
              onRequestViewChange(v);
            }}
          />
        </Suspense>
      </div>
    </div>
  );

  return (
    <MotionConfig reducedMotion={t.qol?.reducedMotion || motionRuntime?.reduced ? "always" : "user"}>
    <div
      className="nx-app-shell nx-motion-root"
      ref={shellRef}
      data-nx-color-mode={t.mode}
      data-navigation-visible={toolbarVisible || (!sidebarAutoHideEnabled && responsiveSidebarWidth >= 48)}
      data-sidebar-style={t.sidebarStyle || "default"}
      data-panel-bg-mode={t.background?.panelBgMode || "glass"}
      data-app-bg-mode={t.background?.mode || "solid"}
      data-app-bg-animated={t.background?.animated ? "true" : "false"}
      data-nx-motion-profile={motionRuntime?.profile || "balanced"}
      data-nx-motion-reduced={t.qol?.reducedMotion || motionRuntime?.reduced ? "1" : "0"}
      data-responsive-shell={responsiveShellMode}
      style={{
        ...motionCssVars,
        ["--nx-font-size" as any]: `${safeFontSize}px`,
        ["--nx-radius" as any]: `${safePanelRadius}px`,
        ["--nx-panel-radius" as any]: `${safePanelRadius}px`,
        ["--nx-shell-accent-rgb" as any]: accentRgb,
        ["--nx-shell-accent2-rgb" as any]: accent2Rgb,
        ["--nx-panel-bg" as any]: panelSurfaceTokens.background,
        ["--nx-panel-bg-size" as any]:
          panelSurfaceTokens.backgroundSize || "100% 100%",
        ["--nx-panel-bg-blend" as any]:
          panelSurfaceTokens.backgroundBlendMode || "normal",
        ["--nx-app-root-bg" as any]: appShellSurfaceTokens.rootBackgroundColor,
        ["--nx-app-shell-aura-bg" as any]: appShellSurfaceTokens.auraBackground,
        ["--nx-app-shell-aura-opacity" as any]: appShellSurfaceTokens.auraOpacity,
        ["--nx-app-shell-grid-bg" as any]: appShellSurfaceTokens.gridBackground,
        ["--nx-app-shell-grid-opacity" as any]: appShellSurfaceTokens.gridOpacity,
        ["--nx-app-bg-animation-duration" as any]: `${Math.max(
          8,
          Math.min(42, Number(t.background?.animationSpeed || 4) * 4),
        )}s`,
        ["--nx-shell-window-bg" as any]: appShellSurfaceTokens.windowBackground,
        ["--nx-shell-window-aura-bg" as any]: appShellSurfaceTokens.windowAuraBackground,
        ["--nx-shell-window-grid-bg" as any]: appShellSurfaceTokens.windowGridBackground,
        ["--nx-shell-window-grid-opacity" as any]: appShellSurfaceTokens.windowGridOpacity,
        ["--nx-v6-surface" as any]: isDark
          ? `rgba(15, 23, 42, ${Math.max(0.2, 0.5 - backgroundVisibility * 0.28)})`
          : `rgba(255, 255, 255, ${Math.max(0.48, 0.78 - backgroundVisibility * 0.24)})`,
        ["--nx-v6-surface-strong" as any]: isDark
          ? `rgba(8, 13, 32, ${Math.max(0.26, 0.58 - backgroundVisibility * 0.26)})`
          : `rgba(248, 250, 252, ${Math.max(0.58, 0.9 - backgroundVisibility * 0.22)})`,
        ["--nx-calm-panel" as any]: isDark
          ? `rgba(255, 255, 255, ${0.028 + (1 - backgroundVisibility) * 0.04})`
          : `rgba(255, 255, 255, ${Math.max(0.5, 0.82 - backgroundVisibility * 0.25)})`,
        ["--nx-calm-panel-strong" as any]: isDark
          ? `rgba(255, 255, 255, ${0.045 + (1 - backgroundVisibility) * 0.05})`
          : `rgba(255, 255, 255, ${Math.max(0.62, 0.94 - backgroundVisibility * 0.24)})`,
        ["--nx-v6-line" as any]: isDark
          ? "rgba(255, 255, 255, 0.1)"
          : "rgba(15, 23, 42, 0.12)",
        ["--nx-v6-line-soft" as any]: isDark
          ? "rgba(255, 255, 255, 0.065)"
          : "rgba(15, 23, 42, 0.08)",
        ["--nx-v6-text" as any]: isDark
          ? "rgba(255, 255, 255, 0.92)"
          : "rgba(15, 23, 42, 0.94)",
        ["--nx-v6-muted" as any]: isDark
          ? "rgba(255, 255, 255, 0.62)"
          : "rgba(15, 23, 42, 0.66)",
        ["--nx-v6-faint" as any]: isDark
          ? "rgba(255, 255, 255, 0.4)"
          : "rgba(15, 23, 42, 0.48)",
        ["--nx-v6-control-text" as any]: isDark
          ? "rgba(255, 255, 255, 0.78)"
          : "rgba(15, 23, 42, 0.78)",
        ["--nx-v6-control-hover-text" as any]: isDark
          ? "rgba(255, 255, 255, 0.96)"
          : "rgba(15, 23, 42, 0.96)",
        ["--nx-v6-control-bg" as any]: isDark
          ? "rgba(255, 255, 255, 0.055)"
          : "rgba(15, 23, 42, 0.045)",
        ["--nx-v6-control-bg-hover" as any]: isDark
          ? "rgba(255, 255, 255, 0.07)"
          : "rgba(15, 23, 42, 0.065)",
        ["--nx-v6-strong-text" as any]: isDark
          ? "rgba(255, 255, 255, 0.9)"
          : "rgba(2, 6, 23, 0.94)",
        ["--nx-v6-primary-text" as any]: isDark
          ? "rgba(255, 255, 255, 0.96)"
          : "rgba(2, 6, 23, 0.94)",
        ["--nx-v6-grid-line-a" as any]: isDark
          ? "rgba(255, 255, 255, 0.042)"
          : "rgba(15, 23, 42, 0.045)",
        ["--nx-v6-grid-line-b" as any]: isDark
          ? "rgba(255, 255, 255, 0.032)"
          : "rgba(15, 23, 42, 0.032)",
        ["--nx-status-bar-bg" as any]: isDark
          ? "linear-gradient(180deg, rgba(255, 255, 255, 0.018), rgba(255, 255, 255, 0.01)), rgba(4, 6, 13, 0.2)"
          : "linear-gradient(180deg, rgba(255, 255, 255, 0.86), rgba(248, 250, 252, 0.76)), rgba(255, 255, 255, 0.38)",
        ["--nx-status-bar-border" as any]: isDark
          ? "rgba(255, 255, 255, 0.055)"
          : "rgba(15, 23, 42, 0.09)",
        ["--nx-status-text" as any]: isDark
          ? "rgba(255, 255, 255, 0.52)"
          : "rgba(15, 23, 42, 0.58)",
        ["--nx-status-strong-text" as any]: isDark
          ? "rgba(255, 255, 255, 0.72)"
          : "rgba(15, 23, 42, 0.78)",
        color: isDark ? "#f8f8fc" : "#111827",
        colorScheme: t.mode,
        ...background.base,
        fontSize: "var(--nx-font-size, 14px)",
      }}
    >
      {background.moving && <div aria-hidden="true" className="nx-moving-background" style={background.moving} />}
      <div
        aria-hidden="true"
        className="nx-ambient-layer"
        style={{
          background: lowPowerMode
            ? `radial-gradient(650px circle at 10% 14%, rgba(${accentRgb},0.1), transparent 55%),
               radial-gradient(580px circle at 88% 14%, rgba(${accent2Rgb},0.08), transparent 60%),
               linear-gradient(160deg, rgba(${accentRgb},0.08), rgba(${accent2Rgb},0.06))`
            : `
            radial-gradient(650px circle at 10% 14%, rgba(${accentRgb},0.2), transparent 55%),
            radial-gradient(580px circle at 88% 14%, rgba(${accent2Rgb},0.18), transparent 60%),
            radial-gradient(520px circle at 60% 95%, rgba(${accentRgb},0.14), transparent 65%)
          `,
        }}
      />

      <div
        className="nx-shell-window"
        style={{
          width: "calc(100% / var(--nx-ui-scale, 1))",
          height: "calc(100% / var(--nx-ui-scale, 1))",
          transform: "scale(var(--nx-ui-scale, 1))",
          transformOrigin: "top left",
          borderRadius: safePanelRadius,
          border:
            t.mode === "dark"
              ? "1px solid rgba(255,255,255,0.1)"
              : "1px solid rgba(0,0,0,0.085)",
          boxShadow:
            t.mode === "dark"
              ? "0 22px 56px rgba(0,0,0,0.46), 0 0 0 1px rgba(255,255,255,0.035) inset"
              : "0 18px 44px rgba(28,31,42,0.13), 0 0 0 1px rgba(255,255,255,0.54) inset",
        }}
      >
        <TitleBar
          showDiagnosticsButton={showDiagnosticsButton}
          onOpenDiagnostics={onOpenDiagnostics}
          releaseId={releaseId}
          authenticated={authenticated}
          logoutPending={logoutPending}
          onLogout={onLogout}
        />
        <div
          style={{
            display: "flex",
            flex: 1,
            overflow: "hidden",
            minHeight: 0,
            flexDirection: sidebarLeft ? "row" : "row-reverse",
            position: "relative",
          }}
        >
          <div
            className="nx-shell-sidebar-slot nx-motion-surface"
            style={{
              width: responsiveSidebarWidth,
              flexShrink: 0,
              height: "100%",
              transition: "width 220ms cubic-bezier(0.2, 0.8, 0.2, 1)",
              transitionDuration: `${motionRuntime.quickMs}ms`,
              overflow: "hidden",
              pointerEvents:
                sidebarAutoHideEnabled && !sidebarExpanded ? "none" : "auto",
            }}
            onMouseEnter={() => {
              if (sidebarAutoHideEnabled) onSidebarAutoPeek(true);
            }}
            onMouseLeave={() => {
              if (sidebarAutoHideEnabled) onSidebarAutoPeek(false);
            }}
          >
            <Sidebar
              view={view}
              availableViews={availableViews}
              forceCompact={responsiveShellMode !== "desktop"}
              onChange={(v: any) => {
                onRequestViewChange(v);
              }}
              onPrefetch={(v: any) => {
                onPrefetchView(v as View);
              }}
            />
          </div>
          {sidebarAutoHideEnabled && !sidebarExpanded ? (
            <div
              onMouseEnter={() => onSidebarAutoPeek(true)}
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                [sidebarLeft ? "left" : "right"]: 0,
                width: 14,
                zIndex: 55,
                cursor: "ew-resize",
                background: sidebarLeft
                  ? "linear-gradient(90deg, rgba(255,255,255,0.14), transparent)"
                  : "linear-gradient(270deg, rgba(255,255,255,0.14), transparent)",
                opacity: 0.48,
              }}
            />
          ) : null}
          <div
            style={{
              position: "absolute",
              top: 56,
              left: 12,
              right: 12,
              zIndex: 1200,
              pointerEvents: "none",
            }}
          >
            {bootNotice ? (
              <div
                style={{
                  pointerEvents: "none",
                  borderRadius: 10,
                  padding: "8px 10px",
                  fontSize: 12,
                  fontWeight: 760,
                  background:
                    t.mode === "dark"
                      ? "rgba(8,18,30,0.82)"
                      : "rgba(255,255,255,0.9)",
                  border: "1px solid rgba(251,191,36,0.38)",
                  color: t.mode === "dark" ? "#fde68a" : "#854d0e",
                  boxShadow: "0 8px 24px rgba(251,191,36,0.12)",
                }}
              >
                API laeuft im lokalen Safe-Start: {bootNotice}
              </div>
            ) : null}
            {viewGuardState.checking ? (
              <div
                style={{
                  pointerEvents: "none",
                  marginTop: bootNotice ? 8 : 0,
                  borderRadius: 10,
                  padding: "8px 10px",
                  fontSize: 12,
                  fontWeight: 700,
                  background:
                    t.mode === "dark"
                      ? "rgba(6,12,24,0.82)"
                      : "rgba(255,255,255,0.88)",
                  border: `1px solid rgba(${hexToRgb(t.accent)},0.34)`,
                  color: t.accent,
                  boxShadow: `0 8px 24px rgba(${hexToRgb(t.accent)},0.2)`,
                }}
              >
                Validiere View-Zugriff...
              </div>
            ) : null}
            {viewGuardState.blockedView ? (
              <div
                style={{
                  pointerEvents: "none",
                  marginTop: 8,
                  borderRadius: 10,
                  padding: "9px 10px",
                  fontSize: 12,
                  fontWeight: 700,
                  background: "rgba(255,69,58,0.14)",
                  border: "1px solid rgba(255,69,58,0.45)",
                  color: t.mode === "dark" ? "#ffd8d2" : "#5e1810",
                  boxShadow: "0 8px 26px rgba(255,69,58,0.18)",
                }}
              >
                View gesperrt: `{viewGuardState.blockedView}` erfordert Tier `
                {viewGuardState.requiredTier || "paid"}` (
                {viewGuardState.reason || "PAYWALL_BLOCKED"}).
              </div>
            ) : null}
          </div>
          <div
            className="nx-shell-workspace nx-motion-surface"
            style={{
              flex: 1,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              position: "relative",
              minHeight: 0,
              background:
                t.mode === "dark"
                  ? `rgba(7,8,13,${Math.max(0.045, 0.18 - backgroundVisibility * 0.12)})`
                  : `rgba(255,255,255,${Math.max(0.1, 0.28 - backgroundVisibility * 0.15)})`,
            }}
          >
            {!toolbarBottom ? toolbarEl : null}
            <motion.div
              initial={motionRuntime.pageInitial}
              animate={motionRuntime.pageAnimate}
              exit={motionRuntime.pageExit}
              transition={motionRuntime.pageTransition}
              style={{
                flex: 1,
                overflow: "hidden",
                height: "100%",
                minHeight: 0,
                position: "relative",
              }}
            >
              {mainViewNode}
            </motion.div>
            <Suspense fallback={null}>
              {terminalOpen ? (
                <NexusTerminal
                  availableViews={availableViews}
                  setView={(v: any) => {
                    onRequestViewChange(v);
                  }}
                />
              ) : null}
            </Suspense>
            {/*<div className="nx-app-status-bar" role="status" aria-live="polite">
              <div className="nx-status-chip nx-status-chip--strong">
                View: {viewContract.title}
              </div>
              <div className="nx-status-chip">
                Release: {releaseId || "local fallback"}
              </div>
              {viewGuardState.checking ? (
                <div className="nx-status-chip nx-status-chip--busy">
                  Zugriff wird geprueft
                </div>
              ) : null}
              {viewGuardState.blockedView ? (
                <div className="nx-status-chip nx-status-chip--danger">
                  Blockiert: {viewGuardState.blockedView}
                </div>
              ) : null}
            </div>*/}
            {toolbarBottom ? toolbarEl : null}
          </div>
        </div>
      </div>

      {!lowPowerMode && t.background.vignette ? (
        <div
          aria-hidden="true"
          style={{
            position: "fixed",
            inset: 0,
            pointerEvents: "none",
            zIndex: 1,
            background: `radial-gradient(circle at center, transparent 54%, rgba(0,0,0,${t.background.vignetteStrength * 0.56}) 100%)`,
          }}
        />
      ) : null}
    </div>
    </MotionConfig>
  );
}
