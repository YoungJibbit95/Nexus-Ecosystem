import { AgentStudioHost } from '@nexus/core/devtools/AgentStudioHost'
import { useApp as studioStore } from './store/appStore'
import { workspace as studioWorkspace } from './app/mobileWorkspace'
import { useAccountEntry } from '@nexus/core/cloud/hubAccess'
import { useProjectInvitation } from '@nexus/core/cloud/cloudControl'
import { bindCloudNavigation } from '@nexus/core/cloud/localNavigation'
import { MobileWalkthrough } from './components/MobileWalkthrough'
import { loadMobileFont } from './app/mobileFonts'
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useTheme, GLOBAL_FONTS } from './store/themeStore'
import { startAppleExport } from './lib/appleExport'
import { useReminderApplication } from './lib/mobileReminderService'
import type { View } from './components/Sidebar'
import { BootSequenceScreen } from './components/BootSequenceScreen'
import { MobileNav } from './components/MobileNav'
import { MobileCommandBar } from './components/mobile/MobileCommandBar'
import { MobileAccountScreen } from './components/mobile/MobileAccountScreen'
import { NexusTerminal } from './components/NexusTerminal'
import { buildBackground } from './lib/visualUtils'
import { useDisplayPolicy } from './lib/useDisplayPolicy'
import { useMobile } from './lib/useMobile'
import { hexToRgb } from './lib/utils'
import { installRuntimeLagProbe } from './lib/runtimeLagProbe'
import { buildMotionRuntime } from './lib/motionEngine'
import { useGlobalTypingAnimation } from './lib/useGlobalTypingAnimation'
import { configureRenderRuntime } from './render/renderRuntime'
import {
  applyAccessibilityFlags,
  buildAdaptiveViewWarmupPlan,
  applyPanelDensity,
  applySafeAreaInsets,
  applyTypographyScale,
  buildLiveViewModel,
  loadViewWarmupStats,
  NEXUS_VIEW_META,
  saveViewWarmupStats,
  resolveNexusControlUserContext,
  type NexusViewTransitionStats,
  orderViewsForNavigation,
  resolveViewHotkey,
  resolveLayoutProfile,
  sanitizeGlobalFont,
} from '@nexus/core'
import {
  createNexusRuntime,
  type NexusLiveBundle,
  type NexusRuntime,
  type NexusViewAccessResult,
} from '@nexus/api'
import { normalizeUserTier } from '@nexus/api/control/utils'
import {
  VIEW_IDS,
  MOBILE_HEAVY_PRELOAD_VIEWS,
  orderMobilePreloadViews,
  preloadMobileViewChunk,
  preloadMobileViews,
} from './app/viewPreload'
import { MobileViewHost } from './app/mobileViewHost'
import { MobileShellLayout } from './app/MobileShellLayout'
import { runStartupPrivacyMigrations } from './app/privacyMigrations.js'
import { MOBILE_DEVICE_LABEL, useMobileAccount } from './app/mobileAccount'
import {
  MOBILE_BOOT_BLOCK_BUDGET_LOW_POWER_MS,
  MOBILE_BOOT_BLOCK_BUDGET_MS,
  MOBILE_SAFE_STARTUP_VIEWS,
  describeBootstrapFailureKind,
  isRecoverableBootstrapResourceError,
  isLowPowerDevice,
  isOfflineBootstrapResourceError,
  mergeUniqueViews,
  withTimeoutResult,
} from './app/mobileAppConfig'

runStartupPrivacyMigrations()

// Only the desktop web layout needs these controls and their animation runtime.
const desktop = () => import('./app/desktopChrome')
const Sidebar = React.lazy(() => desktop().then(module => ({ default: module.Sidebar })))
const TitleBar = React.lazy(() => desktop().then(module => ({ default: module.TitleBar })))
const NexusToolbar = React.lazy(() => desktop().then(module => ({ default: module.NexusToolbar })))
const DesktopPage = React.lazy(() => desktop().then(module => ({ default: module.DesktopPage })))

const withDevDiagnosticsView = (views: View[]): View[] => {
  const baseViews = views.filter((candidate) => candidate !== 'diagnostics')
  if (!(import.meta as any).env?.DEV) return baseViews
  return [...baseViews, 'diagnostics']
}
type CoreView = Extract<keyof typeof NEXUS_VIEW_META, View>

const describePublicBootFailure = (reason: string | null) => {
  const normalized = String(reason || '').toUpperCase()
  if (normalized.includes('HTTP_401') || normalized.includes('HTTP_403')) {
    return 'Serverseitige Account-Funktionen sind fuer diese Sitzung nicht verfuegbar.'
  }
  return 'Nexus Cloud-Funktionen sind aktuell nicht verfuegbar. Lokale Workflows bleiben bestehen, soweit ein sicherer Fallback moeglich ist.'
}

const describePublicBootstrapResource = (resource: string) => {
  if (resource === 'catalog') return 'Cloud-Funktionen'
  if (resource === 'layout') return 'Mobile Layout'
  if (resource === 'release') return 'Release-Status'
  return 'Cloud-Status'
}

