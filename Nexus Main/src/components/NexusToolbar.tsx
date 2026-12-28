import React, { lazy, Suspense } from "react";
import { AnimatePresence } from "framer-motion";
import {
  FullWidthToolbarLayout,
  IslandToolbarLayout,
  SpotlightToolbarLayout,
} from "./toolbar/ToolbarLayouts";
import { useNexusToolbarModel } from "./toolbar/useNexusToolbarModel";

const CommandPanel = lazy(() =>
  import("./toolbar/CommandPanel").then((m) => ({ default: m.CommandPanel })),
);

export function NexusToolbar({
  commandsOnly,
  sidebarNavigation,
  spotlightMode: forceSpotlight,
  setView,
  activeView,
  availableViews,
}: {
  commandsOnly?: boolean;
  sidebarNavigation?: boolean;
  spotlightMode?: boolean;
  setView?: (v: any) => void;
  activeView?: string;
  availableViews?: string[];
}) {
  const {
    t,
    rgb,
    terminal,
    motionRuntime,
    inputRef,
    islandRef,
    expanded,
    setExpanded,
    panelOpen,
    setPanelOpen,
    search,
    setSearch,
    selIdx,
    setSelIdx,
    isSpotlight,
    isFullWidth,
    isBottom,
    reducedMotion,
    activeToolbarView,
    pendingTasks,
    doneTasks,
    overdueReminders,
    timeStr,
    islandCompact,
    islandWidth,
    list,
    handleKey,
    runItem,
    togglePin,
    isPinned,
    pinnedCommands,
    recentCommands,
    viewItems,
  } = useNexusToolbarModel({ forceSpotlight, setView, activeView, availableViews });

  const panel = (
    <Suspense fallback={null}>
      <AnimatePresence>
      {panelOpen && <CommandPanel
        key="spotlight"
        runtime={motionRuntime}
        t={t}
        rgb={rgb}
        search={search}
        setSearch={setSearch}
        views={viewItems.map(item => item.id)}
        list={list}
        selIdx={selIdx}
        setSelIdx={setSelIdx}
        onClose={() => {
          setPanelOpen(false);
          setExpanded(false);
        }}
        onKeyDown={handleKey}
        inputRef={inputRef}
        onSelectItem={runItem}
        onTogglePin={togglePin}
        isPinned={isPinned}
        pinnedCommands={pinnedCommands}
        recentCommands={recentCommands}
      />}
      </AnimatePresence>
    </Suspense>
  );

  const common = {
    sidebarNavigation, isBottom, t, rgb, pendingTasks, doneTasks, overdueReminders,
    timeStr, terminal, panelOpen, setPanelOpen, setExpanded, setView, motionRuntime,
    reducedMotion, activeView: activeToolbarView, viewItems,
  };
  return <>
    {!commandsOnly && (isSpotlight ? <SpotlightToolbarLayout {...common} /> :
      isFullWidth ? <FullWidthToolbarLayout {...common} /> :
      <IslandToolbarLayout {...common} islandRef={islandRef} islandWidth={islandWidth}
        expanded={expanded} islandCompact={islandCompact} />)}
    {panel}
  </>;
}
