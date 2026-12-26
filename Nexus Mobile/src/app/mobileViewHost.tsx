import React, { Suspense, useState } from "react";
import type { View } from "../components/Sidebar";
import { ViewErrorBoundary } from "../components/ViewErrorBoundary";
import { MobileCapture } from './MobileCapture';
import { ViewCommandScope } from './ViewCommandScope';
import { NexusMobileViewShell } from "./NexusMobileViewShell";
import {
  CanvasView,
  AgendaView,
  CodeView,
  DashboardView,
  DevToolsView,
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
  pageTransitions?: boolean;
  onRequestViewChange: (viewId: View | string) => void;
};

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

const renderActiveView = (
  viewId: View,
  onRequestViewChange: (viewId: View | string) => void,
  availableViews: View[],
  requestTour: (enabled: boolean) => void,
  tourRequested: boolean,
): React.ReactNode => {
  switch (viewId) {
    case "calendar":
      return withViewBoundary("calendar", <AgendaView setView={onRequestViewChange} />);
    case "dashboard":
      return withViewBoundary(
        "dashboard",
        <DashboardView
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
        { withDashboardReset: true },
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
      return withViewBoundary("settings", <SettingsView onOpenWalkthrough={availableViews.includes("info") ? () => {
        requestTour(true);
        onRequestViewChange("info");
      } : undefined} />);
    case "info":
      return withViewBoundary("info", <InfoView setView={onRequestViewChange} available={availableViews} startTour={tourRequested} onTourOpened={requestTour} />);
    case "devtools":
      return withViewBoundary("devtools", <DevToolsView />);
    case "diagnostics":
      if ((import.meta as any).env?.DEV) {
        return withViewBoundary("diagnostics", <RenderDiagnosticsView />);
      }
      return withViewBoundary(
        "dashboard",
        <DashboardView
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
          setView={(nextView: string) => {
            onRequestViewChange(nextView);
          }}
        />,
        { withDashboardReset: true },
      );
  }
};

// Keep the cached destination tree stable on viewport resizes and unrelated navigation.
// ViewCommandScope still notifies the old and new destinations of focus changes.
const Destination = React.memo(function Destination({
  view, navigate, availableViews, requestTour, startTour,
}: {
  view: View;
  navigate: Props["onRequestViewChange"];
  availableViews: View[];
  requestTour: (enabled: boolean) => void;
  startTour: boolean;
}) {
  return renderActiveView(view, navigate, availableViews, requestTour, startTour);
});

export function MobileViewHost({
  view,
  mountedViews,
  availableViews,
  reducedMotion,
  pageTransitions = true,
  onRequestViewChange,
}: Props) {
  const [tourRequested, requestTour] = useState(false);
  const latestNavigation = React.useRef(onRequestViewChange);
  React.useLayoutEffect(() => {
    latestNavigation.current = onRequestViewChange;
  }, [onRequestViewChange]);
  const navigate = React.useCallback((next: View | string) => {
    latestNavigation.current(next);
  }, []);
  // A live accessibility or thermal change must not discard an editor's local state.
  const allowViewEnterAnimation = pageTransitions && !reducedMotion;
  const renderedViews = mergeUniqueViews(
    mountedViews.filter((entry) => availableViews.includes(entry)),
    [view],
  );

  return (
    <div
      className="nx-mobile-view-host"
      style={{
        position: "relative",
        height: "100%",
        minHeight: 0,
        width: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <MobileCapture navigate={onRequestViewChange} />
      {renderedViews.map((viewId) => (
        <div
          key={viewId}
          className="nx-mobile-view-layer"
          style={{
            position: "absolute",
            inset: 0,
            minHeight: 0,
            overflow: "hidden",
            display: viewId === view ? "flex" : "none",
            flexDirection: "column",
            animation: viewId === view && allowViewEnterAnimation
              ? "nx-view-enter var(--nx-view-ms, 160ms) cubic-bezier(0.22, 1, 0.36, 1)"
              : undefined,
          }}
        >
          <Suspense
            fallback={
              viewId === view ? (
                <div
                  style={{
                    height: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: 0.6,
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  Wird geladen …
                </div>
              ) : null
            }
          >
            <NexusMobileViewShell
              viewId={viewId}
              active={viewId === view}
              reducedMotion={reducedMotion}
            >
              <div
                className="nx-mobile-view-content"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  height: "100%",
                  minHeight: 0,
                  overflow: "hidden",
                }}
              >
                <div
                  className="nx-mobile-view-root"
                  style={{
                    flex: 1,
                    minHeight: 0,
                    overflow: "hidden",
                    position: "relative",
                  }}
                >
                  <ViewCommandScope value={viewId === view}>
                    <Destination
                      view={viewId}
                      navigate={navigate}
                      availableViews={availableViews}
                      requestTour={requestTour}
                      startTour={tourRequested && viewId === view}
                    />
                  </ViewCommandScope>
                </div>
              </div>
            </NexusMobileViewShell>
          </Suspense>
        </div>
      ))}
    </div>
  );
}