export default function App() {
  const { session, localStart, deviceId, baseUrl, fetchImpl, expireSession } = useMobileAccount()
  const showSignIn = !session && !localStart
  const cloudSession = session?.deviceApprovalPending ? null : session
  const reminderOverlay = useReminderApplication()
  useEffect(startAppleExport, [])
  const [view, setView] = useState<View>('dashboard')
  const [availableViews, setAvailableViews] = useState<View[]>(
    withDevDiagnosticsView(MOBILE_SAFE_STARTUP_VIEWS),
  )
  const [mountedViews, setMountedViews] = useState<View[]>(['dashboard'])
  const [bootReady, setBootReady] = useState(false)
  const [bootProgress, setBootProgress] = useState(0)
  const [bootStage, setBootStage] = useState('Nexus Runtime wird gestartet...')
  const [bootFailure, setBootFailure] = useState<string | null>(null)

  useAccountEntry(cloudSession?.user.role,cloudSession?.user.paymentTier,cloudSession?.expiresAt)
  useProjectInvitation(bootReady && !bootFailure && !showSignIn)
  useEffect(() => {
    if (import.meta.env.MODE !== 'cloud-acceptance' || !bootReady || bootFailure || cloudSession) return
    const operation=new AbortController()
    let stop: (()=>void)|undefined
    void (async () => {
      const { Capacitor, registerPlugin }=await import('@capacitor/core')
      if (!Capacitor.isNativePlatform()) return
      const native=registerPlugin<import('../../packages/nexus-core/src/cloud/nativeChannel').NativeCloud>('NexusCloud')
      const scope=(await import('./app/mobileWorkspace')).workspace.id
      const {useApp}=await import('./store/appStore')
      const {useCanvas:canvas}=await import('./store/canvasStore')
      const {useWorkspaces:collections}=await import('./store/workspaceStore')
      const {planningStore}=await import('./store/planningStore')
      const {mobileReminderController:reminders}=await import('./lib/mobileReminderService')
      const {readyForSync}=await import('../../packages/nexus-core/src/cloud/workspaceStore')
      const {startWorkspaceSync}=await import('../../packages/nexus-core/src/cloud/workspaceSync')
      const {mountCloudAcceptance}=await import('../../packages/nexus-core/src/cloud/cloudAcceptance')
      const {signal}=operation
      await readyForSync([useApp,canvas,collections],signal)
      await planningStore.commandOwner.ready()
      if (signal.aborted) return
      stop=mountCloudAcceptance(native,scope,'mobile',(channel,signedIn)=>
        startWorkspaceSync('mobile',signedIn,scope,useApp,channel,planningStore,{canvas,collections,reminders}))
    })().catch(()=>{ if (!operation.signal.aborted) console.warn('Cloud-Testprofil konnte nicht geladen werden.') })
    return ()=>{operation.abort();stop?.()}
  }, [bootReady,bootFailure,cloudSession])
  const [bootFailureDetails, setBootFailureDetails] = useState<Array<{
    resource: string
    errorCode: string
    kind: string
  }> | null>(null)
  const [remoteDensity, setRemoteDensity] = useState<'compact' | 'comfortable' | 'spacious' | null>(null)
  const [remoteNavigation, setRemoteNavigation] = useState<'sidebar' | 'bottom-nav' | 'tabs' | null>(null)
  const [viewGuardState, setViewGuardState] = useState<{
    checking: boolean
    blockedView: string | null
    requiredTier: string | null
    reason: string | null
  }>({
    checking: false,
    blockedView: null,
    requiredTier: null,
    reason: null,
  })
  const [sidebarAutoPeek, setSidebarAutoPeek] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteText, setPaletteText] = useState('')
  const openPalette = useCallback((text = '') => { setPaletteText(text); setPaletteOpen(true) }, [])
  useEffect(() => { if (!paletteOpen) setPaletteText('') }, [paletteOpen])
  useEffect(() => {
    const open = (event: Event) => openPalette(typeof (event as CustomEvent).detail === 'string' ? (event as CustomEvent).detail : '')
    window.addEventListener('nx-open-spotlight', open)
    return () => window.removeEventListener('nx-open-spotlight', open)
  }, [])
  const t = useTheme()
  const mob = useMobile()
  const isTinyMobile = mob.isMobile && Math.min(mob.screenW, mob.screenH) <= 430
  const isTightMobile = mob.isMobile && mob.screenH <= 900
  const isLandscapeMobile = mob.isMobile && mob.isLandscape
  const runtimeRef = useRef<NexusRuntime | null>(null)
  const validatedAccessRef = useRef<Partial<Record<View, NexusViewAccessResult>>>({})
  const transitionStatsRef = useRef<NexusViewTransitionStats>({})
  const recentViewsRef = useRef<View[]>(['dashboard'])
  const previousTrackedViewRef = useRef<View>('dashboard')
  const warmupPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const preloadTelemetryRef = useRef<Partial<Record<View, { reports: number }>>>({})
  const lagSamplesRef = useRef<Array<{ ts: number; duration: number }>>([])
  const motionRecoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const guardRequestSeq = useRef(0)
  const [lagPressure, setLagPressure] = useState<'low' | 'elevated' | 'critical'>('low')
  const lowPowerMode = useMemo(() => isLowPowerDevice(), [])
  const { economy: motionSafetyLowPower, reduceMotion: effectiveReducedMotion, effects } = useDisplayPolicy({
    limitedHardware: lowPowerMode,
    minimal: t.qol?.motionProfile === 'minimal',
    reduceMotion: Boolean(t.qol?.reducedMotion),
    pressure: lagPressure,
  })
  const motionRuntime = useMemo(
    () => buildMotionRuntime(t, {
      lowPowerMode: motionSafetyLowPower,
      degradationLevel: effectiveReducedMotion ? 'static-safe' : motionSafetyLowPower ? 'composed-light' : 'full',
    }),
    [effectiveReducedMotion, motionSafetyLowPower, t],
  )
  useGlobalTypingAnimation(!mob.isMobile && !effectiveReducedMotion && !motionSafetyLowPower)
  const motionCssVars = useMemo(
    () =>
      ({
        '--nx-motion-quick': `${motionRuntime.quickMs}ms`,
        '--nx-motion-regular': `${motionRuntime.regularMs}ms`,
        '--nx-motion-hover-ease': motionRuntime.hoverEase,
        '--nx-motion-press-ease': motionRuntime.pressEase,
        '--nx-motion-settle-ease': motionRuntime.settleEase,
        '--nx-hover-lift': `${motionRuntime.hoverLiftPx}px`,
        '--nx-hover-scale': `${motionRuntime.hoverScale}`,
        '--nx-press-scale': `${motionRuntime.pressScale}`,
        '--nx-hover-extra-scale': `${motionRuntime.hoverExtraScale}`,
      }) as React.CSSProperties,
    [motionRuntime],
  )
  const isCoreView = useCallback(
    (candidate: View): candidate is CoreView =>
      Object.prototype.hasOwnProperty.call(NEXUS_VIEW_META, candidate),
    [],
  )

  useEffect(() => {
    configureRenderRuntime({
      lowPowerMode: motionSafetyLowPower,
      reducedMotion: effectiveReducedMotion,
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
    })
  }, [
    effectiveReducedMotion,
    motionRuntime.hoverEase,
    motionRuntime.hoverExtraScale,
    motionRuntime.hoverLiftPx,
    motionRuntime.hoverScale,
    motionRuntime.pressEase,
    motionRuntime.pressScale,
    motionRuntime.quickMs,
    motionRuntime.regularMs,
    motionRuntime.settleEase,
    motionSafetyLowPower,
  ])

  useEffect(() => {
    const sidebarStyle = (t as any).sidebarStyle
    const autoHideEnabled = Boolean(t.qol?.sidebarAutoHide) && sidebarStyle !== 'hidden'
    if (!autoHideEnabled) {
      setSidebarAutoPeek(false)
    }
  }, [t.qol?.sidebarAutoHide, (t as any).sidebarStyle])

  const viewAccessContext = useMemo(() => resolveNexusControlUserContext({
    userId: cloudSession?.user.id,
    username: cloudSession?.user.username,
    userTier: normalizeUserTier(cloudSession?.user.paymentTier) ?? 'free',
  }), [cloudSession])

  const emitViewFilterDebugEvents = useCallback((events: Array<{ viewId: string; reason: string }> | undefined) => {
    if (!Array.isArray(events) || events.length === 0) return
    const runtime = runtimeRef.current
    for (const item of events) {
      const viewId = String(item?.viewId || '')
      const reason = String(item?.reason || 'unknown')
      if (!viewId) continue
      console.info('[Nexus Mobile] view filtered by live model', { viewId, reason })
      runtime?.connection.publish('custom', {
        event: 'view_filtered',
        appId: 'mobile',
        viewId,
        reason,
      }, 'all')
    }
  }, [])

  const flushWarmupStats = useCallback(() => {
    const recentViews = recentViewsRef.current.filter((entry) => isCoreView(entry))
    void saveViewWarmupStats('mobile', {
      transitionStats: transitionStatsRef.current,
      recentViews,
    })
  }, [isCoreView])

  const scheduleWarmupStatsPersist = useCallback(() => {
    if (warmupPersistTimerRef.current !== null) {
      clearTimeout(warmupPersistTimerRef.current)
    }
    warmupPersistTimerRef.current = globalThis.setTimeout(() => {
      warmupPersistTimerRef.current = null
      flushWarmupStats()
    }, 900)
  }, [flushWarmupStats])

  const trackLagPressure = useCallback((durationMs: number) => {
    if (!Number.isFinite(durationMs) || durationMs < 80) return

    const nowTs = Date.now()
    lagSamplesRef.current = [
      ...lagSamplesRef.current.filter((sample) => nowTs - sample.ts <= 12_000),
      { ts: nowTs, duration: durationMs },
    ]

    const severeCount = lagSamplesRef.current.filter((sample) => sample.duration >= 180).length
    const mediumCount = lagSamplesRef.current.filter((sample) => sample.duration >= 120).length
    const nextPressure: 'low' | 'elevated' | 'critical' =
      severeCount >= 3 || mediumCount >= 6
        ? 'critical'
        : severeCount >= 1 || mediumCount >= 3
          ? 'elevated'
          : 'low'
    if (nextPressure === 'low') return
    // Keep critical protection until a quiet interval. Elevated pressure must also expire
    // when the user stops interacting, even if no more lag samples arrive.
    setLagPressure(previous => previous === 'critical' ? previous : nextPressure)
    if (motionRecoveryTimerRef.current !== null) clearTimeout(motionRecoveryTimerRef.current)
    motionRecoveryTimerRef.current = globalThis.setTimeout(() => {
      motionRecoveryTimerRef.current = null
      lagSamplesRef.current = []
      setLagPressure('low')
    }, nextPressure === 'critical' ? 25_000 : 12_000)
  }, [])

  useEffect(() => {
    let active = true
    void loadViewWarmupStats('mobile')
      .then((payload) => {
        if (!active) return
        transitionStatsRef.current = payload.transitionStats || {}
        const loadedRecent = (payload.recentViews || []) as View[]
        recentViewsRef.current = [
          view,
          ...loadedRecent.filter((entry) => entry !== view),
        ].slice(0, 8)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(
    () => () => {
      if (warmupPersistTimerRef.current !== null) {
        clearTimeout(warmupPersistTimerRef.current)
      }
      if (motionRecoveryTimerRef.current !== null) {
        clearTimeout(motionRecoveryTimerRef.current)
      }
      flushWarmupStats()
    },
    [flushWarmupStats],
  )

  useEffect(() => {
    setMountedViews((prev) => {
      const filtered = prev.filter((entry) => availableViews.includes(entry))
      if (availableViews.includes(view) && !filtered.includes(view)) {
        filtered.push(view)
      }
      if (filtered.length > 0) return filtered
      const fallback = availableViews[0] ?? 'dashboard'
      return [fallback]
    })
  }, [availableViews, view])

  const resolveBundleViews = useCallback((bundle: NexusLiveBundle | null) => {
    if (!bundle) return withDevDiagnosticsView(MOBILE_SAFE_STARTUP_VIEWS)

    const model = buildLiveViewModel({
      appId: 'mobile',
      catalog: bundle.catalog ?? null,
      schema: bundle.layoutSchema ?? null,
    })
    emitViewFilterDebugEvents(model.filterDebugEvents)
    const nextViews = model.views
      .map((candidate) => candidate as View)
      .filter((candidate) => VIEW_IDS.includes(candidate))

    return withDevDiagnosticsView(
      nextViews.length > 0 ? mergeUniqueViews(nextViews, ['dashboard', 'settings']) : MOBILE_SAFE_STARTUP_VIEWS,
    )
  }, [emitViewFilterDebugEvents])

  const applyLiveBundle = useCallback((bundle: NexusLiveBundle | null) => {
    const nextViews = resolveBundleViews(bundle)
    setAvailableViews(nextViews)
    setView((prev) => (nextViews.includes(prev) ? prev : nextViews[0]))

    if (bundle?.layoutSchema) {
      const profile = resolveLayoutProfile(bundle.layoutSchema, {
        mode: 'mobile',
        density: 'comfortable',
        navigation: 'bottom-nav',
      })
      setRemoteDensity(profile.density)
      setRemoteNavigation(profile.navigation)
    } else {
      setRemoteDensity(null)
      setRemoteNavigation(null)
    }
  }, [resolveBundleViews])

  const storeWarmupAccess = useCallback((resultByView: Record<string, NexusViewAccessResult>) => {
    const next: Partial<Record<View, NexusViewAccessResult>> = {
      ...validatedAccessRef.current,
    }
    Object.entries(resultByView || {}).forEach(([viewId, access]) => {
      const key = String(viewId || '') as View
      if (!VIEW_IDS.includes(key)) return
      next[key] ??= access
    })
    validatedAccessRef.current = next
  }, [])

  const preloadViewChunk = useCallback(
    async (viewId: View, timeoutMs?: number) => {
      const chunk = preloadMobileViewChunk(viewId)
      if (!chunk) return

      const budget = timeoutMs ?? (
        lagPressure === 'critical'
          ? 90
          : lagPressure === 'elevated'
            ? 130
            : lowPowerMode
              ? 180
              : 80
      )
      const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const result = await withTimeoutResult(chunk.promise, budget)
      const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const durationMs = Number(Math.max(0, endedAt - startedAt).toFixed(2))

      const telemetry = preloadTelemetryRef.current[viewId] || { reports: 0 }
      const shouldReport = telemetry.reports < 8 || result.timedOut
      if (shouldReport) {
        telemetry.reports += 1
        preloadTelemetryRef.current[viewId] = telemetry
        const runtime = runtimeRef.current
        runtime?.connection.publish('custom', {
          event: 'view_preload',
          appId: 'mobile',
          viewId,
          cacheStatus: chunk.warm ? 'hit' : 'miss',
          durationMs,
          timedOut: result.timedOut,
          lagPressure,
        }, 'all')
      }

      const recordCustomMetric = (runtimeRef.current?.performance as any)?.recordCustomMetric
      if (typeof recordCustomMetric === 'function') {
        try {
          recordCustomMetric.call(runtimeRef.current?.performance, 'mobile.view_preload_ms', durationMs, 'ms')
          if (result.timedOut) {
            recordCustomMetric.call(runtimeRef.current?.performance, 'mobile.view_preload_timeout', 1, 'count')
          }
        } catch {
          // best-effort only
        }
      }
    },
    [lagPressure, lowPowerMode],
  )

  useEffect(() => {
    if (showSignIn) return
    const hardenedSafeStartupViews = withDevDiagnosticsView(MOBILE_SAFE_STARTUP_VIEWS)
    applyLiveBundle(null)
    guardRequestSeq.current += 1
    setViewGuardState({ checking: false, blockedView: null, requiredTier: null, reason: null })
    let active = true

    const runtime = createNexusRuntime({
      appId: 'mobile',
      appVersion: '6.0.1',
      control: {
        enabled: Boolean(cloudSession),
        baseUrl,
        token: cloudSession?.token,
        deviceId,
        deviceLabel: MOBILE_DEVICE_LABEL,
        fetchImpl,
        sampleRate: 0.35,
        flushIntervalMs: 12_000,
        releasePollIntervalMs: 30_000,
        viewValidationFailOpen: false,
        viewValidationCacheMs: 120_000,
        requestTimeoutMs: lowPowerMode ? 7_200 : 5_200,
        readRetryMax: lowPowerMode ? 3 : 2,
        readRetryBaseMs: 220,
        readRetryMaxMs: 1_900,
      },
      performance: {
        collectMemoryMs: 60_000,
        summaryIntervalMs: 60_000,
        maxMetricsPerMinute: 60,
        reportToBus: false,
      },
      liveSync: {
        enabled: Boolean(cloudSession),
        channel: 'production',
        immediate: false,
        onUpdate: (event) => {
          if (active) applyLiveBundle(event.bundle)
        },
      },
    })
    runtime.start()
    const hideTelemetryStatus = runtime.control.showTelemetryStatus()
    runtime.control.setViewValidationDefaults(viewAccessContext)
    runtimeRef.current = runtime
    const reportLag = (import.meta as any).env?.VITE_NEXUS_LAG_PROBE === '1'
    const stopLagProbe = installRuntimeLagProbe({
      onEvent: (event) => {
        trackLagPressure(event.durationMs)
        if (!reportLag) return
        const metric = Number(event.durationMs.toFixed(2))
        const recordCustomMetric = (runtime.performance as any)?.recordCustomMetric
        if (typeof recordCustomMetric === 'function') {
          try {
            recordCustomMetric.call(runtime.performance, 'mobile.ui_lag_ms', metric, 'ms')
          } catch {
            // best-effort only
          }
        }
        runtime.connection.publish('custom', {
          event: event.kind,
          appId: 'mobile',
          durationMs: metric,
          detail: event.kind === 'long-task'
            ? { name: event.name }
            : { interaction: event.interaction },
        }, 'all')
        if (metric >= 120) {
          console.warn('[Nexus Mobile] interaction lag detected', event)
        }
      },
    })
    validatedAccessRef.current = {}
    const bootBudgetMs = lowPowerMode
      ? MOBILE_BOOT_BLOCK_BUDGET_LOW_POWER_MS
      : MOBILE_BOOT_BLOCK_BUDGET_MS
    const forceBootReadyTimer = window.setTimeout(() => {
      if (!active) return
      setBootProgress(100)
      setBootStage('Schnellstart aktiv, Rest wird im Hintergrund geladen...')
      setBootReady(true)
    }, bootBudgetMs)
    setBootFailure(null)
    setBootFailureDetails(null)
    setBootProgress(8)
    setBootStage('Nexus Runtime wird gestartet...')

    void preloadMobileViews(hardenedSafeStartupViews, {
      eagerLimit: lowPowerMode ? 1 : 2,
      includeDeferred: false,
    })

    const setBootStep = (progress: number, stage: string) => {
      if (!active) return
      setBootProgress((prev) => Math.max(prev, progress))
      setBootStage(stage)
    }

    void (async () => {
      try {
        if (!cloudSession) return
        setBootStep(24, 'Lade Nexus Cloud-Status...')
        const [catalogResult, layoutResult, releaseResult] = await Promise.all([
          runtime.control.fetchCatalog({
            appId: 'mobile',
            channel: 'production',
            forceRefresh: false,
            cacheTtlMs: 120_000,
          }),
          runtime.control.fetchLayoutSchema({
            appId: 'mobile',
            channel: 'production',
            forceRefresh: false,
            cacheTtlMs: 120_000,
          }),
          runtime.control.fetchCurrentRelease({
            appId: 'mobile',
            channel: 'production',
            forceRefresh: false,
            cacheTtlMs: 60_000,
          }),
        ])

        if (!active) return
        const failedResources = [
          ['catalog', catalogResult.errorCode, catalogResult.item],
          ['layout', layoutResult.errorCode, layoutResult.item],
          ['release', releaseResult.errorCode, releaseResult.item],
        ]
          .filter(([, errorCode, item]) => Boolean(errorCode) || !item)
          .map(([resource, errorCode]) => ({
            resource: String(resource),
            errorCode: String(errorCode || 'INVALID_PAYLOAD'),
            kind: describeBootstrapFailureKind(errorCode),
          }))

        if (failedResources.length > 0) {
          if (failedResources.some(entry => entry.errorCode === 'HTTP_401')) {
            expireSession()
            return
          }
          const offlineOnly = failedResources.every((entry) => isOfflineBootstrapResourceError(entry.errorCode))
          const recoverableOnly = failedResources.every((entry) =>
            entry.errorCode === 'HTTP_403' || isRecoverableBootstrapResourceError(entry.errorCode),
          )
          const shouldUseSafeFallback = recoverableOnly && hardenedSafeStartupViews.length > 0
          runtime.connection.publish(
            'custom',
            {
              event: 'mobile_bootstrap_resources_partial',
              appId: 'mobile',
              failedResources,
              fallbackStartupViews: shouldUseSafeFallback ? hardenedSafeStartupViews : [],
            },
            'all',
          )
          if (!offlineOnly && !shouldUseSafeFallback) {
            if (active) {
              setBootFailureDetails(failedResources)
            }
            throw new Error(`CONTROL_API_BOOTSTRAP_FAILED (${failedResources.map((entry) => `${entry.resource}:${entry.errorCode}`).join(', ')})`)
          }
          if (shouldUseSafeFallback) {
            console.warn('[Nexus Mobile] bootstrap fallback to safe startup views', {
              failedResources,
              fallbackViews: hardenedSafeStartupViews,
            })
            setBootStep(42, 'Nexus Cloud teilweise nicht erreichbar, sichere lokale Views werden genutzt...')
          }
        }

        const hasPartialBootstrapPayload = Boolean(
          catalogResult.item || layoutResult.item || releaseResult.item,
        )
        const bundle: NexusLiveBundle | null = hasPartialBootstrapPayload
          ? {
              appId: 'mobile',
              channel: 'production',
              catalog: catalogResult.item ?? null,
              layoutSchema: layoutResult.item ?? null,
              release: releaseResult.item ?? null,
            }
          : null

        if (!active) return
        applyLiveBundle(bundle)
        setBootStep(54, 'Validiere verfuegbare Views...')
        const startupViewsFromBundle = bundle
          ? resolveBundleViews(bundle)
          : hardenedSafeStartupViews
        const startupViews = startupViewsFromBundle.length > 0
          ? startupViewsFromBundle
          : hardenedSafeStartupViews
        if (startupViews.length === 0) {
          throw new Error('CONTROL_API_BOOTSTRAP_FAILED (NO_STARTUP_VIEWS)')
        }
        const prioritizedStartupViews = orderMobilePreloadViews(startupViews)
        setAvailableViews(startupViews)
        setView((prev) => (startupViews.includes(prev) ? prev : startupViews[0]))
        // Keep visited drafts when the catalog refreshes. Opening every hidden
        // editor at startup also starts their subscriptions, timers and parsing.
        setMountedViews(previous => previous.filter(id => startupViews.includes(id)))
        setViewGuardState({
          checking: false,
          blockedView: null,
          requiredTier: null,
          reason: null,
        })
        // Each navigation validates access independently. A slow prefetch must
        // neither delay the first paint nor replace a newer access decision.
        void runtime.control.warmupViewAccess(prioritizedStartupViews, {
          ...viewAccessContext, forceRefresh: false, concurrency: lowPowerMode ? 2 : 4,
        }).then(warmup => {
          if (active) storeWarmupAccess(warmup.resultByView)
        }).catch(() => {})
        setBootStep(100, 'Startsequenz abgeschlossen')
      } catch (error) {
        const reason = error instanceof Error && error.message
          ? error.message
          : 'CONTROL_API_UNAVAILABLE'
        console.error('Nexus Mobile bootstrap failed', error)
        if (!active) return
        setBootFailure(reason)
      } finally {
        if (active) {
          setBootProgress(100)
          setBootReady(true)
        }
      }
    })()

    return () => {
      active = false
      clearTimeout(forceBootReadyTimer)
      stopLagProbe()
      hideTelemetryStatus()
      runtime.control.setToken('')
      runtime.stop()
      runtimeRef.current = null
      validatedAccessRef.current = {}
    }
  }, [applyLiveBundle, baseUrl, cloudSession, deviceId, expireSession, fetchImpl, lowPowerMode, resolveBundleViews, showSignIn, storeWarmupAccess, trackLagPressure, viewAccessContext])

  useEffect(() => {
    const safeFont = sanitizeGlobalFont(
      t.globalFont,
      GLOBAL_FONTS.map((font) => font.value),
      'system-ui',
    )
    const requestedFont = t.globalFont || 'system-ui'
    if (requestedFont !== safeFont) {
      t.setGlobalFont(safeFont)
    }

    loadMobileFont(safeFont)
    // Keep monospace editors and document font preferences independent.
    const family = !safeFont || safeFont === 'system-ui'
      ? '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", sans-serif'
      : safeFont
    document.documentElement.style.setProperty('--nx-font', family)
  }, [t.globalFont, t.setGlobalFont])

  useEffect(() => {
    applyAccessibilityFlags({
      reducedMotion: effectiveReducedMotion,
      highContrast: t.qol?.highContrast ?? false,
    })
  }, [effectiveReducedMotion, t.qol?.highContrast])

  useEffect(() => {
    const sz = t.qol?.fontSize ?? (mob.isMobile ? 14 : 14)
    applyTypographyScale({
      fontSize: sz,
      baseline: 14,
      useUiScale: false,
    })
  }, [t.qol?.fontSize, mob.isMobile])

  useEffect(() => {
    applyPanelDensity(remoteDensity || t.qol?.panelDensity || 'comfortable')
  }, [remoteDensity, t.qol?.panelDensity])

  useEffect(() => {
    applySafeAreaInsets(mob.safeTop, mob.safeBottom)
  }, [mob.safeTop, mob.safeBottom])

  useEffect(() => {
    const root = document.documentElement
    if (!mob.isMobile) {
      delete root.dataset.nxMobileCompact
      delete root.dataset.nxMobileCompactSize
      delete root.dataset.nxMobileCompactHeight
      delete root.dataset.nxMobileOrientation
      return
    }
    root.dataset.nxMobileCompact = '1'
    root.dataset.nxMobileCompactSize = isTinyMobile ? 'small' : 'regular'
    root.dataset.nxMobileCompactHeight = isTightMobile ? 'tight' : 'regular'
    root.dataset.nxMobileOrientation = isLandscapeMobile ? 'landscape' : 'portrait'
    return () => {
      delete root.dataset.nxMobileCompact
      delete root.dataset.nxMobileCompactSize
      delete root.dataset.nxMobileCompactHeight
      delete root.dataset.nxMobileOrientation
    }
  }, [isLandscapeMobile, isTightMobile, isTinyMobile, mob.isMobile])

  useEffect(() => {
    if (!mob.isMobile) return
    const root = document.documentElement
    const resolveViewportDimension = (candidate: unknown, fallback: number) => {
      const numeric = Number(candidate)
      if (!Number.isFinite(numeric)) return fallback
      // iOS/WebKit can transiently report 0 or near-zero visualViewport sizes.
      if (numeric < 120) return fallback
      return numeric
    }
    const syncTouchMode = () => {
      const prefersCoarsePointer =
        window.matchMedia('(pointer: coarse)').matches
        || window.matchMedia('(hover: none)').matches
      root.dataset.nxTouch = prefersCoarsePointer ? 'coarse' : 'fine'
    }
    const syncViewport = () => {
      const viewport = window.visualViewport
      if (viewport && viewport.scale > 1.01) return
      const fallbackWidth = Math.max(120, Math.round(window.innerWidth || 390))
      const fallbackHeight = Math.max(120, Math.round(window.innerHeight || 844))
      const viewportWidth = Math.round(
        resolveViewportDimension(viewport?.width, fallbackWidth),
      )
      const viewportHeight = Math.round(
        resolveViewportDimension(viewport?.height, fallbackHeight),
      )
      const viewportOffsetTop = Math.max(0, Math.round(viewport?.offsetTop ?? 0))
      root.style.setProperty('--nx-mobile-vw', `${viewportWidth}px`)
      root.style.setProperty('--nx-mobile-vh', `${viewportHeight}px`)
      root.style.setProperty('--nx-mobile-viewport-top', `${viewportOffsetTop}px`)
    }
    let rafId: number | null = null
    const queueViewportSync = () => {
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        syncViewport()
      })
    }
    const viewport = window.visualViewport
    const coarsePointerQuery = window.matchMedia('(pointer: coarse)')
    const hoverNoneQuery = window.matchMedia('(hover: none)')

    syncTouchMode()
    queueViewportSync()

    window.addEventListener('resize', queueViewportSync, { passive: true })
    window.addEventListener('orientationchange', queueViewportSync)
    viewport?.addEventListener('resize', queueViewportSync)
    viewport?.addEventListener('scroll', queueViewportSync)
    if (typeof coarsePointerQuery.addEventListener === 'function') {
      coarsePointerQuery.addEventListener('change', syncTouchMode)
      hoverNoneQuery.addEventListener('change', syncTouchMode)
    } else {
      coarsePointerQuery.addListener(syncTouchMode)
      hoverNoneQuery.addListener(syncTouchMode)
    }

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
      }
      window.removeEventListener('resize', queueViewportSync)
      window.removeEventListener('orientationchange', queueViewportSync)
      viewport?.removeEventListener('resize', queueViewportSync)
      viewport?.removeEventListener('scroll', queueViewportSync)
      if (typeof coarsePointerQuery.removeEventListener === 'function') {
        coarsePointerQuery.removeEventListener('change', syncTouchMode)
        hoverNoneQuery.removeEventListener('change', syncTouchMode)
      } else {
        coarsePointerQuery.removeListener(syncTouchMode)
        hoverNoneQuery.removeListener(syncTouchMode)
      }
      delete root.dataset.nxTouch
      for (const key of ['--nx-mobile-vw','--nx-mobile-vh','--nx-mobile-viewport-top']) root.style.removeProperty(key)
    }
  }, [mob.isMobile])

  useEffect(() => {
    const previous = previousTrackedViewRef.current
    if (previous !== view) {
      const bucket = transitionStatsRef.current[previous] || {}
      bucket[view] = (bucket[view] || 0) + 1
      transitionStatsRef.current[previous] = bucket
    }
    previousTrackedViewRef.current = view
    recentViewsRef.current = [
      view,
      ...recentViewsRef.current.filter((entry) => entry !== view),
    ].slice(0, 8)
    scheduleWarmupStatsPersist()

    const runtime = runtimeRef.current
    if (!runtime) return

    runtime.connection.sendNavigation(view)
    runtime.connection.syncState('mobile.activeView', view)
    runtime.connection.syncState('mobile.isMobile', mob.isMobile)
    runtime.performance.trackViewRender(`mobile:${view}`)
  }, [mob.isMobile, scheduleWarmupStatsPersist, view])

  const authorizeView = useCallback(async (next: View, quiet = false) => {
    if (next === 'settings') return true
    const runtime = runtimeRef.current
    if (!runtime || !availableViews.includes(next) || (next === 'diagnostics' && !(import.meta as any).env?.DEV)) return false
    try {
      const access = await runtime.control.validateViewAccess(next, viewAccessContext)
      if (runtime !== runtimeRef.current) return false
      if (access.reason === 'VIEW_VALIDATION_HTTP_401_FAIL_CLOSED') {
        expireSession()
        return false
      }
      validatedAccessRef.current = { ...validatedAccessRef.current, [next]: access }
      if (!quiet && !access.allowed) setViewGuardState({
        checking: false, blockedView: next,
        requiredTier: access.requiredTier || 'paid', reason: access.reason || 'PAYWALL_BLOCKED',
      })
      return !!access.allowed
    } catch {
      if (!quiet && runtime === runtimeRef.current) setViewGuardState({
        checking: false, blockedView: next, requiredTier: null, reason: 'ACCESS_UNAVAILABLE',
      })
      return false
    }
  }, [availableViews, expireSession, viewAccessContext])
  const authorizeStudio = useCallback((area: View) => authorizeView(area, true), [authorizeView])

  const requestViewChange = useCallback(async (nextRaw: unknown) => {
    const next = String(nextRaw || '').toLowerCase() as View
    if (next === 'diagnostics' && !(import.meta as any).env?.DEV) return
    if (!availableViews.includes(next)) return
    if (next === view) return
    const requestId = ++guardRequestSeq.current

    const runtime = runtimeRef.current
    if (next === 'settings' || (!runtime && MOBILE_SAFE_STARTUP_VIEWS.includes(next))) {
      setView(next)
      setMountedViews((prev) => (prev.includes(next) ? prev : [...prev, next]))
      void preloadViewChunk(next)
      setViewGuardState({
        checking: false,
        blockedView: null,
        requiredTier: null,
        reason: null,
      })
      return
    }
    if (!runtime) return

    const cachedAccess = validatedAccessRef.current[next]
    if (cachedAccess) {
      if (cachedAccess.allowed) {
        void preloadViewChunk(next)
        setView(next)
        setMountedViews((prev) => (prev.includes(next) ? prev : [...prev, next]))
        setViewGuardState({
          checking: false,
          blockedView: null,
          requiredTier: null,
          reason: null,
        })
        return
      }

      setViewGuardState({
        checking: false,
        blockedView: next,
        requiredTier: cachedAccess.requiredTier || 'paid',
        reason: cachedAccess.reason || 'PAYWALL_BLOCKED',
      })
      return
    }

    void preloadViewChunk(next)
    setViewGuardState((prev) => ({
      ...prev,
      checking: true,
      blockedView: null,
      requiredTier: null,
      reason: null,
    }))
    let access: NexusViewAccessResult
    try {
      access = await runtime.control.validateViewAccess(next, viewAccessContext)
    } catch {
      if (requestId === guardRequestSeq.current) setViewGuardState({
        checking: false, blockedView: next, requiredTier: null, reason: 'ACCESS_UNAVAILABLE',
      })
      return
    }
    if (requestId !== guardRequestSeq.current || runtime !== runtimeRef.current) return
    if (access.reason === 'VIEW_VALIDATION_HTTP_401_FAIL_CLOSED') {
      expireSession()
      return
    }
    validatedAccessRef.current = {
      ...validatedAccessRef.current,
      [next]: access,
    }

    if (access.allowed) {
      setView(next)
      setMountedViews(prev => prev.includes(next) ? prev : [...prev, next])
      setViewGuardState({
        checking: false,
        blockedView: null,
        requiredTier: null,
        reason: null,
      })
      return
    }

    setViewGuardState({
      checking: false,
      blockedView: next,
      requiredTier: access.requiredTier || 'paid',
      reason: access.reason || 'PAYWALL_BLOCKED',
    })
  }, [availableViews, expireSession, preloadViewChunk, view, viewAccessContext])
  useEffect(() => bindCloudNavigation(availableViews, requestViewChange), [availableViews, requestViewChange])

  useEffect(() => {
    if (!bootReady || motionSafetyLowPower || lagPressure !== 'low' || document.hidden) return
    const warmupMaxItems = 1
    const coreAvailableViews = availableViews.filter(candidate =>
      isCoreView(candidate) && !MOBILE_HEAVY_PRELOAD_VIEWS.has(candidate))
    const coreMountedViews = mountedViews.filter((candidate) => isCoreView(candidate))
    const coreRecentViews = recentViewsRef.current.filter((candidate) => isCoreView(candidate))
    const currentCoreView = isCoreView(view) ? view : 'dashboard'
    const queue = buildAdaptiveViewWarmupPlan({
      currentView: currentCoreView,
      availableViews: coreAvailableViews,
      mountedViews: coreMountedViews,
      transitionStats: transitionStatsRef.current,
      recentViews: coreRecentViews,
      maxItems: warmupMaxItems,
    }) as View[]
    if (queue.length === 0) return

    const warmupPerViewBudgetMs = 140
    let cancelled = false
    const warmup = () => {
      if (cancelled) return
      void (async () => {
        for (const candidate of queue) {
          if (cancelled || document.hidden || candidate === view || MOBILE_HEAVY_PRELOAD_VIEWS.has(candidate)) break
          await preloadViewChunk(candidate, warmupPerViewBudgetMs)
        }
      })()
    }

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const handle = (window as any).requestIdleCallback(warmup, { timeout: 1_000 })
      return () => {
        cancelled = true
        ;(window as any).cancelIdleCallback?.(handle)
      }
    }

    const fallbackHandle = globalThis.setTimeout(warmup, 80)
    return () => {
      cancelled = true
      clearTimeout(fallbackHandle)
    }
  }, [availableViews, bootReady, lagPressure, motionSafetyLowPower, mountedViews, preloadViewChunk, view])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open], [data-application-capture]')) return
      const target = e.target as HTMLElement | null
      const isEditing = Boolean(
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable),
      )

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((s) => !s)
      } else if (!isEditing && (e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) {
        const coreAvailableViews = availableViews.filter((candidate) => isCoreView(candidate))
        const nextView = resolveViewHotkey(Number(e.key) - 1, coreAvailableViews) as View | null
        if (!nextView) return
        e.preventDefault()
        void requestViewChange(nextView)
      } else if (!isEditing && (e.metaKey || e.ctrlKey) && (e.key === '[' || e.key === ']')) {
        const coreAvailableViews = availableViews.filter((candidate) => isCoreView(candidate))
        const orderedViews = orderViewsForNavigation(coreAvailableViews) as View[]
        if (orderedViews.length < 2) return
        const currentIndex = Math.max(0, orderedViews.indexOf(view))
        const delta = e.key === ']' ? 1 : -1
        const nextIndex = (currentIndex + delta + orderedViews.length) % orderedViews.length
        const nextView = orderedViews[nextIndex]
        if (!nextView || nextView === view) return
        e.preventDefault()
        void requestViewChange(nextView)
      } else if (e.key === 'Escape') {
        setPaletteOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [availableViews, isCoreView, requestViewChange, view])

  if (showSignIn) return <MobileAccountScreen />

  if (!bootReady) {
    return (
      <BootSequenceScreen
        appName='Nexus Mobile'
        progress={bootProgress}
        stage={bootStage}
        accent={t.accent}
        accent2={t.accent2}
      />
    )
  }

  if (bootFailure) {
    return (
      <div style={{
        width: '100%',
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #1a0909 0%, #0c111b 100%)',
        color: '#ffe5e2',
        fontFamily: 'system-ui, sans-serif',
        padding: 18,
      }}>
        <div style={{
          maxWidth: 620,
          borderRadius: 14,
          border: '1px solid rgba(255,69,58,0.45)',
          background: 'rgba(255,69,58,0.12)',
          padding: 14,
          fontSize: 13,
          lineHeight: 1.45,
        }}>
          <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>
            Nexus Cloud nicht verfuegbar
          </div>
          <div>
            Nexus Mobile wurde kontrolliert gestoppt, weil serverseitige
            Account-Funktionen fuer diese Sitzung nicht verfuegbar sind.
          </div>
          <div style={{ marginTop: 8 }}>
            {describePublicBootFailure(bootFailure)}
          </div>
          {bootFailureDetails && bootFailureDetails.length > 0 ? (
            <div style={{ marginTop: 8, fontSize: 12, opacity: 0.9 }}>
              {bootFailureDetails.map((entry) => (
                <div key={`${entry.resource}-${entry.errorCode}`}>
                  - {describePublicBootstrapResource(entry.resource)}: {entry.kind}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    )
  }

  const bgStyles = effects === 'full'
    ? buildBackground(t.background, t.bg, t.mode)
    : { background: t.bg }
  const sidebarLeft = (t as any).sidebarPosition !== 'right'
  const toolbarBottom = t.toolbar?.position !== 'top'
  const toolbarVisible = t.toolbar?.visible !== false
  const sidebarHidden = (t as any).sidebarStyle === 'hidden'
  const sidebarAutoHideEnabled = Boolean(t.qol?.sidebarAutoHide) && !sidebarHidden
  const sidebarExpanded = !sidebarAutoHideEnabled || sidebarAutoPeek
  const collapsedSidebarWidth = sidebarAutoHideEnabled ? 12 : t.sidebarWidth
  const effectiveSidebarWidth = sidebarHidden ? 0 : (sidebarExpanded ? t.sidebarWidth : collapsedSidebarWidth)
  const showMobileTabsNav = remoteNavigation === 'tabs'
  const studio = <AgentStudioHost key={JSON.stringify([studioWorkspace.id, cloudSession?.user.id, availableViews])}
    name={studioWorkspace.name} getState={studioStore.getState} authorize={authorizeStudio}
    dark={t.mode === 'dark'} reduced={effectiveReducedMotion} />
  const mobileNav = <MobileNav view={view} availableViews={availableViews} safeBottom={mob.safeBottom}
    top={showMobileTabsNav} onChange={v => { void requestViewChange(v) }} />

  const viewHostNode = (
    <MobileViewHost
      view={view}
      mountedViews={mountedViews}
      availableViews={availableViews}
      reducedMotion={effectiveReducedMotion}
      pageTransitions={t.animations.pageTransitions && !motionSafetyLowPower}
      onRequestViewChange={requestViewChange}
    />
  )

  const toolbarEl = (!mob.isMobile && toolbarVisible) ? (
    <div style={{
      position: 'relative', zIndex: 500,
      display: 'flex', justifyContent: 'center',
      padding: toolbarBottom ? '0 0 6px' : '6px 0 0',
      pointerEvents: 'none',
    }}>
      <div style={{ pointerEvents: 'auto' }}>
        <NexusToolbar setView={(v: any) => { void requestViewChange(v) }} />
      </div>
    </div>
  ) : null

  // ── MOBILE LAYOUT ───────────────────────────────────────────────────────
  if (mob.isMobile) {
    return (
      <MobileShellLayout
        theme={t}
        motionRuntime={motionRuntime}
        motionCssVars={motionCssVars}
        backgroundStyles={bgStyles}
        effects={effects}
        accentRgb={hexToRgb(t.accent)}
        accent2Rgb={hexToRgb(t.accent2)}
        fontSize="max(0.94rem, var(--nx-font-size, 15px))"
      >
        {reminderOverlay}{studio}
        <div className="nx-mobile-frame" style={{
          ['--nx-mobile-nav-height' as any]: '0px',
          display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0,
          overscrollBehavior: 'none',
          paddingTop: 'env(safe-area-inset-top, 0px)',
          position: 'relative', top: 'var(--nx-mobile-viewport-top, 0px)',
        }}>
        <MobileCommandBar authorize={authorizeView} view={view} available={availableViews} navigate={v => { void requestViewChange(v) }}
          initialQuery={paletteText} searchOpen={paletteOpen} setSearchOpen={setPaletteOpen} />
        <MobileWalkthrough view={view} available={availableViews} setView={v => { void requestViewChange(v) }} />
        {(viewGuardState.checking || viewGuardState.blockedView) ? (
          <div style={{ padding: '8px 12px 0', flexShrink: 0, zIndex: 4 }}>
            {viewGuardState.checking ? (
              <div
                style={{
                  borderRadius: 10,
                  padding: '8px 10px',
                  fontSize: 12,
                  fontWeight: 700,
                  background: t.mode === 'dark' ? 'rgba(6,12,24,0.82)' : 'rgba(255,255,255,0.88)',
                  border: `1px solid rgba(${hexToRgb(t.accent)},0.34)`,
                  color: t.accent,
                }}
              >
                Zugriff wird geprüft …
              </div>
            ) : null}
            {viewGuardState.blockedView ? (
              <div
                style={{
                  borderRadius: 10,
                  padding: '9px 10px',
                  fontSize: 12,
                  fontWeight: 700,
                  marginTop: viewGuardState.checking ? 8 : 0,
                  background: 'rgba(255,69,58,0.14)',
                  border: '1px solid rgba(255,69,58,0.45)',
                  color: t.mode === 'dark' ? '#ffd8d2' : '#5e1810',
                }}
              >
                  Dieser Bereich ist für die aktuelle Sitzung gesperrt.
                </div>
              ) : null}
          </div>
        ) : null}

        {showMobileTabsNav && mobileNav}
        <main className="nx-mobile-main" style={{ minHeight: 0, flex: 1, overflow: 'hidden' }}>
          {viewHostNode}
        </main>
        {!showMobileTabsNav && mobileNav}
        <NexusTerminal authorize={authorizeView} setView={v => { void requestViewChange(v) }} available={availableViews} openPalette={openPalette} />
        </div>
      </MobileShellLayout>
    )
  }

  return (
    <React.Suspense fallback={<div role="status">Nexus wird geladen …</div>}>
      <MobileShellLayout
        theme={t}
        motionRuntime={motionRuntime}
        motionCssVars={motionCssVars}
        backgroundStyles={bgStyles}
        effects={effects}
        accentRgb={hexToRgb(t.accent)}
        accent2Rgb={hexToRgb(t.accent2)}
        fontSize='var(--nx-font-size, 14px)'
      >
      {reminderOverlay}{studio}
      <TitleBar
        showDiagnosticsButton={Boolean((import.meta as any).env?.DEV)}
        onOpenDiagnostics={() => { void requestViewChange('diagnostics') }}
      />
      {(viewGuardState.checking || viewGuardState.blockedView) ? (
        <div style={{ padding: '8px 12px 0', flexShrink: 0, zIndex: 4 }}>
          {viewGuardState.checking ? (
            <div
              style={{
                borderRadius: 10,
                padding: '8px 10px',
                fontSize: 12,
                fontWeight: 700,
                background: t.mode === 'dark' ? 'rgba(6,12,24,0.82)' : 'rgba(255,255,255,0.88)',
                border: `1px solid rgba(${hexToRgb(t.accent)},0.34)`,
                color: t.accent,
              }}
            >
              Zugriff wird geprüft …
            </div>
          ) : null}
          {viewGuardState.blockedView ? (
            <div
              style={{
                borderRadius: 10,
                padding: '9px 10px',
                fontSize: 12,
                fontWeight: 700,
                marginTop: viewGuardState.checking ? 8 : 0,
                background: 'rgba(255,69,58,0.14)',
                border: '1px solid rgba(255,69,58,0.45)',
                color: t.mode === 'dark' ? '#ffd8d2' : '#5e1810',
              }}
            >
              Dieser Bereich ist für die aktuelle Sitzung gesperrt.
            </div>
          ) : null}
        </div>
      ) : null}
      <div style={{
        display: 'flex', flex: 1, overflow: 'hidden', minHeight: 0,
        flexDirection: sidebarLeft ? 'row' : 'row-reverse',
        position: 'relative',
      }}>
        <div
          className='nx-motion-surface'
          style={{
            width: effectiveSidebarWidth,
            flexShrink: 0,
            height: '100%',
            overflow: 'hidden',
            transition: `width ${motionRuntime.quickMs}ms cubic-bezier(0.2, 0.8, 0.2, 1)`,
            pointerEvents: sidebarAutoHideEnabled && !sidebarExpanded ? 'none' : 'auto',
          }}
          onMouseEnter={() => {
            if (sidebarAutoHideEnabled) setSidebarAutoPeek(true)
          }}
          onMouseLeave={() => {
            if (sidebarAutoHideEnabled) setSidebarAutoPeek(false)
          }}
        >
          <Sidebar
            view={view}
            availableViews={availableViews}
            onChange={(v: any) => { void requestViewChange(v) }}
          />
        </div>
        {sidebarAutoHideEnabled && !sidebarExpanded ? (
          <div
            onMouseEnter={() => setSidebarAutoPeek(true)}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              [sidebarLeft ? 'left' : 'right']: 0,
              width: 14,
              zIndex: 55,
              cursor: 'ew-resize',
              background: sidebarLeft
                ? 'linear-gradient(90deg, rgba(255,255,255,0.14), transparent)'
                : 'linear-gradient(270deg, rgba(255,255,255,0.14), transparent)',
              opacity: 0.48,
            }}
          />
        ) : null}
        <div
          className='nx-motion-surface'
          style={{
          flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column',
          position: 'relative', minHeight: 0,
        }}
        >
          {!toolbarBottom && toolbarEl}
          <DesktopPage
            initial={motionRuntime.pageInitial}
            animate={motionRuntime.pageAnimate}
            exit={motionRuntime.pageExit}
            transition={motionRuntime.pageTransition}
            style={{ flex: 1, overflow: 'hidden', height: '100%', minHeight: 0, position: 'relative' }}
          >
            <div style={{ position: 'relative', height: '100%', minHeight: 0, overflow: 'hidden' }}>
              {viewHostNode}
            </div>
          </DesktopPage>
          <NexusTerminal authorize={authorizeView} setView={(v: any) => { void requestViewChange(v) }} available={availableViews} openPalette={openPalette} />
          {toolbarBottom && toolbarEl}
        </div>
      </div>
      <MobileCommandBar authorize={authorizeView} view={view} available={availableViews} navigate={v => { void requestViewChange(v) }}
        initialQuery={paletteText} searchOpen={paletteOpen} setSearchOpen={setPaletteOpen} />
      <MobileWalkthrough view={view} available={availableViews} setView={v => { void requestViewChange(v) }} />
      </MobileShellLayout>
    </React.Suspense>
  )
}
