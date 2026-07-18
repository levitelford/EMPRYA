/**
 * Quality tiers for the rendering engine.
 *
 * The engine targets Apple Silicon at "high" by default. Tiers exist so the
 * same scene graph can scale down (integrated GPUs, mobile) without touching
 * scene code. Override with `?quality=low|medium|high` in the URL.
 */

export type QualityTier = 'low' | 'medium' | 'high'

export interface QualitySettings {
  tier: QualityTier
  /** Directional-light shadow map resolution (square). */
  shadowMapSize: number
  /** N8AO quality preset. */
  aoQuality: 'performance' | 'low' | 'medium' | 'high' | 'ultra'
  /** MSAA samples on the HDR composer target. 0 disables. */
  multisampling: number
  /** Device-pixel-ratio ceiling. */
  maxDpr: number
  /** IBL cubemap resolution for the procedural environment. */
  environmentResolution: number
}

const TIERS: Record<QualityTier, QualitySettings> = {
  high: {
    tier: 'high',
    shadowMapSize: 4096,
    aoQuality: 'high',
    multisampling: 8,
    maxDpr: 2,
    environmentResolution: 256,
  },
  medium: {
    tier: 'medium',
    shadowMapSize: 2048,
    aoQuality: 'medium',
    multisampling: 4,
    maxDpr: 2,
    environmentResolution: 256,
  },
  low: {
    tier: 'low',
    shadowMapSize: 1024,
    aoQuality: 'performance',
    multisampling: 0,
    maxDpr: 1.5,
    environmentResolution: 128,
  },
}

function detectTier(): QualityTier {
  if (typeof window === 'undefined') return 'high'
  const param = new URLSearchParams(window.location.search).get('quality')
  if (param === 'low' || param === 'medium' || param === 'high') return param
  // Desktop-class hardware defaults to high; the PerformanceMonitor in App
  // still adapts resolution dynamically if the device can't sustain it.
  const cores = navigator.hardwareConcurrency ?? 8
  if (cores >= 8) return 'high'
  if (cores >= 4) return 'medium'
  return 'low'
}

export const quality: QualitySettings = TIERS[detectTier()]
