// A lower bound on pixel ratio can exceed the pixel budget on large or
// high-DPI windows. Limit the backing image only, never layout or text.
export function glassBufferSize(width: number, height: number, dpr: number, production: boolean) {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const pixels = production ? 280_000 : 380_000;
  const ratio = Math.min(dpr || 1, production ? 1.15 : 1.35, Math.sqrt(pixels / (width * height)));
  return {
    width: Math.min(pixels, Math.max(1, Math.floor(width * ratio))),
    height: Math.min(pixels, Math.max(1, Math.floor(height * ratio))),
  };
}
