type Visibility = 'visible' | 'occluded' | 'hidden'
type Surface = { visibility: (state: Visibility) => void; area: (pixels: number) => void }
const surfaces = new Map<Element, Surface>()
let intersections: IntersectionObserver | undefined
let sizes: ResizeObserver | undefined

// All panels share the viewport and thresholds. Reuse the browser's layout
// measurements instead of forcing a synchronous layout for every panel.
export function observeSurface(node: HTMLElement, surface: Surface) {
  surfaces.set(node, surface)
  if (typeof IntersectionObserver !== 'undefined') {
    intersections ??= new IntersectionObserver(entries => {
      for (const entry of entries) {
        surfaces.get(entry.target)?.visibility(!entry.isIntersecting ? 'hidden'
          : entry.intersectionRatio < 0.18 ? 'occluded' : 'visible')
      }
    }, { threshold: [0, 0.18] })
    intersections.observe(node)
  }
  if (typeof ResizeObserver !== 'undefined') {
    sizes ??= new ResizeObserver(entries => {
      for (const entry of entries) {
        const box = entry.borderBoxSize?.[0]
        const area = box ? box.inlineSize * box.blockSize : entry.contentRect.width * entry.contentRect.height
        if (area > 0) surfaces.get(entry.target)?.area(Math.round(area))
      }
    })
    sizes.observe(node, { box: 'border-box' })
  } else {
    surface.area(node.offsetWidth * node.offsetHeight)
  }
  return () => {
    intersections?.unobserve(node)
    sizes?.unobserve(node)
    surfaces.delete(node)
    if (!surfaces.size) {
      intersections?.disconnect()
      sizes?.disconnect()
      intersections = undefined
      sizes = undefined
    }
  }
}
