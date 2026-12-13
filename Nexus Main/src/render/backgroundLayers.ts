import type { CSSProperties } from 'react'

type Surface = { base: CSSProperties; moving?: CSSProperties }
type Motion = { mode: string; animated: boolean; animationSpeed: number }

/** Separate decorative movement from the layout and its controls. These
 * gradients contain only relative stops, so scaling a viewport-sized layer
 * reproduces the original image size and background-position endpoints. */
export function backgroundLayers(paint: CSSProperties, motion: Motion): Surface {
  const { mode, animated, animationSpeed } = motion
  const aurora = mode === 'aurora'
  const prism = mode === 'prism'
  if (mode !== 'animated-gradient' && !(animated && (aurora || prism))) return { base: paint }

  const { backgroundImage, ...base } = paint
  const scale = prism ? 1.8 : 2
  const duration = animationSpeed * (aurora ? 4 : prism ? 5 : 3)
  return {
    base,
    moving: {
      backgroundImage,
      '--nx-art-scale': scale,
      '--nx-art-travel': prism ? '-80%' : '-100%',
      '--nx-art-y': prism ? '-40%' : '-50%',
      animation: aurora
        ? `nx-art-aurora ${duration}s ease-in-out infinite alternate`
        : `nx-art-pan ${duration}s ease infinite`,
    } as CSSProperties,
  }
}
