import { lazy, useState, type ComponentType } from 'react';
import {
  MAIN_FEATURE_FLAGS_VIEW_ID,
  MAIN_VIEW_IDS,
  isMainDevelopmentOnlyViewsEnabled,
  isMainDiagnosticsEnabled,
  type View,
} from './mainViewRegistry';
import { DashboardView as DashboardViewComponent } from '../views/DashboardView';

const loadDashboardView = () => Promise.resolve({ DashboardView: DashboardViewComponent });
const loadCalendarView = () => import('../views/CalendarView');
type EditorProps = { setView?: (view: string) => void };

// A resolved preload can render immediately without first showing a fallback.
// Choose once at mount so a late import never replaces a live editor.
function editorChunk(importView: () => Promise<ComponentType<EditorProps>>) {
  let loaded: ComponentType<EditorProps> | undefined;
  const load = async () => {
    loaded = await importView();
    return { default: loaded };
  };
  const Lazy = lazy(load);
  function Editor(props: EditorProps) {
    const [Component] = useState(() => loaded ?? Lazy);
    return <Component {...props} />;
  }
  return { load, Editor };
}
const notes = editorChunk(() => import('../views/NotesView').then(module => module.NotesView));
const loadCodeView = () => import('../views/CodeView');
const tasks = editorChunk(() => import('../views/TasksView').then(module => module.TasksView));
const loadRemindersView = () => import('../views/RemindersView');
const canvas = editorChunk(() => import('../views/CanvasView').then(module => module.CanvasView));
const loadFilesView = () => import('../views/FilesView');
const loadFluxView = () => import('../views/FluxView');
const loadSettingsView = () => import('../views/SettingsView');
const loadInfoView = () => import('../views/InfoView');
const loadDevToolsView = () => import('../views/DevToolsView');
const loadFeatureFlagControlPanel = import.meta.env.DEV
  ? () => import('../views/devtools/FeatureFlagControlPanel')
  : undefined;
const loadRenderDiagnosticsView = () => import('../views/RenderDiagnosticsView');
const loadNexusTerminal = () => import('../components/NexusTerminal');
const loadNexusToolbar = () => import('../components/NexusToolbar');

export const DashboardView = DashboardViewComponent;
export const CalendarView = lazy(() =>
  loadCalendarView().then((m) => ({ default: m.CalendarView })),
);
export const NotesView = notes.Editor;
export const CodeView = lazy(() =>
  loadCodeView().then((m) => ({ default: m.CodeView })),
);
export const TasksView = tasks.Editor;
export const RemindersView = lazy(() =>
  loadRemindersView().then((m) => ({ default: m.RemindersView })),
);
export const CanvasView = canvas.Editor;
export const FilesView = lazy(() =>
  loadFilesView().then((m) => ({ default: m.FilesView })),
);
export const FluxView = lazy(() =>
  loadFluxView().then((m) => ({ default: m.FluxView })),
);
export const SettingsView = lazy(() =>
  loadSettingsView().then((m) => ({ default: m.SettingsView })),
);
export const InfoView = lazy(() =>
  loadInfoView().then((m) => ({ default: m.InfoView })),
);
export const DevToolsView = lazy(() =>
  loadDevToolsView().then((m) => ({ default: m.DevToolsView })),
);
export const FeatureFlagsView = import.meta.env.DEV && loadFeatureFlagControlPanel
  ? lazy(() => loadFeatureFlagControlPanel().then((m) => ({ default: m.FeatureFlagControlPanel })))
  : () => null;
export const RenderDiagnosticsView = lazy(() =>
  loadRenderDiagnosticsView().then((m) => ({ default: m.RenderDiagnosticsView })),
);
export const NexusTerminal = lazy(() =>
  loadNexusTerminal().then((m) => ({ default: m.NexusTerminal })),
);
export const NexusToolbar = lazy(() =>
  loadNexusToolbar().then((m) => ({ default: m.NexusToolbar })),
);

export const VIEW_IDS: View[] = MAIN_VIEW_IDS;

export const VIEW_CHUNK_PRELOADERS: Partial<Record<View, () => Promise<unknown>>> = {
  dashboard: loadDashboardView,
  calendar: loadCalendarView,
  notes: notes.load,
  code: loadCodeView,
  tasks: tasks.load,
  reminders: loadRemindersView,
  canvas: canvas.load,
  files: loadFilesView,
  flux: loadFluxView,
  settings: loadSettingsView,
  info: loadInfoView,
  devtools: loadDevToolsView,
  ...(loadFeatureFlagControlPanel && isMainDevelopmentOnlyViewsEnabled()
    ? { [MAIN_FEATURE_FLAGS_VIEW_ID]: loadFeatureFlagControlPanel }
    : {}),
  ...(isMainDiagnosticsEnabled()
    ? { diagnostics: loadRenderDiagnosticsView }
    : {}),
};

const MAIN_PRELOAD_PROMISES = new WeakMap<
  () => Promise<unknown>,
  Promise<unknown>
>();

const runLoaderOnce = (loader: () => Promise<unknown>) => {
  const existing = MAIN_PRELOAD_PROMISES.get(loader);
  if (existing) return existing;
  const next = loader().catch((error) => {
    MAIN_PRELOAD_PROMISES.delete(loader);
    throw error;
  });
  MAIN_PRELOAD_PROMISES.set(loader, next);
  return next;
};

export const preloadMainViewChunk = (viewId: View) => {
  const loader = VIEW_CHUNK_PRELOADERS[viewId];
  if (typeof loader !== "function") return null;
  return {
    warm: MAIN_PRELOAD_PROMISES.has(loader),
    promise: runLoaderOnce(loader),
  };
};

export const isMainViewChunkWarm = (viewId: View) => {
  const loader = VIEW_CHUNK_PRELOADERS[viewId];
  if (typeof loader !== "function") return false;
  return MAIN_PRELOAD_PROMISES.has(loader);
};

// Warm only local editor code, one idle slice at a time. Never mount hidden
// editors, fetch remote previews or compete with the workspace import.
export function warmProjectEditors(available: View[]) {
  if (location.protocol !== 'file:' || typeof window.requestIdleCallback !== 'function') return;
  const queue = (['canvas', 'notes', 'tasks'] as const).filter(id => available.includes(id) && !isMainViewChunkWarm(id));
  let stopped = false;
  let idle: number | undefined;
  const schedule = () => {
    if (stopped || !queue.length || document.hidden) return;
    idle = window.requestIdleCallback(deadline => {
      if (stopped || document.hidden) return;
      if (deadline.timeRemaining() < 5) { schedule(); return; }
      const request = preloadMainViewChunk(queue.shift()!);
      if (request) void request.promise.then(schedule, schedule);
      else schedule();
    });
  };
  schedule();
  return () => {
    stopped = true;
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
}
