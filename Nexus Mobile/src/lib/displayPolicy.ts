export type DisplaySignals = {
  lowPower: boolean
  hot: boolean
  reduceMotion: boolean
  reduceTransparency: boolean
}

export type DisplayPreferences = Pick<DisplaySignals, 'reduceMotion' | 'reduceTransparency'>

export function displayPolicy(
  system: DisplaySignals | null,
  media: DisplayPreferences,
  options: { limitedHardware: boolean; minimal: boolean; reduceMotion: boolean; pressure: 'low' | 'elevated' | 'critical' },
) {
  // WKWebView may report a conservative CPU count. Prefer direct iOS signals when available.
  const limited = system?.lowPower ?? options.limitedHardware
  const stressed = options.pressure === 'critical' || Boolean(system?.hot)
  const economy = limited || options.minimal || stressed || options.pressure === 'elevated'
  const reduceMotion = Boolean(stressed || media.reduceMotion || system?.reduceMotion || options.reduceMotion || options.minimal)
  const opaque = Boolean(media.reduceTransparency || system?.reduceTransparency)
  const effects = opaque ? 'opaque' : economy ? 'economy' : 'full'
  return { economy, reduceMotion, effects } as const
}

export function sameSignals(a: DisplaySignals | null, b: DisplaySignals) {
  return a !== null && a.lowPower === b.lowPower && a.hot === b.hot &&
    a.reduceMotion === b.reduceMotion && a.reduceTransparency === b.reduceTransparency
}
