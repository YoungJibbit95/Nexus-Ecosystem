import { mainViewLabel } from "../../app/mainViewLabel";
import React from "react";
import { Search } from "lucide-react";
import { motion } from "framer-motion";
import { Glass } from "../Glass";
import { VIEW_ITEMS, type ToolbarViewItem, type ViewId } from "./constants";
import { TOOLBAR_LAYOUT_CONFIG } from "./layoutConfig";
import {
  FullWidthToolbarBrand,
  IslandToolbarBrand,
  SpotlightToolbarBrand,
  ToolbarCommandTrigger,
  ToolbarNavChip,
  ToolbarOverflowButton,
  ToolbarStatusCluster,
  ToolbarTerminalButton,
} from "./ToolbarPrimitives";
import { getMotionFamilyRuntime } from "../../lib/motionEngine";

type ToolbarTheme = any;

type TerminalState = {
  isOpen: boolean;
  setOpen: (open: boolean) => void;
};

function CommandSearch({ open }: { open: () => void }) {
  return <button type="button" className="nx-dock-search" aria-label="Workspace durchsuchen und Befehle öffnen" onClick={open}>
    <Search size={16} aria-hidden="true" /><span>Suchen und Befehle</span>
  </button>;
}

type SharedLayoutProps = {
  sidebarNavigation?: boolean;
  isBottom: boolean;
  t: ToolbarTheme;
  rgb: string;
  pendingTasks: number;
  doneTasks: number;
  overdueReminders: number;
  timeStr: string;
  terminal: TerminalState;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  setExpanded: (expanded: boolean) => void;
  setView?: (v: any) => void;
  motionRuntime: any;
  activeView?: ViewId;
  viewItems?: ToolbarViewItem[];
};

type IslandToolbarLayoutProps = SharedLayoutProps & {
  reducedMotion: boolean;
  islandRef: React.RefObject<HTMLDivElement>;
  islandWidth: number;
  expanded: boolean;
  islandCompact: boolean;
};

type SpotlightToolbarLayoutProps = SharedLayoutProps & {
  reducedMotion: boolean;
};

const useElementWidth = () => {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = React.useState(0);

  React.useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const update = () => setWidth(node.clientWidth || 0);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
};

