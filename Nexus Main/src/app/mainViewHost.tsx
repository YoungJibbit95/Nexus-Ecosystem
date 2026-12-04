import React, { Suspense } from "react";
import type { NexusResolvedViewCommand } from "@nexus/core";
import { routeShellCapture } from '@nexus/core/application/captureNavigation';
import { ApplicationCaptureSurface } from '@nexus/core/application/ApplicationCaptureSurface';
import { applicationCommands } from './applicationCommands';
import type { View } from "../components/Sidebar";
import { ViewErrorBoundary } from "../components/ViewErrorBoundary";
import { NexusV6ViewShell } from "./NexusV6ViewShell";
import { ViewCommandScope } from "./ViewCommandScope";
import {
  MAIN_FEATURE_FLAGS_VIEW_ID,
  isMainDevelopmentOnlyViewsEnabled,
  isMainDiagnosticsEnabled,
} from "./mainViewRegistry";
import {
  CanvasView,
  CalendarView,
  CodeView,
  DashboardView,
  DevToolsView,
  FeatureFlagsView,
  FilesView,
  FluxView,
  InfoView,
  NotesView,
  RenderDiagnosticsView,
  RemindersView,
  SettingsView,
  TasksView,
} from "./viewPreload";

type Props = {
  view: View;
  mountedViews: View[];
  availableViews: View[];
  reducedMotion: boolean;
  onRequestViewChange: (viewId: View | string) => void;
  onPrefetchView: (viewId: View) => void;
  onOpenWalkthrough: () => void;
};

const resetDashboardViewState = () => {
  try {
    localStorage.removeItem("nx-dashboard-layout-v3");
    localStorage.removeItem("nx-dashboard-layout-v2");
  } catch {}
};

const withViewBoundary = (
  viewId: View,
  node: React.ReactNode,
  opts?: { withDashboardReset?: boolean },
) => (
  <ViewErrorBoundary
    viewId={viewId}
    onReset={opts?.withDashboardReset ? resetDashboardViewState : undefined}
  >
    {node}
  </ViewErrorBoundary>
);

const mergeUniqueViews = (...groups: View[][]): View[] => {
  const ordered = groups.flat();
  const seen = new Set<View>();
  const result: View[] = [];
  for (const viewId of ordered) {
    if (seen.has(viewId)) continue;
    seen.add(viewId);
    result.push(viewId);
  }
  return result;
};

const MAIN_SHELL_COMMAND_IDS = new Set([
  "dashboard.quick-capture",
  "notes.new-note",
  "tasks.new-task",
  "calendar.new-calendar-item",
  "reminders.new-reminder",
]);

const renderActiveView = (
  viewId: View,
  onRequestViewChange: (viewId: View | string) => void,
  onOpenWalkthrough: () => void,
  onPrefetchView: (viewId: View) => void,
): React.ReactNode => {
  switch (viewId) {
    case "dashboard":
      return withViewBoundary(
        "dashboard",
        <DashboardView
          prefetch={onPrefetchView}
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
        { withDashboardReset: true },
      );
    case "calendar":
      return withViewBoundary(
        "calendar",
        <CalendarView
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
      );
    case "notes":
      return withViewBoundary("notes", <NotesView setView={onRequestViewChange} />);
    case "code":
      return withViewBoundary("code", <CodeView />);
    case "tasks":
      return withViewBoundary(
        "tasks",
        <TasksView
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
      );
    case "reminders":
      return withViewBoundary(
        "reminders",
        <RemindersView
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
      );
    case "canvas":
      return withViewBoundary("canvas", <CanvasView setView={onRequestViewChange} />);
    case "files":
      return withViewBoundary(
        "files",
        <FilesView
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
      );
    case "flux":
      return withViewBoundary(
        "flux",
        <FluxView
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
      );
    case "settings":
      return withViewBoundary(
        "settings",
        <SettingsView onOpenWalkthrough={onOpenWalkthrough} />,
      );
    case "info":
      return withViewBoundary(
        "info",
        <InfoView
          onOpenWalkthrough={onOpenWalkthrough}
          onOpenView={(nextView) => onRequestViewChange(nextView)}
        />,
      );
    case "devtools":
      return withViewBoundary("devtools", <DevToolsView />);
    case MAIN_FEATURE_FLAGS_VIEW_ID:
      if (isMainDevelopmentOnlyViewsEnabled()) {
        return withViewBoundary(MAIN_FEATURE_FLAGS_VIEW_ID, <FeatureFlagsView />);
      }
      return withViewBoundary(
        "dashboard",
        <DashboardView
          prefetch={onPrefetchView}
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
        { withDashboardReset: true },
      );
    case "diagnostics":
      if (isMainDiagnosticsEnabled()) {
        return withViewBoundary("diagnostics", <RenderDiagnosticsView />);
      }
      return withViewBoundary(
        "dashboard",
        <DashboardView
          prefetch={onPrefetchView}
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
        { withDashboardReset: true },
      );
    default:
      return withViewBoundary(
        "dashboard",
        <DashboardView
          prefetch={onPrefetchView}
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
        { withDashboardReset: true },
      );
  }
};

