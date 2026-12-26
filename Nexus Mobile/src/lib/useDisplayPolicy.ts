import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useEffect, useState } from 'react'
import { displayPolicy, sameSignals, type DisplaySignals } from './displayPolicy'

const display = registerPlugin<{
  current(): Promise<DisplaySignals>
  addListener(name: 'displayChange', update: (value: DisplaySignals) => void): Promise<PluginListenerHandle>
}>('NexusDisplay')

const motionQuery = '(prefers-reduced-motion: reduce)'
const transparencyQuery = '(prefers-reduced-transparency: reduce)'

export function useDisplayPolicy(options: Parameters<typeof displayPolicy>[2]) {
  const [native, setNative] = useState<DisplaySignals | null>(null)
  const [media, setMedia] = useState(() => ({
    reduceMotion: window.matchMedia(motionQuery).matches,
    reduceTransparency: window.matchMedia(transparencyQuery).matches,
  }))

  useEffect(() => {
    const motion = window.matchMedia(motionQuery)
    const transparency = window.matchMedia(transparencyQuery)
    const update = () => setMedia(previous => previous.reduceMotion === motion.matches &&
      previous.reduceTransparency === transparency.matches ? previous :
      { reduceMotion: motion.matches, reduceTransparency: transparency.matches })
    motion.addEventListener('change', update)
    transparency.addEventListener('change', update)
    update()
    return () => {
      motion.removeEventListener('change', update)
      transparency.removeEventListener('change', update)
    }
  }, [])

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'ios' || !Capacitor.isPluginAvailable('NexusDisplay')) return
    let disposed = false
    let changed = false
    const update = (value: DisplaySignals) => {
      if (!disposed) setNative(previous => sameSignals(previous, value) ? previous : value)
    }
    const listener = display.addListener('displayChange', value => {
      changed = true
      update(value)
    }).catch(() => undefined)
    void display.current().then(value => {
      if (!changed) update(value)
    }).catch(() => { /* Keep media queries active on older native builds. */ })
    return () => {
      disposed = true
      void listener.then(handle => handle?.remove()).catch(() => {})
    }
  }, [])

  return displayPolicy(native, media, options)
}
