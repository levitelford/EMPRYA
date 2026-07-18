import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { resolution } from './resolution'

/**
 * Live performance metrics for the configurator's Settings section.
 *
 * The probe writes into a plain shared object (same philosophy as the
 * daylight/finish channels): the UI polls it a few times a second while
 * the Settings section is open — no React state, no per-frame re-renders.
 *
 * GPU frame time uses EXT_disjoint_timer_query_webgl2 when the platform
 * exposes it (a real GPU-side measurement bracketing the whole frame:
 * shadow bake, IBL capture and the composer). Where the extension is
 * unavailable (it is frequently disabled), `gpuMs` stays null and the UI
 * falls back to CPU frame time, labelled as such — never a fake number.
 * Queries only run while `metrics.enabled` is true (Settings open).
 */

export const metrics = {
  /** UI sets this while the Settings section is visible. */
  enabled: false,
  fps: 0,
  /** Smoothed rAF-to-rAF interval, ms (CPU frame time). */
  frameMs: 0,
  /** Smoothed GPU elapsed time per frame, ms; null if unsupported. */
  gpuMs: null as number | null,
  gpuSupported: false,
  /** ANGLE/Metal's timer queries can include command-queue wait, reporting
   * GPU times longer than the whole frame — physically impossible for a
   * sustained state. When that's detected the readings are untrustworthy
   * and the UI falls back to CPU frame time rather than display them. */
  gpuReliable: true,
  /** Current applied device-pixel-ratio and the adaptive ceiling. */
  dpr: 1,
  dprCap: resolution.cap,
}

interface GpuTimer {
  ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }
  pool: WebGLQuery[]
  pending: WebGLQuery[]
  active: WebGLQuery | null
}

const EMA = 0.08

export function MetricsProbe() {
  const gl = useThree((s) => s.gl)
  const ctx = gl.getContext() as WebGL2RenderingContext

  const timer = useMemo<GpuTimer | null>(() => {
    const ext = ctx.getExtension('EXT_disjoint_timer_query_webgl2')
    metrics.gpuSupported = Boolean(ext)
    return ext ? { ext, pool: [], pending: [], active: null } : null
  }, [ctx])

  const lastT = useRef(0)

  // Open the GPU query before any GL work this frame (the rig's shadow/IBL
  // bakes run at priority 0, the composer at 1).
  useFrame(() => {
    if (!timer || !metrics.enabled || timer.active) return
    const q = timer.pool.pop() ?? ctx.createQuery()
    if (!q) return
    ctx.beginQuery(timer.ext.TIME_ELAPSED_EXT, q)
    timer.active = q
  }, -10)

  // Close the query after the composer, collect settled results, and keep
  // the CPU-side counters.
  useFrame(() => {
    const now = performance.now()
    if (lastT.current > 0) {
      const dt = now - lastT.current
      // Ignore tab-hidden gaps; they aren't frame times.
      if (dt < 500) {
        metrics.frameMs += (dt - metrics.frameMs) * EMA
        metrics.fps = metrics.frameMs > 0 ? 1000 / metrics.frameMs : 0
      }
    }
    lastT.current = now
    metrics.dpr = gl.getPixelRatio()

    if (!timer) return
    if (timer.active) {
      ctx.endQuery(timer.ext.TIME_ELAPSED_EXT)
      timer.pending.push(timer.active)
      timer.active = null
    }
    // Results arrive frames later; poll only the oldest.
    const q = timer.pending[0]
    if (q && ctx.getQueryParameter(q, ctx.QUERY_RESULT_AVAILABLE)) {
      const disjoint = ctx.getParameter(timer.ext.GPU_DISJOINT_EXT) as boolean
      if (!disjoint) {
        const ns = ctx.getQueryParameter(q, ctx.QUERY_RESULT) as number
        const ms = ns / 1e6
        metrics.gpuMs = metrics.gpuMs === null ? ms : metrics.gpuMs + (ms - metrics.gpuMs) * EMA
        // Plausibility gate (see gpuReliable). Persistent, not momentary:
        // judged on the smoothed values only once both have settled.
        if (metrics.frameMs > 0 && metrics.gpuMs > metrics.frameMs * 1.5) {
          metrics.gpuReliable = false
        }
      }
      timer.pending.shift()
      timer.pool.push(q)
    }
  }, 10)

  return null
}