export const MainViewHost = React.memo(function MainViewHost({
  view,
  mountedViews,
  availableViews,
  reducedMotion,
  onRequestViewChange,
  onPrefetchView,
  onOpenWalkthrough,
}: Props) {
  const renderedViews = mergeUniqueViews(
    [view],
    mountedViews.filter((entry) => availableViews.includes(entry)),
  ).filter((entry) => {
    if (entry === MAIN_FEATURE_FLAGS_VIEW_ID) return isMainDevelopmentOnlyViewsEnabled();
    if (entry === "diagnostics") return isMainDiagnosticsEnabled();
    return true;
  });
  const handleShellCommand = React.useCallback(
    (command: NexusResolvedViewCommand) => routeShellCapture('main', command.commandId, onRequestViewChange),
    [onRequestViewChange],
  );
  const canHandleShellCommand = React.useCallback(
    (command: NexusResolvedViewCommand) =>
      MAIN_SHELL_COMMAND_IDS.has(command.commandId),
    [],
  );

  return (
    <div
      style={{
        position: "relative",
        height: "100%",
        minHeight: 0,
        overflow: "hidden",
      }}
    >
      <ApplicationCaptureSurface client="main" owner={applicationCommands} navigate={onRequestViewChange} />
      {renderedViews.map((viewId) => (
        <div
          key={viewId}
          style={{
            position: "absolute",
            inset: 0,
            overflow: "hidden",
            display: viewId === view ? "block" : "none",
            pointerEvents: viewId === view ? "auto" : "none",
            animation:
              viewId === view && !reducedMotion
                ? "nx-view-enter calc(var(--nx-motion-regular, 210ms) + 70ms) cubic-bezier(0.22, 1, 0.36, 1) both"
                : undefined,
          }}
        >
          <NexusV6ViewShell
            viewId={viewId}
            availableViews={availableViews}
            active={viewId === view}
            reducedMotion={reducedMotion}
            onRequestViewChange={onRequestViewChange}
            onPrefetchView={onPrefetchView}
            onExecuteCommand={handleShellCommand}
            onCanExecuteCommand={canHandleShellCommand}
          >
            <Suspense
              fallback={
                viewId === view ? (
                  <div className="nx-view-loading-state">
                    <span className="nx-view-loading-dot" aria-hidden="true" />
                    Lade View...
                  </div>
                ) : null
              }
            >
              <React.Activity mode={viewId === "dashboard" && view !== viewId ? "hidden" : "visible"}>
                <ViewCommandScope value={viewId === view}>
                  {renderActiveView(viewId, onRequestViewChange, onOpenWalkthrough, onPrefetchView)}
                </ViewCommandScope>
              </React.Activity>
            </Suspense>
          </NexusV6ViewShell>
        </div>
      ))}
    </div>
  );
});
