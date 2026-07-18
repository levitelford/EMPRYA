import { quality } from './quality'

/**
 * Adaptive-resolution state, shared between the PerformanceMonitor (which
 * *requests* a device-pixel-ratio) and the ResolutionGovernor inside the
 * post chain (which *applies* it).
 *
 * Why this exists: routing DPR through React state (`<Canvas dpr={state}>`)
 * makes react-three-fiber call `gl.setPixelRatio()` from a store
 * subscription — synchronously with the React commit, OUTSIDE the
 * requestAnimationFrame render loop. Resizing a canvas clears its drawing
 * buffer to transparent black (HTML spec), so the compositor can present a
 * cleared, never-repainted canvas for one frame: the single-frame black
 * flicker seen during camera movement. The governor instead applies pending
 * changes inside the frame loop, right before the composer renders, so a
 * cleared buffer is always repainted within the same frame.
 */

const deviceCap =
  typeof window !== 'undefined'
    ? Math.max(1, Math.min(window.devicePixelRatio || 1, quality.maxDpr))
    : quality.maxDpr

export const resolution = {
  /** Upper bound: never supersample beyond the display or the quality tier. */
  cap: deviceCap,
  /** DPR the canvas starts at (also the store's viewport.dpr — which the
   * governor deliberately does NOT update afterwards; see above). */
  initial: Math.min(deviceCap, 1.75),
  /** The DPR the governor should converge on. */
  desired: Math.min(deviceCap, 1.75),
  /** Request a new rendering resolution (clamped to [1, cap]). */
  request(dpr: number): void {
    this.desired = Math.max(1, Math.min(dpr, this.cap))
  },
}
