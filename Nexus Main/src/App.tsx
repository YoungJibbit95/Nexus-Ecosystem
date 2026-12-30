import { AgentStudioHost } from '@nexus/core/devtools/AgentStudioHost'
import { useApp as studioStore } from './store/appStore'
import { getWorkspaceScope } from './app/workspaceScope'
import { useAccountEntry } from '@nexus/core/cloud/hubAccess'
import { useProjectInvitation } from '@nexus/core/cloud/cloudControl'
import { bindCloudNavigation } from '@nexus/core/cloud/localNavigation';
import { cloudWorkspace } from './app/cloudProfile'
import { bindAgentNavigation } from "./app/agentNavigation";
import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import { useTheme, GLOBAL_FONTS } from "./store/themeStore";
import { useTerminal } from "./store/terminalStore";
import { useCanvas } from "./store/canvasStore";
import { useReminderApplication } from "./lib/reminderService";
import type { View } from "./components/Sidebar";
import { BootSequenceScreen } from "./components/BootSequenceScreen";
import { WelcomeWalkthrough } from "./components/WelcomeWalkthrough";
import { hexToRgb } from "./lib/utils";
import { installRuntimeLagProbe } from "./lib/runtimeLagProbe";
import { buildMotionRuntime } from "./lib/motionEngine";
import { configureRenderRuntime } from "./render/renderRuntime";
import {
  applyAccessibilityFlags,
  applyGlobalFont,
  applyPanelDensity,
  applyTypographyScale,
  buildLiveViewModel,
  resolveNexusControlUserContext,
  resolveLayoutProfile,
  sanitizeGlobalFont,
} from "@nexus/core";
import {
  createNexusRuntime,
  type NexusLiveBundle,
  type NexusRuntime,
  type NexusUserTier,
  type NexusViewAccessResult,
} from "@nexus/api";
import {
  preloadMainViewChunk,
  warmProjectEditors,
  VIEW_IDS,
} from "./app/viewPreload";
import { MainShellLayout } from "./app/MainShellLayout";
import { useLowPowerMode } from "./render/useLowPowerMode";
import { MainViewHost } from "./app/mainViewHost";
import {
  MAIN_PERSISTENT_VIEW_CACHE,
  MAIN_WALKTHROUGH_STORAGE_KEY,
  MAIN_SAFE_STARTUP_VIEWS,
  describeBootstrapFailureKind,
  isRecoverableBootstrapResourceError,
  mergeUniqueViews,
  resolveMainRuntimeChannelConfig,
  withDevDiagnosticsView,
} from "./app/mainAppConfig";
import { isMainDiagnosticsEnabled } from "./app/mainViewRegistry";
import { completeMainLogout } from "./app/mainAuthLogout.mjs";

const MAIN_AUTH_SESSION_STORAGE_KEY = "nx-main-api-session-v1";
const MAIN_AUTH_REMEMBER_STORAGE_KEY = "nx-main-api-session-remember-v1";
const MAIN_DEVICE_ID_STORAGE_KEY = "nx-main-device-id-v1";

type MainAuthMode = "login" | "register";

type MainAuthSession = {
  token: string;
  expiresAt: number;
  rememberSession?: boolean;
  user: {
    id: string;
    username: string;
    role: string;
    email: string | null;
    requestedTier: string;
    paymentTier?: string;
    emailVerified: boolean;
  };
};