export function FullWidthToolbarLayout(props: SharedLayoutProps) {
  const {
    isBottom,
    t,
    rgb,
    pendingTasks,
    doneTasks,
    overdueReminders,
    timeStr,
    terminal,
    setPanelOpen,
    setExpanded,
    setView,
    activeView,
  } = props;

  const fullCfg = TOOLBAR_LAYOUT_CONFIG.fullWidth;
  const { ref, width } = useElementWidth();
  const navItems = props.viewItems?.length ? props.viewItems : VIEW_ITEMS;
  const measuredWidth =
    width > 0
      ? width
      : typeof window !== "undefined"
        ? window.innerWidth
        : 1280;
  const compactShell = measuredWidth < 900;
  const horizontalPadding = compactShell ? 10 : 14;
  const railGap = compactShell ? 8 : 12;
  const leftRailPx = Math.round(
    Math.max(
      compactShell ? 112 : 124,
      Math.min(
        measuredWidth * (compactShell ? 0.12 : 0.11),
        compactShell ? 144 : 168,
      ),
    ),
  );
  const rightRailPx = Math.round(
    Math.max(
      compactShell ? 176 : 190,
      Math.min(
        measuredWidth * (compactShell ? 0.19 : 0.16),
        compactShell ? 210 : 234,
      ),
    ),
  );
  const gridReserved =
    leftRailPx + rightRailPx + horizontalPadding * 2 + railGap * 2;
  const centerWidth = Math.max(260, measuredWidth - gridReserved);
  const navGap = 5;
  const navCount = navItems.length;
  const regularPerItem = 86;
  const densePerItem = 70;
  const compactPerItem = 34;
  const neededRegular = navCount * regularPerItem + (navCount - 1) * navGap;
  const neededDense = navCount * densePerItem + (navCount - 1) * navGap;
  const neededCompact = navCount * compactPerItem + (navCount - 1) * navGap;
  const navCompact = centerWidth < neededDense;
  const navDense = !navCompact && centerWidth < neededRegular;
  const statusCompact = compactShell || centerWidth < neededRegular + 90;
  const showStatusTime = !statusCompact && measuredWidth >= 1560;
  const shouldCenterNav =
    centerWidth >=
    (navCompact ? neededCompact : navDense ? neededDense : neededRegular) + 12;
  const brandCompact = compactShell || measuredWidth < 1220;

  return (
    <div
      ref={ref}
      style={{ position: "relative", width: "100%", overflow: "visible" }}
    >
      <Glass
        type="modal"
        className="nx-toolbar-surface nx-toolbar-surface--full"
        disablePulse
        style={{
          width: "100%",
          height: fullCfg.height,
          borderRadius: 0,
          borderTop: isBottom ? "1px solid var(--nx-v6-line, rgba(255,255,255,0.08))" : undefined,
          borderBottom: !isBottom
            ? "1px solid var(--nx-v6-line, rgba(255,255,255,0.08))"
            : undefined,
          padding: `0 ${horizontalPadding}px`,
          overflow: "visible",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "grid",
            gridTemplateColumns: `${leftRailPx}px minmax(0,1fr) ${rightRailPx}px`,
            alignItems: "center",
            gap: railGap,
            minWidth: 0,
          }}
        >
          <div
            style={{
              minWidth: 0,
              width: `${leftRailPx}px`,
              maxWidth: "100%",
              flexBasis: `${leftRailPx}px`,
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-start",
              overflow: "hidden",
            }}
          >
            <FullWidthToolbarBrand
              t={t}
              rgb={rgb}
              compact={brandCompact}
              offset={fullCfg.logoOffset}
            />
          </div>

          {props.sidebarNavigation ? <CommandSearch open={() => setPanelOpen(true)} /> : <div
            className="nx-toolbar-view-rail"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: shouldCenterNav ? "center" : "flex-start",
              gap: navGap,
              minWidth: 0,
              flex: 1,
              overflowX: "auto",
              overflowY: "hidden",
              height: "100%",
              padding: "0 8px",
              overscrollBehaviorX: "contain",
            }}
          >
            {navItems.map((item) => (
              <ToolbarNavChip
                key={item.id}
                label={mainViewLabel(item.id, item.label)}
                color={item.color}
                icon={item.icon}
                compact={navCompact}
                dense={navDense}
                active={activeView === item.id}
                onClick={() => setView?.(item.id)}
              />
            ))}
          </div>}

          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: compactShell ? 6 : 8,
              minWidth: 0,
              width: `${rightRailPx}px`,
              maxWidth: "100%",
              flexBasis: `${rightRailPx}px`,
              flexShrink: 0,
              overflow: "hidden",
              paddingBottom: 2,
            }}
          >
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: statusCompact ? 8 : 10,
                padding: "0 2px",
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  fontSize: statusCompact ? 10 : 11,
                  fontWeight: 800,
                  color: pendingTasks > 0 ? "#ff9f0a" : "inherit",
                  opacity: pendingTasks > 0 ? 1 : 0.58,
                  whiteSpace: "nowrap",
                }}
              >
                {statusCompact ? `T ${pendingTasks}` : `Offen ${pendingTasks}`}
              </span>
              <span
                style={{
                  fontSize: statusCompact ? 10 : 11,
                  fontWeight: 800,
                  color: doneTasks > 0 ? "#30d158" : "inherit",
                  opacity: doneTasks > 0 ? 1 : 0.52,
                  whiteSpace: "nowrap",
                }}
              >
                {statusCompact ? `✓ ${doneTasks}` : `Done ${doneTasks}`}
              </span>
              <span
                style={{
                  fontSize: statusCompact ? 10 : 11,
                  fontWeight: 800,
                  color: overdueReminders > 0 ? "#ff453a" : "inherit",
                  opacity: overdueReminders > 0 ? 1 : 0.58,
                  whiteSpace: "nowrap",
                }}
              >
                {statusCompact
                  ? `D ${overdueReminders}`
                  : `Due ${overdueReminders}`}
              </span>
              {showStatusTime ? (
                <span
                  style={{
                    fontSize: 10,
                    opacity: 0.44,
                    fontFamily: "monospace",
                    whiteSpace: "nowrap",
                  }}
                >
                  {timeStr}
                </span>
              ) : null}
            </div>

            <ToolbarTerminalButton
              t={t}
              active={terminal.isOpen}
              onClick={() => terminal.setOpen(!terminal.isOpen)}
              offset={fullCfg.actionButtonOffset.terminal}
            />

            {!props.sidebarNavigation && <ToolbarCommandTrigger
              t={t}
              condensed={compactShell || statusCompact}
              onClick={() => {
                setPanelOpen(true);
                setExpanded(true);
              }}
            />}

            <ToolbarOverflowButton
              t={t}
              onClick={() => {
                if (setView) {
                  setView("settings");
                  setPanelOpen(false);
                  setExpanded(false);
                  return;
                }
                setPanelOpen(true);
                setExpanded(true);
              }}
            />
          </div>
        </div>
      </Glass>

    </div>
  );
}

