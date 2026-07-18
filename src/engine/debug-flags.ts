import { useSyncExternalStore } from 'react'

/**
 * Diagnostic configuration (dev-only).
 *
 * A tiny reactive store rather than plain URL constants so the automated
 * diagnostic (`?autodiag=1`, see engine/autodiag.tsx) can cycle pipeline
 * configurations at runtime without page reloads. Every switch is OFF by
 * default — production behaviour is untouched.
 *
 * Manual flags (single configuration for the whole session):
 *   ?diag=1        black-frame detector + on-screen counter overlay
 *   ?drive=1       auto-orbit the camera continuously (hands-free repro)
 *   ?post=off      bypass EffectComposer entirely — direct gl.render()
 *   ?ao=off        remove the N8AO pass
 *   ?bloom=off     remove the Bloom effect
 *   ?grade=off     remove BrightnessContrast/HueSaturation/Vignette
 *   ?msaa=N        override composer multisampling (0 disables MSAA)
 *   ?adapt=off     freeze adaptive resolution (no DPR changes, ever)
 *   ?shadows=hard  plain PCF shadows instead of the PCSS injection
 *
 * Automated:
 *   ?autodiag=1    cycle through isolation configurations automatically,
 *                  measure black frames per configuration, report verdict
 */

export interface DebugConfig {
  diag: boolean
  drive: boolean
  autodiag: boolean
  postOff: boolean
  aoOff: boolean
  bloomOff: boolean
  gradeOff: boolean
  adaptOff: boolean
  /** Disable the NaN-sanitize stage between N8AO and Bloom (diagnosis only). */
  sanitizeOff: boolean
  /** Render non-finite pixels as HDR magenta for localization. */
  nanViz: boolean
  /** Disable only the post-bloom scrub instance (diagnosis only). */
  sanitizePostOff: boolean
  msaaOverride: number | null
  /** Visualize N8AO's raw AO buffer full-screen (renderMode 1). */
  aoView: boolean
  /** Run N8AO at full resolution (no half-res depth + upsample). */
  aoFullRes: boolean
  /** Cap the N8AO kernel in screen space instead of world space. */
  aoScreenSpace: boolean
}

function readInitialConfig(): DebugConfig {
  const params = new URLSearchParams(
    typeof window !== 'undefined' ? window.location.search : '',
  )
  const DEV = import.meta.env.DEV
  const autodiag = DEV && params.get('autodiag') === '1'
  return {
    autodiag,
    // autodiag needs the detector and the camera driver
    diag: autodiag || (DEV && params.get('diag') === '1'),
    drive: autodiag || (DEV && params.get('drive') === '1'),
    postOff: DEV && params.get('post') === 'off',
    aoOff: DEV && params.get('ao') === 'off',
    bloomOff: DEV && params.get('bloom') === 'off',
    gradeOff: DEV && params.get('grade') === 'off',
    adaptOff: DEV && params.get('adapt') === 'off',
    sanitizeOff: DEV && params.get('sanitize') === 'off',
    nanViz: DEV && params.get('nanviz') === '1',
    sanitizePostOff: DEV && params.get('sanitizepost') === 'off',
    msaaOverride: DEV && params.has('msaa') ? Number(params.get('msaa')) : null,
    aoView: DEV && params.get('aoview') === '1',
    aoFullRes: DEV && params.get('aores') === 'full',
    aoScreenSpace: DEV && params.get('aoradius') === 'screen',
  }
}

/** The configuration the page was loaded with (autodiag restores this). */
export const initialConfig: DebugConfig = readInitialConfig()

let current: DebugConfig = initialConfig
const listeners = new Set<() => void>()

export function getDebugConfig(): DebugConfig {
  return current
}

export function setDebugConfig(patch: Partial<DebugConfig>): void {
  current = { ...current, ...patch }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Reactive read — components re-render when the configuration changes. */
export function useDebugConfig(): DebugConfig {
  return useSyncExternalStore(subscribe, getDebugConfig, getDebugConfig)
}

export function describeConfig(c: DebugConfig = current): string {
  const active: string[] = []
  if (c.postOff) active.push('post=off')
  if (c.aoOff) active.push('ao=off')
  if (c.bloomOff) active.push('bloom=off')
  if (c.gradeOff) active.push('grade=off')
  if (c.adaptOff) active.push('adapt=off')
  if (c.sanitizeOff) active.push('sanitize=off')
  if (c.nanViz) active.push('nanviz')
  if (c.sanitizePostOff) active.push('sanitizepost=off')
  if (c.msaaOverride !== null) active.push(`msaa=${c.msaaOverride}`)
  if (c.aoView) active.push('aoview')
  if (c.aoFullRes) active.push('ao=fullres')
  if (c.aoScreenSpace) active.push('ao=ssradius')
  return active.length > 0 ? active.join(' ') : 'baseline'
}