const resolveMainAuthUserTier = (
  requestedTier: string | undefined,
  role?: string | undefined,
): NexusUserTier | undefined => {
  const raw = String(requestedTier || "").trim().toLowerCase();
  const normalizedRole = String(role || "").trim().toLowerCase();
  if (!raw || raw === "free") {
    if (
      normalizedRole === "admin" ||
      normalizedRole === "owner"
    ) {
      return "lifetime_pro";
    }
    if (normalizedRole === "developer") {
      return "pro";
    }
    return raw === "free" ? "free" : undefined;
  }
  if (raw === "lifetime_pro" || raw === "lifetime-pro" || raw === "pro_lifetime") {
    return "lifetime_pro";
  }
  if (raw === "lifetime") return "lifetime";
  return "pro";
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseMainAuthSession = (payload: unknown): MainAuthSession | null => {
  const candidate = isRecord(payload) && isRecord(payload.item) ? payload.item : payload;
  if (!isRecord(candidate)) return null;

  const token = typeof candidate.token === "string" ? candidate.token.trim() : "";
  const expiresAt =
    typeof candidate.expiresAt === "number" && Number.isFinite(candidate.expiresAt)
      ? candidate.expiresAt
      : 0;
  const user = candidate.user;
  if (!token || expiresAt <= Date.now() + 15_000 || !isRecord(user)) return null;

  const id = typeof user.id === "string" ? user.id : "";
  const username = typeof user.username === "string" ? user.username : "";
  const role = typeof user.role === "string" ? user.role : "";
  if (!id || !username || !role) return null;

  return {
    token,
    expiresAt,
    rememberSession: candidate.rememberSession === true,
    user: {
      id,
      username,
      role,
      email: typeof user.email === "string" ? user.email : null,
      requestedTier:
        typeof user.requestedTier === "string" ? user.requestedTier : "free",
      paymentTier:
        typeof user.paymentTier === "string" ? user.paymentTier : undefined,
      emailVerified: user.emailVerified === true,
    },
  };
};

const readStoredMainAuthSession = (): MainAuthSession | null => {
  if (typeof window === "undefined") return null;

  const read = (storage: Storage | null) => {
    if (!storage) return null;
    const raw = storage.getItem(MAIN_AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = parseMainAuthSession(JSON.parse(raw));
    if (!parsed) {
      storage.removeItem(MAIN_AUTH_SESSION_STORAGE_KEY);
    }
    return parsed;
  };

  try {
    const session = read(window.sessionStorage);
    if (session) return session;

    // Legacy builds persisted bearer tokens to disk-backed localStorage.
    // Remove them instead of restoring a credential into a privileged renderer.
    if (window.localStorage.getItem(MAIN_AUTH_SESSION_STORAGE_KEY)) {
      window.localStorage.removeItem(MAIN_AUTH_SESSION_STORAGE_KEY);
      window.localStorage.setItem(MAIN_AUTH_REMEMBER_STORAGE_KEY, "1");
    }
    return null;
  } catch {
    window.sessionStorage.removeItem(MAIN_AUTH_SESSION_STORAGE_KEY);
    window.localStorage.removeItem(MAIN_AUTH_SESSION_STORAGE_KEY);
    return null;
  }
};

const readStoredMainAuthPreference = () => {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(MAIN_AUTH_REMEMBER_STORAGE_KEY) === "1";
};

const storeMainAuthSession = (session: MainAuthSession, rememberSession = false) => {
  if (typeof window === "undefined") return;
  const payload = JSON.stringify({ ...session, rememberSession });
  window.sessionStorage.setItem(MAIN_AUTH_SESSION_STORAGE_KEY, payload);
  window.localStorage.removeItem(MAIN_AUTH_SESSION_STORAGE_KEY);
  window.localStorage.setItem(MAIN_AUTH_REMEMBER_STORAGE_KEY, rememberSession ? "1" : "0");
};

const clearStoredMainAuthSession = () => {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(MAIN_AUTH_SESSION_STORAGE_KEY);
  window.localStorage.removeItem(MAIN_AUTH_SESSION_STORAGE_KEY);
};

const getMainDeviceId = () => {
  if (typeof window === "undefined") return "nx-main-device";
  try {
    const existing = window.localStorage.getItem(MAIN_DEVICE_ID_STORAGE_KEY);
    if (existing) return existing;
    const bytes = new Uint8Array(12);
    window.crypto?.getRandomValues?.(bytes);
    const generated = `nx-main-${Array.from(bytes)
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("")}`;
    window.localStorage.setItem(MAIN_DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `nx-main-${Date.now().toString(36)}`;
  }
};

const requestMainAuthSession = async (input: {
  mode: MainAuthMode;
  baseUrl: string;
  identifier: string;
  email: string;
  username: string;
  password: string;
  rememberSession: boolean;
}) => {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 9_000);
  const endpoint = input.mode === "login" ? "/auth/login" : "/auth/register";
  const body =
    input.mode === "login"
      ? {
          identifier: input.identifier.trim(),
          password: input.password,
          rememberSession: input.rememberSession,
        }
      : {
          email: input.email.trim().toLowerCase(),
          username: input.username.trim() || undefined,
          password: input.password,
          rememberSession: input.rememberSession,
          source: "nexus-main",
        };

  try {
    const response = await fetch(`${input.baseUrl}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Nexus-Device-Id": getMainDeviceId(),
        "X-Nexus-Device-Label": "Nexus Main",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const details = isRecord(payload) ? payload.details : null;
      const detailMessage = Array.isArray(details)
        ? details.map((entry) => String(entry)).join(", ")
        : typeof details === "string"
          ? details
          : "";
      throw new Error(
        detailMessage ||
          (isRecord(payload) && typeof payload.error === "string"
            ? payload.error
            : `HTTP_${response.status}`),
      );
    }
    const session = parseMainAuthSession(payload);
    if (!session) {
      throw new Error("Auth-Antwort ist unvollstaendig.");
    }
    return session;
  } finally {
    window.clearTimeout(timeoutId);
  }
};

const isMainAuthBootstrapFailure = (reason: string | null) =>
  Boolean(
    reason &&
      /(HTTP_401|HTTP_403|INGEST_UNAUTHORIZED|UNAUTHORIZED|INVALID_CREDENTIALS|DEVICE_NOT_VERIFIED|DEVICE_ID_REQUIRED|AUTH_REQUIRED_SKIPPED)/.test(
        reason,
      ),
  );

const isAnonymousMainBootstrapAuthFallback = (
  failedResources: Array<{ errorCode: string }>,
  authSession: MainAuthSession | null,
  controlToken: string,
  controlIngestKey: string | undefined,
) =>
  failedResources.length > 0 &&
  !authSession &&
  !controlToken &&
  !controlIngestKey &&
  failedResources.every((entry) => isMainAuthBootstrapFailure(entry.errorCode));

const MAIN_LOCAL_SHELL_VIEW_IDS = [
  "dashboard",
  "calendar",
  "notes",
  "tasks",
  "reminders",
  "files",
  "flux",
  "canvas",
  "code",
  "devtools",
  "settings",
  "info",
].filter((candidate): candidate is View => VIEW_IDS.includes(candidate as View));

const MAIN_LOCAL_SHELL_VIEWS: View[] = mergeUniqueViews(
  MAIN_LOCAL_SHELL_VIEW_IDS,
  MAIN_SAFE_STARTUP_VIEWS,
);

const MAIN_LOCAL_SHELL_VIEW_SET = new Set<View>(MAIN_LOCAL_SHELL_VIEWS);

const isMainLocalShellView = (viewId: View) =>
  MAIN_LOCAL_SHELL_VIEW_SET.has(viewId);

const buildMainLocalShellAccessResult = (
  viewId: View,
  userTier: NexusUserTier | undefined,
): NexusViewAccessResult => ({
  appId: "main",
  viewId,
  allowed: true,
  reason: "LOCAL_MAIN_SHELL_VIEW_ALLOW",
  userTier: userTier || "free",
  userTierSource: userTier ? "request" : "default",
  userTemplateKey: null,
  paywallEnabled: false,
  requiredTier: null,
  evaluatedAt: new Date().toISOString(),
  cacheHit: false,
});

export default function App() {
  const reminderOverlay = useReminderApplication();
  const [view, setView] = useState<View>("dashboard");
  const [mountedViews, setMountedViews] = useState<View[]>(["dashboard"]);
  const [availableViews, setAvailableViews] = useState<View[]>(
    MAIN_SAFE_STARTUP_VIEWS,
  );
  const [bootReady, setBootReady] = useState(false);
  const [bootProgress, setBootProgress] = useState(0);
  const [bootStage, setBootStage] = useState("Nexus Runtime wird gestartet...");
  const [bootFailure, setBootFailure] = useState<string | null>(null);
  const [bootNotice, setBootNotice] = useState<string | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [authSession, setAuthSession] = useState<MainAuthSession | null>(() =>
    (import.meta.env.MODE === 'cloud-acceptance' || cloudWorkspace) ? null : readStoredMainAuthSession(),
  );

  useAccountEntry(authSession?.user.role,authSession?.user.paymentTier,authSession?.expiresAt)
  useProjectInvitation(bootReady && !bootFailure)
  useEffect(() => {
    if (import.meta.env.MODE !== 'cloud-acceptance' || !bootReady || bootFailure || authSession) return
    const operation=new AbortController()
    let stop: (()=>void)|undefined
    void (async () => {
      const native=(window as any).api?.cloudAcceptance
      if (!native) return
      const scope=(await import('./app/workspaceScope')).getWorkspaceScope().id
      const {useApp}=await import('./store/appStore')
      const {useCanvas:canvas}=await import('./store/canvasStore')
      const {useWorkspaces:collections}=await import('./store/workspaceStore')
      const {planningStore}=await import('./store/planningStore')
      const {reminderController:reminders}=await import('./lib/reminderService')
      const {readyForSync}=await import('../../packages/nexus-core/src/cloud/workspaceStore')
      const {startWorkspaceSync}=await import('../../packages/nexus-core/src/cloud/workspaceSync')
      const {mountCloudAcceptance}=await import('../../packages/nexus-core/src/cloud/cloudAcceptance')
      const {signal}=operation
      await readyForSync([useApp,canvas,collections],signal)
      await planningStore.commandOwner.ready()
      if (signal.aborted) return
      stop=mountCloudAcceptance(native,scope,'main',(channel,signedIn)=>
        startWorkspaceSync('main',signedIn,scope,useApp,channel,planningStore,{canvas,collections,reminders}))
    })().catch(()=>{ if (!operation.signal.aborted) console.warn('Cloud-Testprofil konnte nicht geladen werden.') })
    return ()=>{operation.abort();stop?.()}
  }, [bootReady,bootFailure,authSession])
  const [authMode, setAuthMode] = useState<MainAuthMode>("login");
  const [authIdentifier, setAuthIdentifier] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authRememberSession, setAuthRememberSession] = useState(() =>
    readStoredMainAuthPreference(),
  );
  const [authPending, setAuthPending] = useState(false);
  const [authLogoutPending, setAuthLogoutPending] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const [remoteDensity, setRemoteDensity] = useState<
    "compact" | "comfortable" | "spacious" | null
  >(null);
  const [liveReleaseId, setLiveReleaseId] = useState<string | null>(null);
  const [viewGuardState, setViewGuardState] = useState<{
    checking: boolean;
    blockedView: string | null;
    requiredTier: string | null;
    reason: string | null;
  }>({
    checking: false,
    blockedView: null,
    requiredTier: null,
    reason: null,
  });
  const t = useTheme();
  const terminalOpen = useTerminal((s) => s.isOpen);
  const sidebarHidden = (t as any).sidebarStyle === "hidden";
  const sidebarAutoHideEnabled = Boolean(t.qol?.sidebarAutoHide) && !sidebarHidden;
  const [sidebarExpanded, setSidebarExpanded] = useState(
    !sidebarAutoHideEnabled,
  );
  const loginRevision = useRef(0);
  const authenticatedTelemetrySession = useRef<MainAuthSession | null>(null);
  const runtimeRef = useRef<NexusRuntime | null>(null);
  const validatedAccessRef = useRef<
    Partial<Record<View, NexusViewAccessResult>>
  >({});
  const guardRequestSeq = useRef(0);
  const walkthroughPromptedRef = useRef(false);
  const lowPowerMode = useLowPowerMode();
  // A motion preference change must not restart the session or the view.
  const controlTimeoutMs = useRef(lowPowerMode ? 1_800 : 1_300).current;
  const motionRuntime = useMemo(
    () => buildMotionRuntime(t, { lowPowerMode }),
    [lowPowerMode, t],
  );
  const motionCssVars = useMemo(
    () =>
      ({
        "--nx-motion-quick": `${motionRuntime.quickMs}ms`,
        "--nx-motion-regular": `${motionRuntime.regularMs}ms`,
        "--nx-motion-hover-ease": motionRuntime.hoverEase,
        "--nx-motion-press-ease": motionRuntime.pressEase,
        "--nx-motion-settle-ease": motionRuntime.settleEase,
        "--nx-hover-lift": `${motionRuntime.hoverLiftPx}px`,
        "--nx-hover-scale": `${motionRuntime.hoverScale}`,
        "--nx-press-scale": `${motionRuntime.pressScale}`,
        "--nx-hover-extra-scale": `${motionRuntime.hoverExtraScale}`,
      }) as React.CSSProperties,
    [motionRuntime],
  );
  const runtimeChannelConfig = useMemo(() => resolveMainRuntimeChannelConfig(), []);
  const controlApiBaseUrl = cloudWorkspace ? '' : import.meta.env.MODE === 'cloud-acceptance'
    ? 'https://127.0.0.1:8443' : runtimeChannelConfig.apiBaseUrl;
  const runtimeChannel = runtimeChannelConfig.liveSyncChannel;

  useEffect(() => {
    setMountedViews((prev) => {
      const filtered = prev.filter((entry) => availableViews.includes(entry));
      // Preserve the DOM order of retained views. Moving a hidden editor
      // through the tree on every navigation also detaches its descendants.
      const next = availableViews.includes(view) && !filtered.includes(view)
        ? [...filtered, view]
        : filtered;
      const keepAlive = next.filter((entry) =>
        MAIN_PERSISTENT_VIEW_CACHE.includes(entry),
      );
      const retained = keepAlive.length ? keepAlive : [availableViews[0] || "dashboard"];
      return retained.length === prev.length && retained.every((entry, i) => entry === prev[i])
        ? prev
        : retained;
    });
  }, [availableViews, view]);

  useEffect(() => {
    if (!sidebarAutoHideEnabled) {
      setSidebarExpanded(true);
      return;
    }
    setSidebarExpanded(false);
  }, [sidebarAutoHideEnabled]);

  useEffect(() => {
    configureRenderRuntime({
      lowPowerMode,
      reducedMotion: Boolean(t.qol?.reducedMotion),
      motion: {
        quickMs: motionRuntime.quickMs,
        regularMs: motionRuntime.regularMs,
        hoverEase: motionRuntime.hoverEase,
        pressEase: motionRuntime.pressEase,
        settleEase: motionRuntime.settleEase,
        hoverLiftPx: motionRuntime.hoverLiftPx,
        hoverScale: motionRuntime.hoverScale,
        pressScale: motionRuntime.pressScale,
        hoverExtraScale: motionRuntime.hoverExtraScale,
      },
    });
  }, [
    lowPowerMode,
    motionRuntime.hoverEase,
    motionRuntime.hoverExtraScale,
    motionRuntime.hoverLiftPx,
    motionRuntime.hoverScale,
    motionRuntime.pressEase,
    motionRuntime.pressScale,
    motionRuntime.quickMs,
    motionRuntime.regularMs,
    motionRuntime.settleEase,
    t.qol?.reducedMotion,
  ]);

  const viewAccessContext = useMemo(() => {
    const env = (import.meta as any).env || {};
    return resolveNexusControlUserContext({
      userId:
        authSession?.user.id ||
        (env.VITE_NEXUS_USER_ID as string | undefined),
      username:
        authSession?.user.username ||
        (env.VITE_NEXUS_USERNAME as string | undefined),
      userTier:
        resolveMainAuthUserTier(
          authSession?.user.paymentTier || authSession?.user.requestedTier,
          authSession?.user.role,
        ) ||
        resolveMainAuthUserTier(env.VITE_NEXUS_USER_TIER as string | undefined),
    });
  }, [authSession]);

  const emitViewFilterDebugEvents = useCallback(
    (events: Array<{ viewId: string; reason: string }> | undefined) => {
      if (!Array.isArray(events) || events.length === 0) return;
      const runtime = runtimeRef.current;
      for (const item of events) {
        const viewId = String(item?.viewId || "");
        const reason = String(item?.reason || "unknown");
        if (!viewId) continue;
        console.info("[Nexus Main] view filtered by live model", {
          viewId,
          reason,
        });
        runtime?.connection.publish(
          "custom",
          {
            event: "view_filtered",
            appId: "main",
            viewId,
            reason,
          },
          "all",
        );
      }
    },
    [],
  );

  const resolveBundleViews = useCallback(
    (bundle: NexusLiveBundle | null) => {
      if (!bundle) return MAIN_SAFE_STARTUP_VIEWS;

      const model = buildLiveViewModel({
        appId: "main",
        catalog: bundle.catalog ?? null,
        schema: bundle.layoutSchema ?? null,
      });
      emitViewFilterDebugEvents(model.filterDebugEvents);

      const nextViews = model.views
        .map((candidate) => candidate as View)
        .filter((candidate) => VIEW_IDS.includes(candidate));

      return withDevDiagnosticsView(
        mergeUniqueViews(
          nextViews.length > 0 ? nextViews : MAIN_SAFE_STARTUP_VIEWS,
          MAIN_LOCAL_SHELL_VIEWS,
        ),
      );
    },
    [emitViewFilterDebugEvents],
  );

  const applyLiveBundle = useCallback(
    (bundle: NexusLiveBundle | null) => {
      const nextViews = resolveBundleViews(bundle);
      setAvailableViews(nextViews);
      setView((prev) => (nextViews.includes(prev) ? prev : nextViews[0]));

      if (bundle?.layoutSchema) {
        const profile = resolveLayoutProfile(bundle.layoutSchema, {
          mode: "desktop",
          density: "comfortable",
          navigation: "sidebar",
        });
        setRemoteDensity(profile.density);
      } else {
        setRemoteDensity(null);
      }
      setLiveReleaseId(bundle?.release?.id || null);
      return nextViews;
    },
    [resolveBundleViews],
  );

  const preloadViewChunk = useCallback((viewId: View) => {
    // A speculative load can fail offline. Navigation retains its own error boundary.
    void preloadMainViewChunk(viewId)?.promise.catch(() => {});
  }, []);

  useEffect(() => {
    if (!bootReady || bootFailure || !["dashboard", "canvas", "notes", "tasks"].includes(view)) return;
    if (useCanvas.getState().canvases.some(canvas => canvas.nodes.length > 70)) {
      return warmProjectEditors(availableViews);
    }
  }, [bootReady, bootFailure, view, availableViews]);

  useEffect(() => {
    const controlBaseUrl = controlApiBaseUrl;
    // Browser/Electron bundles are public artifacts. A shared ingest credential
    // must never be compiled into them; authenticated sessions provide the
    // required API identity and anonymous startup uses the local safe shell.
    const controlIngestKey: string | undefined = undefined;
    const controlToken = authSession?.token || "";
    const controlDeviceId = getMainDeviceId();

    if (authSession && authSession.expiresAt <= Date.now() + 15_000) {
      clearStoredMainAuthSession();
      setAuthSession(null);
      return;
    }

    const runtime = createNexusRuntime({
      appId: "main",
        appVersion: "6.0.2",
      control: {
        enabled: Boolean(controlBaseUrl),
        baseUrl: controlBaseUrl,
        token: controlToken,
        ingestKey: controlIngestKey,
        deviceId: controlDeviceId,
        deviceLabel: "Nexus Main",
        sampleRate: 0.35,
        flushIntervalMs: 12_000,
        releasePollIntervalMs: 30_000,
        viewValidationFailOpen: false,
        viewValidationCacheMs: 120_000,
        requestTimeoutMs: controlTimeoutMs,
        readRetryMax: 1,
        readRetryBaseMs: 120,
        readRetryMaxMs: 1_000,
      },
      performance: {
        collectMemoryMs: 60_000,
        summaryIntervalMs: 60_000,
        maxMetricsPerMinute: 60,
        reportToBus: false,
      },
      liveSync: {
        enabled: Boolean(controlBaseUrl),
        channel: runtimeChannel,
        immediate: false,
        onUpdate: (event) => {
          applyLiveBundle(event.bundle);
        },
      },
    });
    runtime.start();
    const hideTelemetryStatus = runtime.control.showTelemetryStatus();
    if (authSession && authenticatedTelemetrySession.current === authSession) {
      authenticatedTelemetrySession.current = null;
      void runtime.control.resumeTelemetryAfterAuthentication().catch(() => {
        console.warn("Telemetrie: Zustellstatus nach der Anmeldung nicht verfuegbar.");
      });
    }
    runtime.control.setViewValidationDefaults(viewAccessContext);
    runtimeRef.current = runtime;
    const stopLagProbe = installRuntimeLagProbe({
      enabled: (import.meta as any).env?.VITE_NEXUS_LAG_PROBE === "1",
      onEvent: (event) => {
        const metric = Number(event.durationMs.toFixed(2));
        const recordCustomMetric = (runtime.performance as any)
          ?.recordCustomMetric;
        if (typeof recordCustomMetric === "function") {
          try {
            recordCustomMetric.call(
              runtime.performance,
              "main.ui_lag_ms",
              metric,
              "ms",
            );
          } catch {
            // keep diagnostics best-effort.
          }
        }

        runtime.connection.publish(
          "custom",
          {
            event: event.kind,
            appId: "main",
            durationMs: metric,
            detail:
              event.kind === "long-task"
                ? { name: event.name }
                : { interaction: event.interaction },
          },
          "all",
        );

        if (metric >= 120) {
          console.warn("[Nexus Main] interaction lag detected", event);
        }
      },
    });
    validatedAccessRef.current = {};
    let active = true;
    setBootReady(false);
    setBootFailure(null);
    setBootNotice(null);
    setBootProgress(8);
    setBootStage("Nexus Runtime wird gestartet...");

    const setBootStep = (progress: number, stage: string) => {
      if (!active) return;
      setBootProgress((prev) => Math.max(prev, progress));
      setBootStage(stage);
    };

    void (async () => {
      try {
        if (cloudWorkspace) {
          // Native NexusAPI login is the only identity in this profile.
          // Start the existing local shell without telemetry or a second login.
          applyLiveBundle(null);
          setBootStep(100, 'Workspace bereit');
          return;
        }
        setBootStep(24, `Lade API Katalog, Layout und Release (${runtimeChannelConfig.label})...`);
        const [catalogResult, layoutResult, releaseResult] = await Promise.all([
          runtime.control.fetchCatalog({
            appId: "main",
            channel: runtimeChannel,
            forceRefresh: false,
            cacheTtlMs: 120_000,
          }),
          runtime.control.fetchLayoutSchema({
            appId: "main",
            channel: runtimeChannel,
            forceRefresh: false,
            cacheTtlMs: 120_000,
          }),
          runtime.control.fetchCurrentRelease({
            appId: "main",
            channel: runtimeChannel,
            forceRefresh: false,
            cacheTtlMs: 60_000,
          }),
        ]);

        const failedResources = [
          ["catalog", catalogResult.errorCode, catalogResult.item],
          ["layout", layoutResult.errorCode, layoutResult.item],
          ["release", releaseResult.errorCode, releaseResult.item],
        ]
          .filter(([, errorCode, item]) => Boolean(errorCode) || !item)
          .map(([resource, errorCode]) => ({
            resource: String(resource),
            errorCode: String(errorCode || "INVALID_PAYLOAD"),
          }));

        if (failedResources.length > 0) {
          const anonymousAuthFallback = isAnonymousMainBootstrapAuthFallback(
            failedResources,
            authSession,
            controlToken,
            controlIngestKey,
          );
          const blockingResources = failedResources.filter(
            (entry) =>
              !anonymousAuthFallback &&
              !isRecoverableBootstrapResourceError(entry.errorCode),
          );
          if (blockingResources.length > 0) {
            throw new Error(
              `CONTROL_API_BOOTSTRAP_FAILED (${blockingResources.map((entry) => `${entry.resource}:${entry.errorCode}`).join(", ")})`,
            );
          }

          const fallbackKinds = Array.from(
            new Set(
              failedResources.map((entry) => describeBootstrapFailureKind(entry.errorCode)),
            ),
          );
          if (anonymousAuthFallback) {
            console.info(
              "Nexus Main bootstrap using local safe startup views without API session",
            );
          } else {
            console.warn(
              "Nexus Main bootstrap using safe startup views",
              failedResources,
            );
          }
          setBootStep(
            38,
            anonymousAuthFallback
              ? "Starte lokale Kern-Views ohne API-Session..."
              : `API ${fallbackKinds.join("/")} - starte lokale Kern-Views...`,
          );
        }

        const bundle: NexusLiveBundle | null =
          failedResources.length === 0
            ? {
                appId: "main",
                channel: runtimeChannel,
                catalog: catalogResult.item,
                layoutSchema: layoutResult.item,
                release: releaseResult.item,
              }
            : null;

        if (!active) return;
        const startupViews = applyLiveBundle(bundle);
        if (startupViews.length === 0) {
          throw new Error("CONTROL_API_BOOTSTRAP_FAILED (NO_STARTUP_VIEWS)");
        }

        setViewGuardState({
          checking: false,
          blockedView: null,
          requiredTier: null,
          reason: null,
        });
        setBootStep(100, "Startsequenz abgeschlossen");
      } catch (error) {
        const reason =
          error instanceof Error && error.message
            ? error.message
            : "CONTROL_API_UNAVAILABLE";
        if (!active) return;
        if (isMainAuthBootstrapFailure(reason)) {
          if (authSession) {
            clearStoredMainAuthSession();
            setAuthSession(null);
          }
          console.warn(
            "Nexus Main bootstrap auth failed; continuing with local safe startup views",
            reason,
          );
          applyLiveBundle(null);
          setViewGuardState({
            checking: false,
            blockedView: null,
            requiredTier: null,
            reason: null,
          });
          setBootNotice(reason);
          setBootFailure(null);
          setBootStage("Lokaler Safe-Start ohne API-Session");
          return;
        }
        console.error("Nexus Main bootstrap failed", error);
        setBootFailure(reason);
      } finally {
        if (active) {
          setBootProgress(100);
          setBootReady(true);
        }
      }
    })();

    return () => {
      active = false;
      stopLagProbe();
      hideTelemetryStatus();
      runtime.stop();
      runtimeRef.current = null;
      validatedAccessRef.current = {};
    };
  }, [
    applyLiveBundle,
    authSession,
    bootAttempt,
    controlApiBaseUrl,
    controlTimeoutMs,
    runtimeChannel,
    runtimeChannelConfig.label,
    viewAccessContext,
  ]);

  useEffect(() => {
    const safeFont = sanitizeGlobalFont(
      t.globalFont,
      GLOBAL_FONTS.map((font) => font.value),
      "system-ui",
    );

    const requestedFont = t.globalFont || "system-ui";
    if (requestedFont !== safeFont) {
      t.setGlobalFont(safeFont);
    }

    applyGlobalFont(safeFont || "system-ui, sans-serif");
  }, [t.globalFont, t.setGlobalFont]);

  useEffect(() => {
    applyAccessibilityFlags({
      reducedMotion: t.qol?.reducedMotion ?? false,
      highContrast: t.qol?.highContrast ?? false,
    });
  }, [t.qol?.reducedMotion, t.qol?.highContrast]);

  useEffect(() => {
    const sz = t.qol?.fontSize ?? 14;
    applyTypographyScale({
      fontSize: sz,
      baseline: 14,
      useUiScale: true,
      minUiScale: 0.82,
      maxUiScale: 1.42,
      lockRootFontSizePx: 14,
    });
  }, [t.qol?.fontSize]);

  useEffect(() => {
    applyPanelDensity(remoteDensity || t.qol?.panelDensity || "comfortable");
  }, [remoteDensity, t.qol?.panelDensity]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    runtime.connection.sendNavigation(view);
    runtime.connection.syncState("main.activeView", view);
    runtime.performance.trackViewRender(`main:${view}`);
  }, [view]);

  const committedView = useRef(view);
  React.useLayoutEffect(() => { committedView.current = view; }, [view]);
  const requestViewChange = useCallback(
    async (nextRaw: unknown) => {
      const next = String(nextRaw || "").toLowerCase() as View;
      if (next === "diagnostics" && !isMainDiagnosticsEnabled()) return;
      if (!availableViews.includes(next)) return;
      if (next === committedView.current) {
        ++guardRequestSeq.current;
        setViewGuardState(prev => prev.checking ? { ...prev, checking: false } : prev);
        return;
      }

      const requestId = ++guardRequestSeq.current;
      const runtime = runtimeRef.current;
      if (!runtime) {
        setView(next);
        void preloadViewChunk(next);
        setViewGuardState((prev) => ({
          ...prev,
          blockedView: null,
          requiredTier: null,
          reason: null,
        }));
        return;
      }

      if (isMainLocalShellView(next)) {
        validatedAccessRef.current = {
          ...validatedAccessRef.current,
          [next]: buildMainLocalShellAccessResult(
            next,
            viewAccessContext.userTier as NexusUserTier | undefined,
          ),
        };
        setView(next);
        void preloadViewChunk(next);
        setViewGuardState({
          checking: false,
          blockedView: null,
          requiredTier: null,
          reason: null,
        });
        return;
      }

      const cachedAccess = validatedAccessRef.current[next];
      if (cachedAccess) {
        if (cachedAccess.allowed) {
          setView(next);
          void preloadViewChunk(next);
          setViewGuardState({
            checking: false,
            blockedView: null,
            requiredTier: null,
            reason: null,
          });
          return;
        }

        setViewGuardState({
          checking: false,
          blockedView: next,
          requiredTier: cachedAccess.requiredTier || "pro",
          reason: cachedAccess.reason || "PAYWALL_BLOCKED",
        });
        return;
      }

      preloadViewChunk(next);
      setViewGuardState((prev) => ({
        ...prev,
        checking: true,
        blockedView: null,
        requiredTier: null,
        reason: null,
      }));
      const access = await runtime.control.validateViewAccess(
        next,
        viewAccessContext,
      );
      if (requestId !== guardRequestSeq.current || runtime !== runtimeRef.current) return;
      validatedAccessRef.current = {
        ...validatedAccessRef.current,
        [next]: access,
      };

      if (access.allowed) {
        setView(next);
        setViewGuardState({
          checking: false,
          blockedView: null,
          requiredTier: null,
          reason: null,
        });
        return;
      }

      setViewGuardState({
        checking: false,
        blockedView: next,
        requiredTier: access.requiredTier || "pro",
        reason: access.reason || "PAYWALL_BLOCKED",
      });
    },
    [availableViews, preloadViewChunk, viewAccessContext],
  );

  useEffect(() => {
    if (!bootReady || bootFailure || walkthroughPromptedRef.current) return;
    walkthroughPromptedRef.current = true;
    try {
      if (window.localStorage.getItem(MAIN_WALKTHROUGH_STORAGE_KEY) === "complete") {
        return;
      }
    } catch {
      // If storage is blocked, still show the guide once in memory.
    }
    setWalkthroughOpen(true);
  }, [bootFailure, bootReady]);

  useEffect(() => bindAgentNavigation(view, requestViewChange), [view, requestViewChange]);
  const authorizeStudio = useCallback(async (area: View) =>
    availableViews.includes(area) && isMainLocalShellView(area), [availableViews]);
  useEffect(() => bindCloudNavigation(availableViews, requestViewChange), [availableViews, requestViewChange]);


  const handleOpenWalkthrough = useCallback(() => {
    setWalkthroughOpen(true);
  }, []);

  const handleCloseWalkthrough = useCallback(() => {
    setWalkthroughOpen(false);
    try {
      window.localStorage.setItem(MAIN_WALKTHROUGH_STORAGE_KEY, "complete");
    } catch {
      // LocalStorage can be unavailable in hardened environments.
    }
  }, []);

  const handleWalkthroughOpenView = useCallback(
    (nextView: View) => {
      void requestViewChange(nextView);
    },
    [requestViewChange],
  );

  const handleMainAuthSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setAuthPending(true);
      setAuthError(null);
      try {
        const session = await requestMainAuthSession({
          mode: authMode,
          baseUrl: controlApiBaseUrl,
          identifier: authIdentifier,
          email: authEmail,
          username: authUsername,
          password: authPassword,
          rememberSession: authRememberSession,
        });
        storeMainAuthSession(session, authRememberSession);
        loginRevision.current += 1;
        authenticatedTelemetrySession.current = session;
        setAuthSession(session);
        setAuthIdentifier(session.user.email || session.user.username);
        setAuthEmail(session.user.email || "");
        setAuthUsername(session.user.username);
        setAuthPassword("");
        setBootFailure(null);
        setBootReady(false);
        setBootAttempt((attempt) => attempt + 1);
      } catch (error) {
        const message =
          error instanceof Error && error.message
            ? error.message
            : "Login fehlgeschlagen. Bitte pruefe deine Eingaben.";
        setAuthError(message);
      } finally {
        setAuthPending(false);
      }
    },
    [
      authEmail,
      authIdentifier,
      authMode,
      authPassword,
      authRememberSession,
      authUsername,
      controlApiBaseUrl,
    ],
  );

  const handleMainLogout = useCallback(async () => {
    if (!authSession || authLogoutPending) return;
    setAuthLogoutPending(true);
    const revision = loginRevision.current;
    const result = await completeMainLogout({
      isCurrentSession: () => revision === loginRevision.current,
      baseUrl: controlApiBaseUrl,
      token: authSession.token,
      deviceId: getMainDeviceId(),
      clearLocal: () => {
        clearStoredMainAuthSession();
        validatedAccessRef.current = {};
        setAuthSession(null);
        setAuthPassword("");
        setBootReady(false);
        setBootFailure(null);
        setBootAttempt((attempt) => attempt + 1);
      },
    });
    if (!result.revoked) {
      console.warn("Nexus Main logout could not confirm server-side revocation.");
    }
    setAuthLogoutPending(false);
  }, [authLogoutPending, authSession, controlApiBaseUrl]);

  const authSubmitDisabled =
    authPending ||
    authPassword.trim().length < 8 ||
    (authMode === "login"
      ? authIdentifier.trim().length === 0
      : authEmail.trim().length === 0);

  if (!bootReady) {
    return (
      <BootSequenceScreen
        appName="Nexus Main"
        progress={bootProgress}
        stage={bootStage}
        accent={t.accent}
        accent2={t.accent2}
      />
    );
  }

  if (bootFailure) {
    const authFailure = isMainAuthBootstrapFailure(bootFailure);
    const bootFailureTitle = authFailure
      ? "API-Startpruefung braucht eine Session"
      : "API-Startpruefung blockiert den Boot";
    const bootFailureCopy = authFailure
      ? "Nexus Main fragt Katalog, Layout und Release von der API ab. Bei 401/403 kannst du dich anmelden oder ein Konto erstellen; danach startet der gleiche API-Bootflow erneut mit Bearer-Token."
      : "Recoverable API-Probleme starten jetzt mit lokalen Kern-Views. Dieser Screen erscheint nur noch bei harten Auth-, Berechtigungs- oder Startup-Blockern.";
    return (
      <div
        style={{
          width: "100%",
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background:
            "radial-gradient(circle at 20% 10%, rgba(20,184,166,0.22), transparent 34%), radial-gradient(circle at 80% 20%, rgba(251,146,60,0.16), transparent 30%), linear-gradient(135deg, #061018 0%, #0c111b 100%)",
          color: "#e6fffb",
          fontFamily: "system-ui, sans-serif",
          padding: 24,
        }}
      >
        <div
          style={{
            width: "min(980px, 100%)",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
            gap: 18,
          }}
        >
          <div
            style={{
              borderRadius: 24,
              border: authFailure
                ? "1px solid rgba(45,212,191,0.38)"
                : "1px solid rgba(251,113,133,0.42)",
              background: "rgba(8,16,28,0.74)",
              boxShadow: "0 24px 80px rgba(0,0,0,0.36)",
              padding: 24,
              fontSize: 14,
              lineHeight: 1.55,
            }}
          >
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                borderRadius: 999,
                border: "1px solid rgba(45,212,191,0.26)",
                background: "rgba(20,184,166,0.1)",
                color: "#99f6e4",
                padding: "5px 10px",
                fontSize: 12,
                fontWeight: 800,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
              }}
            >
              Hosted API Boot
            </div>
            <div style={{ fontSize: 26, fontWeight: 900, marginTop: 18 }}>{bootFailureTitle}</div>
            <p style={{ color: "#b6c8d5", marginTop: 10, marginBottom: 0 }}>{bootFailureCopy}</p>
            <div
              style={{
                marginTop: 18,
                borderRadius: 16,
                border: "1px solid rgba(148,163,184,0.2)",
                background: "rgba(15,23,42,0.72)",
                padding: 14,
                color: "#cbd5e1",
              }}
            >
              <div style={{ color: "#e2e8f0", fontWeight: 800 }}>
                Diagnose
              </div>
              <div style={{ marginTop: 8 }}>
                API: <code>{controlApiBaseUrl}</code>
              </div>
              <div style={{ marginTop: 6 }}>
                Channel: <code>{runtimeChannelConfig.label}</code>
                {runtimeChannelConfig.requiresSignedManifest ? " - signed manifest required" : ""}
              </div>
              <div style={{ marginTop: 6 }}>
                Reason: <code>{bootFailure}</code>
              </div>
              {runtimeChannelConfig.warning ? (
                <div style={{ marginTop: 8, color: "#fbbf24" }}>
                  {runtimeChannelConfig.warning}
                </div>
              ) : null}
              <div style={{ marginTop: 10, color: "#94a3b8" }}>
                Lokaler Safe-Startup ist fuer recoverable API-Probleme aktiv. Harte Boot-Blocker muessen vor Release geklaert werden.
              </div>
            </div>
          </div>

          <form
            onSubmit={handleMainAuthSubmit}
            style={{
              borderRadius: 24,
              border: "1px solid rgba(45,212,191,0.34)",
              background: "rgba(2,8,23,0.82)",
              boxShadow: "0 24px 80px rgba(0,0,0,0.34)",
              padding: 22,
              fontSize: 14,
            }}
          >
            <div style={{ fontSize: 20, fontWeight: 900 }}>
              {authMode === "login" ? "Einloggen" : "Konto erstellen"}
            </div>
            <div style={{ color: "#94a3b8", marginTop: 6 }}>
              Gleiche Account-API wie auf nexusproject.dev.
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthError(null);
                }}
                style={{
                  flex: 1,
                  border: "1px solid rgba(45,212,191,0.35)",
                  borderRadius: 14,
                  background:
                    authMode === "login"
                      ? "rgba(20,184,166,0.22)"
                      : "rgba(15,23,42,0.72)",
                  color: authMode === "login" ? "#ccfbf1" : "#94a3b8",
                  fontWeight: 800,
                  padding: "10px 12px",
                  cursor: "pointer",
                }}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode("register");
                  setAuthError(null);
                }}
                style={{
                  flex: 1,
                  border: "1px solid rgba(125,211,252,0.32)",
                  borderRadius: 14,
                  background:
                    authMode === "register"
                      ? "rgba(14,165,233,0.2)"
                      : "rgba(15,23,42,0.72)",
                  color: authMode === "register" ? "#e0f2fe" : "#94a3b8",
                  fontWeight: 800,
                  padding: "10px 12px",
                  cursor: "pointer",
                }}
              >
                Registrieren
              </button>
            </div>

            {authMode === "login" ? (
              <label style={{ display: "block", marginTop: 16 }}>
                <span style={{ color: "#cbd5e1", fontWeight: 800 }}>
                  E-Mail oder Benutzername
                </span>
                <input
                  value={authIdentifier}
                  onChange={(event) => setAuthIdentifier(event.target.value)}
                  autoComplete="username"
                  placeholder="name@example.com"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    marginTop: 7,
                    borderRadius: 14,
                    border: "1px solid rgba(148,163,184,0.28)",
                    background: "rgba(15,23,42,0.92)",
                    color: "#f8fafc",
                    padding: "12px 13px",
                    outline: "none",
                  }}
                />
              </label>
            ) : (
              <>
                <label style={{ display: "block", marginTop: 16 }}>
                  <span style={{ color: "#cbd5e1", fontWeight: 800 }}>
                    E-Mail
                  </span>
                  <input
                    value={authEmail}
                    onChange={(event) => setAuthEmail(event.target.value)}
                    type="email"
                    autoComplete="email"
                    placeholder="name@example.com"
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      marginTop: 7,
                      borderRadius: 14,
                      border: "1px solid rgba(148,163,184,0.28)",
                      background: "rgba(15,23,42,0.92)",
                      color: "#f8fafc",
                      padding: "12px 13px",
                      outline: "none",
                    }}
                  />
                </label>
                <label style={{ display: "block", marginTop: 12 }}>
                  <span style={{ color: "#cbd5e1", fontWeight: 800 }}>
                    Benutzername optional
                  </span>
                  <input
                    value={authUsername}
                    onChange={(event) => setAuthUsername(event.target.value)}
                    autoComplete="username"
                    placeholder="nexus-user"
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      marginTop: 7,
                      borderRadius: 14,
                      border: "1px solid rgba(148,163,184,0.28)",
                      background: "rgba(15,23,42,0.92)",
                      color: "#f8fafc",
                      padding: "12px 13px",
                      outline: "none",
                    }}
                  />
                </label>
              </>
            )}

            <label style={{ display: "block", marginTop: 12 }}>
              <span style={{ color: "#cbd5e1", fontWeight: 800 }}>
                Passwort
              </span>
              <input
                value={authPassword}
                onChange={(event) => setAuthPassword(event.target.value)}
                type="password"
                autoComplete={
                  authMode === "login" ? "current-password" : "new-password"
                }
                minLength={8}
                placeholder="mind. 8 Zeichen"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  marginTop: 7,
                  borderRadius: 14,
                  border: "1px solid rgba(148,163,184,0.28)",
                  background: "rgba(15,23,42,0.92)",
                  color: "#f8fafc",
                  padding: "12px 13px",
                  outline: "none",
                }}
              />
            </label>

            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 10,
                marginTop: 12,
                borderRadius: 16,
                border: "1px solid rgba(148,163,184,0.2)",
                background: "rgba(15,23,42,0.54)",
                padding: "10px 12px",
                color: "#cbd5e1",
              }}
            >
              <input
                type="checkbox"
                checked={authRememberSession}
                onChange={(event) => setAuthRememberSession(event.target.checked)}
                style={{
                  marginTop: 2,
                  accentColor: "#22d3ee",
                }}
              />
              <span>
                <span style={{ display: "block", fontWeight: 900 }}>
                  Anmeldeoption auf diesem Geraet merken
                </span>
                <span
                  style={{
                    display: "block",
                    marginTop: 3,
                    color: "#94a3b8",
                    fontSize: 12,
                    lineHeight: 1.45,
                  }}
                >
                  Der Session-Token bleibt nur bis zum Schliessen dieses App-Fensters erhalten.
                </span>
              </span>
            </label>

            {authError ? (
              <div
                style={{
                  marginTop: 12,
                  borderRadius: 14,
                  border: "1px solid rgba(251,113,133,0.34)",
                  background: "rgba(127,29,29,0.32)",
                  color: "#fecaca",
                  padding: "10px 12px",
                }}
              >
                {authError}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={authSubmitDisabled}
              style={{
                width: "100%",
                marginTop: 16,
                border: 0,
                borderRadius: 16,
                background:
                  "linear-gradient(135deg, #14b8a6 0%, #38bdf8 100%)",
                color: "#00131a",
                fontWeight: 900,
                padding: "13px 14px",
                cursor: authSubmitDisabled ? "not-allowed" : "pointer",
                opacity: authSubmitDisabled ? 0.55 : 1,
              }}
            >
              {authPending
                ? "Verbinde mit API..."
                : authMode === "login"
                  ? "Einloggen und Boot erneut pruefen"
                  : "Konto erstellen und Boot starten"}
            </button>

            <a
              href="https://nexusproject.dev/?page=login"
              target="_blank"
              rel="noreferrer"
              style={{
                display: "block",
                marginTop: 14,
                color: "#7dd3fc",
                textAlign: "center",
                textDecoration: "none",
                fontWeight: 800,
              }}
            >
              Account lieber auf nexusproject.dev oeffnen
            </a>
          </form>
        </div>
      </div>
    );
  }

  const accentRgb = hexToRgb(t.accent);
  const accent2Rgb = hexToRgb(t.accent2);
  const sidebarLeft = (t as any).sidebarPosition !== "right";
  const toolbarBottom = t.toolbar?.position !== "top";
  const toolbarVisible = t.toolbar?.visible !== false;
  const sidebarStyle = (t as any).sidebarStyle ?? "default";
  const baseSidebarWidth =
    sidebarStyle === "rail"
      ? Math.max(64, Math.min(96, Number(t.sidebarWidth) || 76))
      : sidebarStyle === "minimal"
        ? Math.max(92, Math.min(128, Number(t.sidebarWidth) || 112))
        : Math.max(180, Math.min(420, Number(t.sidebarWidth) || 240));
  const effectiveSidebarWidth = sidebarHidden
    ? 0
    : sidebarAutoHideEnabled
      ? sidebarExpanded
        ? baseSidebarWidth
        : 0
      : baseSidebarWidth;

  const mainViewNode = (
    <MainViewHost
      view={view}
      mountedViews={mountedViews}
      availableViews={availableViews}
      reducedMotion={Boolean(t.qol?.reducedMotion)}
      onRequestViewChange={requestViewChange}
      onPrefetchView={preloadViewChunk}
      onOpenWalkthrough={handleOpenWalkthrough}
    />
  );

  return (
    <>
      {reminderOverlay}
      <AgentStudioHost key={JSON.stringify([getWorkspaceScope().id, authSession?.user.id, availableViews])}
        name={getWorkspaceScope().name} getState={studioStore.getState} authorize={authorizeStudio}
        dark={t.mode === "dark"} reduced={Boolean(t.qol?.reducedMotion)} />
      <MainShellLayout
        theme={t}
        lowPowerMode={lowPowerMode}
        motionCssVars={motionCssVars}
        accentRgb={accentRgb}
        accent2Rgb={accent2Rgb}
        sidebarLeft={sidebarLeft}
        sidebarAutoHideEnabled={sidebarAutoHideEnabled}
        sidebarExpanded={sidebarExpanded}
        effectiveSidebarWidth={effectiveSidebarWidth}
        toolbarBottom={toolbarBottom}
        toolbarVisible={toolbarVisible}
        terminalOpen={terminalOpen}
        view={view}
        availableViews={availableViews}
        viewGuardState={viewGuardState}
        motionRuntime={motionRuntime}
        showDiagnosticsButton={isMainDiagnosticsEnabled()}
        releaseId={liveReleaseId}
        bootNotice={bootNotice}
        authenticated={Boolean(authSession)}
        logoutPending={authLogoutPending}
        onLogout={handleMainLogout}
        onRequestViewChange={requestViewChange}
        onPrefetchView={preloadViewChunk}
        onSidebarAutoPeek={setSidebarExpanded}
        onOpenDiagnostics={() => {
          void requestViewChange("diagnostics");
        }}
        mainViewNode={mainViewNode}
      />
      <WelcomeWalkthrough
        open={walkthroughOpen}
        availableViews={availableViews}
        onClose={handleCloseWalkthrough}
        onOpenView={handleWalkthroughOpenView}
      />
    </>
  );
}