export function IslandToolbarLayout(props: IslandToolbarLayoutProps) {
  const {
    isBottom,
    t,
    rgb,
    pendingTasks,
    doneTasks,
    overdueReminders,
    timeStr,
    terminal,
    panelOpen,
    setPanelOpen,
    setExpanded,
    reducedMotion,
    islandRef,
    islandWidth,
    expanded,
    islandCompact,
    setView,
    motionRuntime,
    activeView,
  } = props;

  const islandCfg = TOOLBAR_LAYOUT_CONFIG.island;
  const width = islandWidth || 620;
  const visibleNavItems = props.viewItems?.length ? props.viewItems : VIEW_ITEMS;
  const compactStatus = !expanded || islandCompact || width < 1220;
  const showIslandTime = expanded && !compactStatus && width >= 1320;
  const toolbarMotion = getMotionFamilyRuntime(motionRuntime, "toolbar");

  return (
    <div
      className="nx-toolbar-island-frame"
      style={{
        display: "flex",
        justifyContent: "center",
        padding: isBottom ? "0 0 1px" : "1px 0 0",
        width: "100%",
        minWidth: 0,
      }}
    >
      <motion.div
        className="nx-toolbar-island-dock"
        onFocusCapture={(event) => { if (event.target.matches(":focus-visible")) setExpanded(true); }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(":hover") && !panelOpen) setExpanded(false);
        }}
        ref={islandRef}
        animate={{
          width: props.sidebarNavigation ? 660 : islandCfg.expandedWidth,
          height: islandCfg.expandedHeight,
        }}
        transition={
          reducedMotion
            ? {
                duration: 0,
              }
            : toolbarMotion.transition
        }
        style={{
          position: "relative",
          maxWidth: "calc(100% - 8px)",
          flexShrink: 1,
        }}
      >
        <Glass
          type="modal"
          className="nx-toolbar-surface nx-toolbar-surface--island"
          disablePulse
          style={{
            width: "100%",
            height: "100%",
            borderRadius: 22,
            padding: islandCfg.glassPaddingExpanded,
            overflow: "visible",
            border: `1px solid rgba(${rgb},${expanded ? 0.26 : 0.16})`,
            background:
              t.mode === "dark"
                ? "linear-gradient(135deg, rgba(12,14,22,0.88), rgba(18,20,32,0.76))"
                : "linear-gradient(135deg, rgba(255,255,255,0.9), rgba(243,247,255,0.82))",
          }}
          onMouseEnter={() => setExpanded(true)}
          onMouseLeave={() => {
            if (!panelOpen && !islandRef.current?.querySelector(":focus-visible")) setExpanded(false);
          }}
        >
          <div
            className="nx-island-content"
            style={{
              width: "100%",
              height: "100%",
              display: "grid",
              gridTemplateColumns: "auto minmax(0,1fr) auto",
              alignItems: "center",
              columnGap: islandCfg.glassGapExpanded,
              minWidth: 0,
            }}
          >
            <IslandToolbarBrand
              t={t}
              rgb={rgb}
              compact={islandCompact}
              offset={islandCfg.brandOffset}
            />

            {props.sidebarNavigation ? <CommandSearch open={() => setPanelOpen(true)} /> : <nav className="nx-toolbar-view-rail" aria-label="Ansichten">
              {visibleNavItems.map((item) => (
                <ToolbarNavChip
                  key={item.id}
                  label={mainViewLabel(item.id, item.label)}
                  color={item.color}
                  icon={item.icon}
                  compact={width < 1080}
                  dense
                  active={activeView === item.id}
                  onClick={() => setView?.(item.id)}
                />
              ))}
            </nav>}

            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: 5,
                flexShrink: 0,
                minWidth: 0,
                width: "max-content",
                maxWidth: "100%",
                paddingBottom: 2,
                position: "relative",
                zIndex: 2,
              }}
            >
              <ToolbarStatusCluster
                t={t}
                pendingTasks={pendingTasks}
                doneTasks={doneTasks}
                overdueReminders={overdueReminders}
                timeStr={timeStr}
                compact={compactStatus}
                showTime={showIslandTime}
                offset={islandCfg.statusOffset}
              />

              <ToolbarTerminalButton
                t={t}
                active={terminal.isOpen}
                onClick={() => terminal.setOpen(!terminal.isOpen)}
                offset={islandCfg.actionButtonOffset.terminal}
              />

              {!props.sidebarNavigation && <ToolbarCommandTrigger
                t={t}
                condensed={compactStatus}
                onClick={() => {
                  setPanelOpen(true);
                  setExpanded(true);
                }}
              />}
            </div>
          </div>
        </Glass>

      </motion.div>
    </div>
  );
}

export function SpotlightToolbarLayout(props: SpotlightToolbarLayoutProps) {
  const {
    isBottom,
    t,
    rgb,
    setPanelOpen,
    setExpanded,
  } = props;

  return (
    <>
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          padding: isBottom ? "0 0 8px" : "8px 0 0",
        }}
      >
        <button
          onClick={() => {
            setPanelOpen(true);
            setExpanded(true);
          }}
          style={{
            border: `1px solid rgba(${rgb},0.3)`,
            background: `linear-gradient(135deg, rgba(${rgb},0.2), rgba(${rgb},0.08))`,
            color: t.accent,
            borderRadius: 12,
            padding: "7px 14px",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            boxShadow: `0 8px 24px rgba(${rgb},0.25)`,
            whiteSpace: "nowrap",
          }}
        >
          <SpotlightToolbarBrand t={t} rgb={rgb} />
          <span style={{ opacity: 0.68, fontWeight: 600 }}>Shift x2</span>
        </button>
      </div>

    </>
  );
}
