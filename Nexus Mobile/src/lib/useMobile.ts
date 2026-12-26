import { Capacitor } from '@capacitor/core'
import { useState, useEffect } from 'react'

export interface MobileState {
  isMobile: boolean       // touch layout, also used in landscape and on tablets
  isTablet: boolean       // 768–1024px
  isDesktop: boolean      // > 1024px
  isNative: boolean       // running in Capacitor
  safeTop: number         // safe area inset top (notch)
  safeBottom: number      // safe area inset bottom (home bar)
  screenW: number
  screenH: number
  isLandscape: boolean
}

function getSafeArea(side: 'top'|'right'|'bottom'|'left'): number {
  if (typeof window === 'undefined') return 0
  const val = getComputedStyle(document.documentElement).getPropertyValue(`--sat-${side}`)
  return parseInt(val) || 0
}

function readViewportSize() {
  if (typeof window === 'undefined') return { width: 390, height: 844 }
  const viewport = window.visualViewport && window.visualViewport.scale <= 1.01 ? window.visualViewport : null
  const fallbackWidth = Math.max(120, Math.round(window.innerWidth || 390))
  const fallbackHeight = Math.max(120, Math.round(window.innerHeight || 844))
  const viewportWidth = Number(viewport?.width)
  const viewportHeight = Number(viewport?.height)
  const width = Math.round(
    Number.isFinite(viewportWidth) && viewportWidth >= 120
      ? viewportWidth
      : fallbackWidth,
  )
  const height = Math.round(
    Number.isFinite(viewportHeight) && viewportHeight >= 120
      ? viewportHeight
      : fallbackHeight,
  )
  return { width, height }
}

export function useMobile(): MobileState {
  const [state, setState] = useState<MobileState>(() => {
    const { width: w, height: h } = readViewportSize()
    return {
      isMobile: w < 768 || Capacitor.isNativePlatform() || window.matchMedia('(pointer: coarse)').matches,
      isTablet: w >= 768 && w < 1024,
      isDesktop: w >= 1024,
      isNative: Capacitor.isNativePlatform(),
      safeTop: 0, safeBottom: 0,
      screenW: w, screenH: h,
      isLandscape: w > h,
    }
  })

  useEffect(() => {
    let rafId: number | null = null
    const update = () => {
      const { width: w, height: h } = readViewportSize()
      const isNative = Capacitor.isNativePlatform()
      const next = {
        isMobile: w < 768 || isNative || window.matchMedia('(pointer: coarse)').matches,
        isTablet: w >= 768 && w < 1024,
        isDesktop: w >= 1024,
        isNative,
        safeTop: getSafeArea('top'),
        safeBottom: getSafeArea('bottom'),
        screenW: w, screenH: h,
        isLandscape: w > h,
      }
      // visualViewport can emit scroll events at display refresh rate with unchanged dimensions.
      setState(previous => previous.screenW === w && previous.screenH === h &&
        previous.safeTop === next.safeTop && previous.safeBottom === next.safeBottom &&
        previous.isMobile === next.isMobile && previous.isNative === isNative ? previous : next)
    }
    const queueUpdate = () => {
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        update()
      })
    }
    const viewport = window.visualViewport && window.visualViewport.scale <= 1.01 ? window.visualViewport : null
    window.addEventListener('resize', queueUpdate, { passive: true })
    window.addEventListener('orientationchange', queueUpdate)
    viewport?.addEventListener('resize', queueUpdate)
    // initial safe area read after layout
    queueUpdate()
    const warmupTimer = window.setTimeout(queueUpdate, 80)
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
      }
      window.clearTimeout(warmupTimer)
      window.removeEventListener('resize', queueUpdate)
      window.removeEventListener('orientationchange', queueUpdate)
      viewport?.removeEventListener('resize', queueUpdate)
    }
  }, [])

  return state
}
