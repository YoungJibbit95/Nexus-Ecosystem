import React from 'react'
import { buildNexusViewCssVars, getNexusViewManifest, resolveNexusViewUiTokens } from '@nexus/core'
import type { View } from '../components/Sidebar'
import { useTheme } from '../store/themeStore'

type Props = { viewId: View; active: boolean; reducedMotion: boolean; children: React.ReactNode }

/** Keep the view identity for scoped commands and cached destinations. Each
 * screen owns its title and actions. Navigation lives once in the app frame. */
export function NexusMobileViewShell({ viewId, active, reducedMotion, children }: Props) {
  const themeMode = useTheme(state => state.mode)
  const contract = getNexusViewManifest(viewId)
  const tokens = React.useMemo(() => buildNexusViewCssVars(resolveNexusViewUiTokens({
    viewId, surface: 'mobile', density: 'compact', themeMode, accent: contract?.accent, reducedMotion,
  })), [viewId, themeMode, contract?.accent, reducedMotion])
  return <section className="nx-mobile-v6-view-shell" data-view={viewId} data-active={active}
    aria-label={contract?.navLabel ?? viewId} inert={!active} style={tokens as React.CSSProperties}>
    <div className="nx-mobile-v6-content">{children}</div>
  </section>
}
