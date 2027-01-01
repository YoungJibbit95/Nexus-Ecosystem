import React, { useMemo, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { useApp } from "../store/appStore";
import { shallow } from 'zustand/shallow';
import { useActiveViewCommandScope } from '../app/ViewCommandScope';
import { useTheme } from "../store/themeStore";
import { hexToRgb } from "../lib/utils";
import { useRenderSurfaceBudget } from "../render/useRenderSurfaceBudget";
import { useSurfaceMotionRuntime } from "../render/useSurfaceMotionRuntime";
import { SNAP_ROW_HEIGHT } from "./dashboard/dashboardLayout";
import { DashboardOverview } from "./product/DashboardOverview";
import { DashboardWidgetGridSection } from "./dashboard/DashboardWidgetGridSection";
import { DashboardEditActionBar } from "./dashboard/DashboardEditActionBar";
import { asObjectArray } from "./dashboard/dashboardViewUtils";
import { buildDashboardWidgetContent } from "./dashboard/widgetContent";
import { useDashboardLayoutEditing } from "./dashboard/useDashboardLayoutEditing";
import { useDashboardDerivedData } from "./dashboard/useDashboardDerivedData";
import "./dashboard/dashboard.css";
import "./dashboard/daily.css";
import "./notes/mainCapture.css";

export function DashboardView({ setView, prefetch }: { setView?: (v: string) => void; prefetch?: (view: 'calendar' | 'flux') => void }) {
  const t = useTheme();
  const active = useActiveViewCommandScope();
  const scroller = React.useRef<HTMLDivElement>(null);
  const lastScroll = React.useRef(0);
  // WebKit can reset scrollTop when Activity hides a retained dashboard.
  React.useLayoutEffect(() => {
    const pane = scroller.current;
    if (!active || !pane) return;
    if (lastScroll.current > 0) pane.scrollTop = lastScroll.current;
    const remember = () => { lastScroll.current = pane.scrollTop; };
    pane.addEventListener("scroll", remember, { passive: true });
    return () => pane.removeEventListener("scroll", remember);
  }, [active]);
  const {
    notes: rawNotes,
    tasks: rawTasks,
    codes: rawCodes,
    reminders: rawReminders,
    activities: rawActivities,
  } = useApp(state => ({
    notes: state.notes, tasks: state.tasks, codes: state.codes,
    reminders: state.reminders, activities: state.activities,
  }), shallow);
  const notes = useMemo(() => asObjectArray<any>(rawNotes), [rawNotes]);
  const tasks = useMemo(() => asObjectArray<any>(rawTasks), [rawTasks]);
  const codes = useMemo(() => asObjectArray<any>(rawCodes), [rawCodes]);
  const reminders = useMemo(() => asObjectArray<any>(rawReminders), [rawReminders]);
  const activities = useMemo(() => asObjectArray<any>(rawActivities), [rawActivities]);
  const rgb = hexToRgb(t.accent);

  const [editLayout, setEditLayout] = useState(false);

  const {
    gridRef,
    layoutLocked,
    setLayoutLocked,
    layoutHistory,
    layoutFuture,
    presetMenuOpen,
    setPresetMenuOpen,
    dragState,
    visibleWidgets,
    hiddenWidgets,
    draggedWidget,
    dropCell,
    dragWidgetId,
    beginPointerDrag,
    setSpan,
    setWidgetGrid,
    toggleWidget,
    resetLayout,
    undoLayoutChange,
    redoLayoutChange,
    applyLayoutPreset,
  } = useDashboardLayoutEditing(editLayout);

  const contentRenderDecision = useRenderSurfaceBudget({
    id: "dashboard-content",
    surfaceClass: "panel-surface",
    effectClass: "backdrop",
    interactionState: "idle",
    visibilityState: active ? 'visible' : 'hidden',
    budgetPriority: "normal",
    areaHint: 980,
    motionClassHint: "content",
    transformOwnerHint: "surface",
    filterOwnerHint: "surface",
    opacityOwnerHint: "surface",
  });

  const contentSurfaceMotion = useSurfaceMotionRuntime(contentRenderDecision, {
    family: "content",
  });

  const reducedMotion =
    Boolean(t.qol?.reducedMotion) ||
    contentSurfaceMotion.capability === "static-safe" ||
    contentSurfaceMotion.complexity === "none";

  const contentMotion = useMemo(
    () => ({
      allowEntry: contentSurfaceMotion.allowEntry && !reducedMotion,
      allowHover: contentSurfaceMotion.allowHover && !reducedMotion,
      allowStagger: contentSurfaceMotion.allowStagger && !reducedMotion,
      hoverLiftPx: Math.max(0.6, contentSurfaceMotion.hoverLiftPx),
      hoverScale: Math.max(1.002, contentSurfaceMotion.hoverScale),
      transition: contentSurfaceMotion.transition,
      timings: {
        transformMs: Math.max(150, contentSurfaceMotion.timings.transformMs),
        materialMs: Math.max(136, contentSurfaceMotion.timings.materialMs),
        materialDelayMs: reducedMotion
          ? 0
          : Math.max(10, contentSurfaceMotion.timings.materialDelayMs),
        easing: contentSurfaceMotion.timings.easing,
        framerEase: contentSurfaceMotion.timings.framerEase,
      },
    }),
    [contentSurfaceMotion, reducedMotion],
  );

  const widgetEntryDelayMs = contentMotion.allowStagger ? 24 : 12;
  const contentFramerEase = contentMotion.timings.framerEase;

  const visible = useMemo(() => new Set(visibleWidgets.map(widget => widget.id)), [visibleWidgets]);
  const {
    doneTasks, pendingTasks, openReminderCount, overdueReminders, pinnedNotes, recentActivity,
    noteSpark, taskSpark, recentNotes, urgentReminders, tasksByStatus, actIcon, actColor,
  } = useDashboardDerivedData({ notes, tasks, reminders, activities, visible, accent: t.accent, accent2: t.accent2 });
  const { widgetContent, widgetContentBuildError } = useMemo(() => {
    try {
      const widgetContent = buildDashboardWidgetContent({
        visible, theme: t, setView, notes, tasks, codes, recentNotes, urgentReminders,
        recentActivity, noteSpark, taskSpark, pinnedNotes, doneTasks, pendingTasks, openReminderCount, overdueReminders,
        tasksByStatus, actIcon, actColor, accentRgb: rgb,
      });
      return { widgetContent, widgetContentBuildError: null };
    } catch (error) {
      console.error("[Dashboard] widget content render failed", error);
      return { widgetContent: {}, widgetContentBuildError: error instanceof Error ? error.message : String(error || "unknown") };
    }
  }, [visible, t, setView, notes, tasks, codes, recentNotes, urgentReminders, recentActivity,
    noteSpark, taskSpark, pinnedNotes, doneTasks, pendingTasks, openReminderCount, overdueReminders, tasksByStatus, actIcon, actColor, rgb]);

  return (
    <div className="nx-dashboard-layout">
      <div
        ref={scroller}
        className="nx-dashboard-v6 nx-release-view h-full overflow-y-auto custom-scrollbar"
        style={{ padding: "10px 14px 16px", position: "relative" }}
      >
        <div
          style={{
            maxWidth: 1440,
            margin: "0 auto",
          }}
        >
          <DashboardOverview prefetch={prefetch} navigate={setView} editLayout={editLayout} onEditLayout={() => setEditLayout(value => !value)} />
          {widgetContentBuildError && <div role="alert"><p>Widgets konnten nicht vollständig angezeigt werden.</p><button type="button" onClick={resetLayout}>Widget-Layout zurücksetzen</button></div>}

          <DashboardWidgetGridSection
            gridRef={gridRef}
            visibleWidgets={visibleWidgets}
            hiddenWidgets={hiddenWidgets}
            snapRowHeight={SNAP_ROW_HEIGHT}
            contentMotion={contentMotion}
            contentFramerEase={contentFramerEase}
            widgetEntryDelayMs={widgetEntryDelayMs}
            dragState={dragState as any}
            dragWidgetId={dragWidgetId}
            dropCell={dropCell}
            draggedWidget={draggedWidget}
            editLayout={editLayout}
            layoutLocked={layoutLocked}
            beginPointerDrag={beginPointerDrag as any}
            swapWidgets={(source, target) => setWidgetGrid(source.id, target, source, target.id)}
            setSpan={setSpan}
            toggleWidget={toggleWidget}
            t={t}
            rgb={rgb}
            widgetContent={widgetContent}
            resetLayout={resetLayout}
          />
        </div>
      </div>
      <AnimatePresence>
        <DashboardEditActionBar
          editLayout={editLayout}
          contentMotion={contentMotion}
          contentFramerEase={contentFramerEase}
          t={t}
          rgb={rgb}
          layoutLocked={layoutLocked}
          setLayoutLocked={setLayoutLocked}
          undoLayoutChange={undoLayoutChange}
          redoLayoutChange={redoLayoutChange}
          layoutHistoryCount={layoutHistory.length}
          layoutFutureCount={layoutFuture.length}
          presetMenuOpen={presetMenuOpen}
          setPresetMenuOpen={setPresetMenuOpen}
          applyLayoutPreset={applyLayoutPreset}
          resetLayout={resetLayout}
          setEditLayout={setEditLayout}
        />
      </AnimatePresence>
    </div>
  );
}
