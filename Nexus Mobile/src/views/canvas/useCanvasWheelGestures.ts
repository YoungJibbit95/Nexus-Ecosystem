import { useCallback, useEffect, type RefObject } from 'react'
import { useCanvas } from '../../store/canvasStore'
import { zoomLimit } from './boardModel'

function zoomAt(x: number, y: number, value: number) {
  const view = useCanvas.getState().viewport
  const zoom = zoomLimit(value)
  if (zoom === view.zoom) return
  useCanvas.setState({ viewport: {
    zoom,
    panX: x - (x - view.panX) * zoom / view.zoom,
    panY: y - (y - view.panY) * zoom / view.zoom,
  } })
}

export function useCanvasWheelGestures(stage: RefObject<HTMLDivElement | null>, active: boolean) {
  useEffect(() => {
    const element = stage.current
    if (!active || !element) return
    let frame = 0, dx = 0, dy = 0
    function wheel(event: WheelEvent) {
      // Listen only inside the drawing surface. Browser zoom stays available elsewhere.
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1
      if (event.ctrlKey || event.metaKey) {
        const factor = Math.exp(-Math.max(-120, Math.min(120, unit * event.deltaY)) / 100)
        zoomAt(event.clientX - rect.left, event.clientY - rect.top, useCanvas.getState().viewport.zoom * factor)
        return
      }
      dx += event.deltaX * unit
      dy += event.deltaY * unit
      if (!frame) frame = requestAnimationFrame(() => {
        const state = useCanvas.getState()
        state.setPan(state.viewport.panX - dx, state.viewport.panY - dy)
        dx = dy = frame = 0
      })
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => {
      element.removeEventListener('wheel', wheel)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [active, stage])

  return useCallback((zoom: number) => {
    const rect = stage.current?.getBoundingClientRect()
    if (rect) zoomAt(rect.width / 2, rect.height / 2, zoom)
  }, [stage])
}
