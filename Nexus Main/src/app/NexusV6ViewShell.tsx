import { mainViewLabel } from "./mainViewLabel";
import React from "react";
import {
  buildNexusViewCssVars,
  buildNexusViewStatusChips,
  buildNexusPanelEngine,
  getNexusViewManifest,
  getNexusViewManifests,
  resolveNexusViewState,
  resolveNexusViewStateBehavior,
  resolveNexusViewTransition,
  resolveNexusViewUiTokens,
  resolveNexusViewCommandRegistry,
  type NexusResolvedViewState,
  type NexusResolvedViewCommand,
  type NexusViewManifest,
} from "@nexus/core";
import type { View } from "../components/Sidebar";
import { useTheme } from "../store/themeStore";
import { MoreHorizontal, X } from "lucide-react";
import { ViewToolContext } from "./InlineViewTools";
import "./NexusV6ViewShell.css";

type Props = {
  viewId: View;
  availableViews: View[];
  active: boolean;
  reducedMotion: boolean;
  onRequestViewChange: (viewId: View | string) => void;
  onPrefetchView: (viewId: View) => void;
  onExecuteCommand?: (command: NexusResolvedViewCommand) => boolean | void | 'opened';
  onCanExecuteCommand?: (command: NexusResolvedViewCommand) => boolean;
  children: React.ReactNode;
};

type ViewContract =
  | NexusViewManifest
  | {
      id: string;
      title: string;
      subtitle: string;
      navLabel: string;
      category: string;
      navigationGroup: string;
      icon: string;
      accent: string;
      desktopMode: string;
      mobileMode: string;
      defaultActionId: string;
      actions: NexusViewManifest["actions"];
      panels: NexusViewManifest["panels"];
      shortcuts: string[];
      statusSignals: string[];
    };

type PendingViewChange = {
  viewId: View | string;
  label: string;
  reason: string;
};

const resolveViewContract = (viewId: View): ViewContract =>
  getNexusViewManifest(viewId) ?? {
    id: viewId,
    title: viewId === "diagnostics" ? "Diagnostics" : String(viewId),
    subtitle: "Lokaler v6 Entwicklungs-View",
    navLabel: String(viewId),
    category: "system",
    navigationGroup: "developer",
    icon: "activity",
    accent: "#64d2ff",
    desktopMode: "diagnostics",
    mobileMode: "stack",
    defaultActionId: "inspect",
    actions: [],
    panels: [],
    shortcuts: [],
    statusSignals: ["debug"],
  };

const sameCategoryViews = (
  viewId: View,
  availableViews: View[],
  contract: ViewContract,
) =>
  getNexusViewManifests(availableViews)
    .filter((manifest) => manifest.id !== viewId)
    .filter(
      (manifest) =>
        manifest.category === contract.category ||
        manifest.navigationGroup === contract.navigationGroup,
    )
    .slice(0, 3);

export function NexusV6ViewShell({
  viewId,
  availableViews,
  active,
  reducedMotion,
  onRequestViewChange,
  onPrefetchView,
  onExecuteCommand,
  onCanExecuteCommand,
  children,
}: Props) {
  const themeMode = useTheme((state) => state.mode);
  const contract = React.useMemo(() => {
    const view = resolveViewContract(viewId);
    return { ...view, title: mainViewLabel(viewId, view.title) };
  }, [viewId]);
  const relatedViews = React.useMemo(
    () => sameCategoryViews(viewId, availableViews, contract),
    [availableViews, contract, viewId],
  );
  const uiCssVars = React.useMemo(
    () =>
      buildNexusViewCssVars(
        resolveNexusViewUiTokens({
          viewId,
          surface: "desktop",
          density: "comfortable",
          themeMode,
          accent: contract.accent,
          reducedMotion,
        }),
      ),
    [contract.accent, reducedMotion, themeMode, viewId],
  );
  const [inspectorOpen, setInspectorOpen] = React.useState(false);
  const reminderDiagnostics = viewId === "reminders";
  const inspectorLabel = reminderDiagnostics ? "Diagnose" : "Details";
  const [focusMode, setFocusMode] = React.useState(false);
  const inlineTools = React.useMemo(() => ({
    focused: focusMode,
    inspecting: inspectorOpen && !focusMode,
    toggleFocus: () => setFocusMode((value) => !value),
    toggleDetails: () => {
      setFocusMode(false);
      setInspectorOpen((value) => focusMode || !value);
    },
  }), [focusMode, inspectorOpen]);
  const [activePanelId, setActivePanelId] = React.useState<string | null>(null);
  const [lastCommandId, setLastCommandId] = React.useState<string | null>(null);
  const [shellState, setShellState] =
    React.useState<NexusResolvedViewState | null>(null);
  const [pendingViewChange, setPendingViewChange] =
    React.useState<PendingViewChange | null>(null);
  const [headerOverflowOpen, setHeaderOverflowOpen] = React.useState(false);
  const headerOverflowRef = React.useRef<HTMLDivElement>(null);
  const headerOverflowTriggerRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    setActivePanelId(null);
    setInspectorOpen(false);
    setFocusMode(false);
    setLastCommandId(null);
    setShellState(null);
    setPendingViewChange(null);
    setHeaderOverflowOpen(false);
  }, [contract.id]);

  const panelEngine = React.useMemo(
    () =>
      buildNexusPanelEngine({
        viewId,
        surface: "desktop",
        density: "comfortable",
        focusMode,
        inspectorOpen,
        activePanelId,
        reducedMotion,
      }),
    [activePanelId, focusMode, inspectorOpen, reducedMotion, viewId],
  );
  const layout = panelEngine.layout;
  const activePanel = panelEngine.activePanel;
  const commandRegistry = React.useMemo(
    () =>
      resolveNexusViewCommandRegistry({
        views: [viewId],
        activeView: viewId,
        hasSelection: false,
        availableViews,
      }),
    [availableViews, viewId],
  );
  const executableCommands = React.useMemo(
    () =>
      commandRegistry.filter(
        (command) =>
          command.enabled &&
          (command.id === "focus-mode" ||
            Boolean(onCanExecuteCommand?.(command))),
      ),
    [commandRegistry, onCanExecuteCommand],
  );
  // Local creation controls stay available in focus mode and carry the view's context.
  const viewCommands = executableCommands.filter(command => command.id !== "focus-mode" &&
    command.commandId !== "dashboard.quick-capture" && command.commandId !== "reminders.new-reminder");
  const primaryAction =
    viewCommands.find(
      (command) => command.id === contract.defaultActionId,
    ) ??
    viewCommands.find((command) => command.placement === "primary") ??
    null;
  const toolbarActions = viewCommands
    .filter((command) => command.commandId !== primaryAction?.commandId);
  const lastCommand = commandRegistry.find(
    (command) => command.commandId === lastCommandId,
  );
  const resolvedShellState = React.useMemo(
    () => shellState ?? resolveNexusViewState({ viewId, loading: !active }),
    [active, shellState, viewId],
  );
  const shellStateBehavior = React.useMemo(
    () => resolveNexusViewStateBehavior(resolvedShellState),
    [resolvedShellState],
  );
  const statusChips = React.useMemo(
    () =>
      buildNexusViewStatusChips({
        state: resolvedShellState,
        signals: layout?.statusSignals ?? contract.statusSignals,
        maxItems: inspectorOpen ? 7 : 4,
      }),
    [
      contract.statusSignals,
      inspectorOpen,
      layout?.statusSignals,
      resolvedShellState,
    ],
  );

  React.useEffect(() => {
    if (
      !shellState ||
      !shellStateBehavior.autoDismissMs ||
      typeof window === "undefined"
    ) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setShellState((current) => (current === shellState ? null : current));
    }, shellStateBehavior.autoDismissMs);

    return () => window.clearTimeout(timeoutId);
  }, [shellState, shellStateBehavior.autoDismissMs]);

  React.useEffect(() => {
    if (!headerOverflowOpen || typeof window === "undefined") return;
    const media = window.matchMedia("(max-width: 600px)");
    if (!media.matches) {
      setHeaderOverflowOpen(false);
      return;
    }
    const selector =
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';
    const focusable = () =>
      headerOverflowRef.current
        ? Array.from(
            headerOverflowRef.current.querySelectorAll<HTMLElement>(selector),
          ).filter((element) => element.getClientRects().length > 0)
        : [];
    const frame = window.requestAnimationFrame(() => focusable()[0]?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setHeaderOverflowOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const candidates = focusable();
      if (candidates.length === 0) return;
      const first = candidates[0];
      const last = candidates[candidates.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const closeAtDesktopWidth = (event: MediaQueryListEvent) => {
      if (!event.matches) setHeaderOverflowOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    media.addEventListener?.("change", closeAtDesktopWidth);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
      media.removeEventListener?.("change", closeAtDesktopWidth);
      headerOverflowTriggerRef.current?.focus();
    };
  }, [headerOverflowOpen]);

  React.useEffect(() => {
    if (!shellStateBehavior.blocksNavigation) {
      setPendingViewChange(null);
    }
  }, [shellStateBehavior.blocksNavigation]);

  const forcePendingViewChange = React.useCallback(() => {
    if (!pendingViewChange) return;
    const nextView = pendingViewChange.viewId;
    setPendingViewChange(null);
    setShellState(null);
    onRequestViewChange(nextView);
  }, [onRequestViewChange, pendingViewChange]);

  const requestShellViewChange = React.useCallback(
    (nextView: View | string, label?: string) => {
      const targetViewId = String(nextView);
      const transition = resolveNexusViewTransition({
        currentViewId: viewId,
        targetViewId,
        targetViewLabel: label,
        state: resolvedShellState,
      });

      if (transition.allowed) {
        setPendingViewChange(null);
        onRequestViewChange(nextView);
        return;
      }

      setPendingViewChange({
        viewId: nextView,
        label: transition.targetViewLabel,
        reason: transition.blockedReason ?? resolvedShellState.description,
      });
      setShellState(
        transition.feedbackState ??
          resolveNexusViewState({
            viewId,
            blockedReason: transition.blockedReason,
          }),
      );
      setInspectorOpen(true);
    },
    [onRequestViewChange, resolvedShellState, viewId],
  );

  const runShellCommand = React.useCallback(
    (command: NexusResolvedViewCommand) => {
      setLastCommandId(command.commandId);
      if (command.disabledReason || command.requiresSelection) {
        setShellState(
          resolveNexusViewState({
            viewId,
            blockedReason: command.disabledReason || "requires-selection",
          }),
        );
        setInspectorOpen(true);
        return;
      }

      if (command.id === "focus-mode") {
        setFocusMode((next) => !next);
        setShellState(resolveNexusViewState({ viewId, saved: true }));
        return;
      }

      const handled = onExecuteCommand?.(command);
      if (handled === 'opened') {
        setShellState({ ...resolveNexusViewState({ viewId }), tone: 'info', label: 'Geöffnet', title: 'Erfassung geöffnet', description: 'Noch nicht gespeichert. Bestätige die Eingaben im Erfassungsformular.', ariaLive: 'polite' });
        return;
      }
      if (handled) {
        setShellState(resolveNexusViewState({ viewId, saved: true }));
        return;
      }
      setShellState(
        resolveNexusViewState({ viewId, blockedReason: "command-not-wired" }),
      );
      setInspectorOpen(true);
    },
    [onExecuteCommand, viewId],
  );

  return (
    <section
      className="nx-v6-view-shell"
      data-view={viewId}
      data-active={active ? "true" : "false"}
      data-focus={focusMode ? "true" : "false"}
      data-inspector={inspectorOpen ? "open" : "closed"}
      data-reduced-motion={reducedMotion ? "true" : "false"}
      data-layout-version={layout?.version ?? "local"}
      data-chrome={layout?.chrome ?? "full"}
      data-state={resolvedShellState.kind}
      data-state-persistent={shellStateBehavior.persistent ? "true" : "false"}
      style={{
        ...uiCssVars,
        ["--nx-v6-view-accent" as any]: contract.accent,
      }}
    >
      <header className="nx-v6-view-header">
        <div className="nx-v6-title-cluster">
          <div className="nx-v6-eyebrow">
            {contract.category} /{" "}
            {layout?.contentPriority ?? contract.desktopMode}
          </div>
          <div className="nx-v6-title-row">
            <div className="nx-v6-title-copy">
              <h1>{contract.title}</h1>
              <p>{contract.subtitle}</p>
            </div>
          </div>
          <div className="nx-v6-quick-nav" aria-label="Verwandte Views">
            {relatedViews.length > 0
              ? relatedViews.map((manifest) => (
                  <button
                    key={manifest.id}
                    type="button"
                    onClick={() =>
                      requestShellViewChange(manifest.id, mainViewLabel(manifest.id, manifest.navLabel))
                    }
                    onMouseEnter={() => {
                      onPrefetchView(manifest.id as View);
                    }}
                  >
                    <span style={{ background: manifest.accent }} />
                    {mainViewLabel(manifest.id, manifest.navLabel)}
                  </button>
                ))
              : null}
          </div>
        </div>

        <div className="nx-v6-header-actions" aria-label="v6 View Actions">
          <div className="nx-v6-header-primary-actions">
            {primaryAction ? (
              <button
                type="button"
                className="nx-v6-action nx-v6-action--primary"
                title={primaryAction.shortcut || primaryAction.intent}
                onClick={() => runShellCommand(primaryAction)}
              >
                {viewId === "tasks" && primaryAction.title === "Neuer Task" ? "Neue Aufgabe" : primaryAction.title}
              </button>
            ) : null}
            {toolbarActions.map((action) => (
              <button
                key={action.id}
                type="button"
                className="nx-v6-action nx-v6-action--secondary"
                title={action.shortcut || action.intent}
                onClick={() => runShellCommand(action)}
              >
                {action.title}
              </button>
            ))}
          </div>
          <div className="nx-v6-header-utility-actions">
            <button
              type="button"
              className="nx-v6-action"
              aria-pressed={focusMode}
              onClick={inlineTools.toggleFocus}
            >
              {focusMode ? "Zurück" : "Fokus"}
            </button>
            <button
              type="button"
              className="nx-v6-action"
              aria-pressed={inspectorOpen && !focusMode}
              onClick={inlineTools.toggleDetails}
              title={reminderDiagnostics ? "Technische Diagnose der Erinnerungsansicht" : undefined}
            >
              {inspectorLabel}
            </button>
          </div>
          {toolbarActions.length > 0 && <button
            ref={headerOverflowTriggerRef}
            type="button"
            className="nx-v6-header-more-button"
            aria-expanded={headerOverflowOpen}
            aria-haspopup="dialog"
            aria-label="Weitere View-Aktionen"
            title="Weitere View-Aktionen"
            onClick={() => setHeaderOverflowOpen((open) => !open)}
          >
            <MoreHorizontal size={18} aria-hidden="true" />
          </button>}
          {headerOverflowOpen ? (
            <>
              <button
                type="button"
                className="nx-v6-header-menu-scrim"
                aria-label="Aktionsmenue schliessen"
                tabIndex={-1}
                onClick={() => setHeaderOverflowOpen(false)}
              />
              <div
                ref={headerOverflowRef}
                className="nx-v6-header-menu"
                role="dialog"
                aria-modal="true"
                aria-label={`${contract.title} Aktionen`}
              >
                <header>
                  <div>
                    <strong>{contract.title}</strong>
                    <span>Verfuegbare Aktionen</span>
                  </div>
                  <button
                    type="button"
                    aria-label="Aktionsmenue schliessen"
                    onClick={() => setHeaderOverflowOpen(false)}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </header>
                {toolbarActions.map((action) => (
                  <button
                    key={`mobile-${action.id}`}
                    type="button"
                    onClick={() => {
                      runShellCommand(action);
                      setHeaderOverflowOpen(false);
                    }}
                  >
                    <strong>{action.title}</strong>
                    <span>{action.shortcut || action.intent}</span>
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={focusMode}
                  onClick={() => {
                    setFocusMode((next) => !next);
                    setHeaderOverflowOpen(false);
                  }}
                >
                  <strong>{focusMode ? "Fokus beenden" : "Fokusmodus"}</strong>
                  <span>View-Chrome reduzieren</span>
                </button>
                <button
                  type="button"
                  aria-pressed={inspectorOpen && !focusMode}
                  onClick={() => {
                    setFocusMode(false);
                    setInspectorOpen((next) => focusMode || !next);
                    setHeaderOverflowOpen(false);
                  }}
                >
                  <strong>{inspectorLabel} {inspectorOpen && !focusMode ? "schließen" : "öffnen"}</strong>
                  <span>{reminderDiagnostics ? "Technische Informationen zur Ansicht" : "Panels und Statussignale"}</span>
                </button>
              </div>
            </>
          ) : null}
        </div>
      </header>

      <div className="nx-v6-workbench">
        <div className="nx-v6-content-frame">
          <ViewToolContext.Provider value={inlineTools}>{children}</ViewToolContext.Provider>
        </div>

        {inspectorOpen ? (
          <aside
            className="nx-v6-inspector-rail"
            aria-label={reminderDiagnostics ? "Technische Diagnose · Erinnerungen" : `${contract.title} Inspector`}
          >
            {reminderDiagnostics && <h2 className="nx-v6-reminder-diagnostics">Technische Diagnose</h2>}
            <div className="nx-v6-inspector-section">
              <div className="nx-v6-section-label">Panels</div>
              <div className="nx-v6-panel-list">
                {panelEngine.panels.length > 0 ? (
                  panelEngine.panels.map((panel) => (
                    <button
                      key={panel.id}
                      type="button"
                      className={
                        panel.id === activePanel?.id ? "is-active" : undefined
                      }
                      onClick={() => setActivePanelId(panel.id)}
                    >
                      <strong>{panel.title}</strong>
                      <span>
                        {panel.state} / {panel.presentation} / {panel.rail}
                      </span>
                    </button>
                  ))
                ) : (
                  <span>Keine Panels definiert.</span>
                )}
              </div>
            </div>

            <div className="nx-v6-inspector-section">
              <div className="nx-v6-section-label">Signals</div>
              <div className="nx-v6-signal-grid">
                {statusChips.map((chip) => (
                  <span
                    key={chip.id}
                    data-tone={chip.tone}
                    title={chip.description}
                  >
                    {chip.label}
                  </span>
                ))}
              </div>
            </div>

            <div className="nx-v6-inspector-section">
              <div className="nx-v6-section-label">View Health</div>
              <div className="nx-v6-responsive-card">
                <span>
                  State: {resolvedShellState.label} / {resolvedShellState.kind}
                </span>
                <span>
                  Behavior:{" "}
                  {shellStateBehavior.persistent ? "persistent" : "transient"} /{" "}
                  {shellStateBehavior.autoDismissMs
                    ? `${shellStateBehavior.autoDismissMs}ms`
                    : "manual"}
                </span>
                <span>
                  Layout: v{layout?.version ?? "local"} /{" "}
                  {layout?.contentPriority ?? contract.desktopMode}
                </span>
                <span>
                  Columns: {layout?.columns ?? 1} / min{" "}
                  {layout?.minContentWidth ?? 560}px
                </span>
                <span>
                  Chrome: {layout?.chrome ?? "full"} / motion{" "}
                  {layout?.animationProfile ?? "standard"}
                </span>
                <span>Active panel: {activePanel?.title ?? "none"}</span>
                <span>Last command: {lastCommand?.title ?? "none"}</span>
                <span>Pending view: {pendingViewChange?.label ?? "none"}</span>
                <span>Shortcuts: {contract.shortcuts.length || "none"}</span>
              </div>
            </div>
          </aside>
        ) : null}
      </div>

      {/*<footer
        className="nx-v6-status-bar"
        aria-label={`${contract.title} Status`}
        aria-live={resolvedShellState.ariaLive}
        data-attention={shellStateBehavior.attention}
        data-pending-view={pendingViewChange ? "true" : "false"}
      >
        <div className="nx-v6-status-primary">
          <span data-tone={resolvedShellState.tone}>
            {resolvedShellState.label}
          </span>
          <strong>{resolvedShellState.title}</strong>
          <em>{resolvedShellState.description}</em>
        </div>
        {pendingViewChange ? (
          <div className="nx-v6-pending-nav" title={pendingViewChange.reason}>
            <span>Wechsel zu {pendingViewChange.label} wartet</span>
            <button type="button" onClick={forcePendingViewChange}>
              Trotzdem wechseln
            </button>
          </div>
        ) : null}
        <div className="nx-v6-status-chip-row" aria-label="View Signale">
          {statusChips.map((chip) => (
            <span key={chip.id} data-tone={chip.tone} title={chip.description}>
              {chip.label}
            </span>
          ))}
        </div>
      </footer>*/}
    </section>
  );
}
