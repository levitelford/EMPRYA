import * as THREE from 'three'

/**
 * The daylight engine — single source of truth for time of day.
 *
 * A keyframed model of the whole day (sun path, sky palette, exposure,
 * fog, artificial-light channels) evaluated into a set of SHARED channel
 * objects. Sky materials, lights, fog and the post chain hold references
 * to these objects and pick up changes without any React re-render —
 * the per-frame cost of a time-of-day transition is arithmetic plus the
 * uniform uploads three.js already does.
 *
 * `target` moves instantly (UI writes it); `current` chases it with
 * critically-damped smoothing inside tick(), so every lighting change
 * animates — never snaps — regardless of how the UI drives it.
 */

export type DaylightChannels = typeof channels

interface Keyframe {
  t: number
  name: string
  /** Excluded from the UI stop dots (transitional keyframes). */
  hidden?: boolean
  /** Sun elevation/azimuth in degrees (azimuth: 0 = north, CW). */
  elevation: number
  azimuth: number
  sun: string
  sunIntensity: number
  zenith: string
  horizon: string
  ground: string
  tint: string
  envIntensity: number
  exposure: number
  /** 0 = day sky, 1 = star field. */
  night: number
  /** Artificial light channels, 0..1. */
  interior: number
  landscape: number
  pool: number
  fogNear: number
  fogFar: number
  hemiSky: string
  hemiGround: string
  hemiIntensity: number
}

const KEYFRAMES: Keyframe[] = [
  {
    t: 0.0, name: 'Sunrise', elevation: 4, azimuth: 82,
    sun: '#ff9a55', sunIntensity: 1.7,
    zenith: '#2b4a74', horizon: '#f4c08a', ground: '#a99a8c', tint: '#ff9e5e',
    envIntensity: 0.72, exposure: 1.24, night: 0.06,
    interior: 0.35, landscape: 0.45, pool: 0.25,
    fogNear: 110, fogFar: 480,
    hemiSky: '#b7c4dd', hemiGround: '#565043', hemiIntensity: 0.2,
  },
  {
    t: 0.17, name: 'Morning', elevation: 22, azimuth: 112,
    sun: '#ffd9ad', sunIntensity: 3.0,
    zenith: '#3d6aa6', horizon: '#e2ebef', ground: '#b6c1c6', tint: '#ffc98f',
    envIntensity: 0.95, exposure: 1.14, night: 0,
    interior: 0, landscape: 0, pool: 0,
    fogNear: 130, fogFar: 560,
    hemiSky: '#c4d4e4', hemiGround: '#5c5a46', hemiIntensity: 0.3,
  },
  {
    t: 0.33, name: 'Midday', elevation: 55, azimuth: 178,
    sun: '#fff3e0', sunIntensity: 3.7,
    zenith: '#3e73b8', horizon: '#dcebf2', ground: '#b8c4c9', tint: '#fff0d0',
    envIntensity: 1.05, exposure: 1.08, night: 0,
    interior: 0, landscape: 0, pool: 0,
    fogNear: 140, fogFar: 600,
    hemiSky: '#cdd9e6', hemiGround: '#5f5d49', hemiIntensity: 0.32,
  },
  {
    t: 0.5, name: 'Afternoon', elevation: 34, azimuth: 228,
    sun: '#ffe3bb', sunIntensity: 3.4,
    zenith: '#4a6f9c', horizon: '#dce4e8', ground: '#b3bfc4', tint: '#ffb66b',
    envIntensity: 1.0, exposure: 1.12, night: 0,
    interior: 0, landscape: 0, pool: 0,
    fogNear: 130, fogFar: 560,
    hemiSky: '#c4d4e4', hemiGround: '#5c5a46', hemiIntensity: 0.32,
  },
  {
    t: 0.67, name: 'Golden Hour', elevation: 11, azimuth: 258,
    sun: '#ffb163', sunIntensity: 2.7,
    zenith: '#3c5c88', horizon: '#f6c68e', ground: '#a3948a', tint: '#ff9e5e',
    envIntensity: 0.85, exposure: 1.2, night: 0,
    interior: 0.25, landscape: 0.3, pool: 0.15,
    fogNear: 115, fogFar: 500,
    hemiSky: '#c9c2c2', hemiGround: '#585044', hemiIntensity: 0.26,
  },
  {
    t: 0.83, name: 'Sunset', elevation: 2.5, azimuth: 272,
    sun: '#ff7f3f', sunIntensity: 1.25,
    zenith: '#2c4066', horizon: '#f09a63', ground: '#8d7f79', tint: '#ff8148',
    envIntensity: 0.55, exposure: 1.34, night: 0.16,
    interior: 0.85, landscape: 0.85, pool: 0.75,
    fogNear: 100, fogFar: 440,
    hemiSky: '#8d94b5', hemiGround: '#3f3a33', hemiIntensity: 0.24,
  },
  {
    // Transitional dusk: the sun is gone and the moon's azimuth is
    // pre-positioned while no directional light is visible, so the
    // sunset→night transition never shows a light source sweeping the sky.
    t: 0.91, name: 'Night', hidden: true, elevation: -8, azimuth: 150,
    sun: '#b7c8e8', sunIntensity: 0,
    zenith: '#0a1122', horizon: '#182338', ground: '#0c1119', tint: '#1a1a28',
    envIntensity: 0.3, exposure: 1.5, night: 0.6,
    interior: 0.95, landscape: 0.95, pool: 0.9,
    fogNear: 90, fogFar: 400,
    hemiSky: '#1a2440', hemiGround: '#0a0d14', hemiIntensity: 0.16,
  },
  {
    // Night is moonlit — a cool, faint directional keeps the architecture
    // legible against the sky instead of dissolving into black.
    t: 1.0, name: 'Night', elevation: 38, azimuth: 150,
    sun: '#b7c8e8', sunIntensity: 0.3,
    zenith: '#070c1a', horizon: '#14203a', ground: '#0a0e16', tint: '#000000',
    envIntensity: 0.2, exposure: 1.55, night: 1,
    interior: 1, landscape: 1, pool: 1,
    fogNear: 80, fogFar: 380,
    hemiSky: '#1a2440', hemiGround: '#070a10', hemiIntensity: 0.18,
  },
]

/** Shared channel objects — hold references, never replace them. */
export const channels = {
  sunDir: new THREE.Vector3(0, 1, 0),
  sunColor: new THREE.Color(),
  sunIntensity: { value: 3.4 },
  zenith: new THREE.Color(),
  horizon: new THREE.Color(),
  ground: new THREE.Color(),
  tint: new THREE.Color(),
  night: { value: 0 },
  /** HDR sun-disc intensities for the visible dome and the IBL capture. */
  disc: { value: 55 },
  discIbl: { value: 14 },
  envIntensity: { value: 1 },
  exposure: { value: 1.12 },
  fogColor: new THREE.Color(),
  fogNear: { value: 130 },
  fogFar: { value: 560 },
  hemiSky: new THREE.Color(),
  hemiGround: new THREE.Color(),
  hemiIntensity: { value: 0.32 },
  /** IBL ground-bounce tint (lawn albedo × sky brightness). */
  bounce: new THREE.Color(),
  interior: { value: 0 },
  landscape: { value: 0 },
  pool: { value: 0 },
  /** Sun elevation in degrees, for shadow-softness coupling. */
  elevationDeg: { value: 34 },
  /** Bloom strength — lifts at night so sources glow. */
  bloom: { value: 0.14 },
}

const cA = new THREE.Color()
const cB = new THREE.Color()
const GRASS_ALBEDO = new THREE.Color('#48682a')

function lerpColorInto(out: THREE.Color, a: string, b: string, u: number) {
  cA.set(a)
  cB.set(b)
  out.copy(cA).lerp(cB, u)
}

/** Evaluate the keyframe table at time t (0..1) into the shared channels. */
export function evaluateDaylight(t: number): void {
  const x = THREE.MathUtils.clamp(t, 0, 1)
  let i = 0
  while (i < KEYFRAMES.length - 2 && x > KEYFRAMES[i + 1].t) i++
  const a = KEYFRAMES[i]
  const b = KEYFRAMES[i + 1]
  let u = (x - a.t) / (b.t - a.t)
  u = u * u * (3 - 2 * u) // smooth each segment

  const lerp = THREE.MathUtils.lerp
  const elevation = lerp(a.elevation, b.elevation, u)
  const azimuth = lerp(a.azimuth, b.azimuth, u)
  const el = THREE.MathUtils.degToRad(elevation)
  const az = THREE.MathUtils.degToRad(azimuth)
  channels.sunDir
    .set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
    .normalize()
  channels.elevationDeg.value = elevation

  lerpColorInto(channels.sunColor, a.sun, b.sun, u)
  channels.sunIntensity.value = lerp(a.sunIntensity, b.sunIntensity, u)
  lerpColorInto(channels.zenith, a.zenith, b.zenith, u)
  lerpColorInto(channels.horizon, a.horizon, b.horizon, u)
  lerpColorInto(channels.ground, a.ground, b.ground, u)
  lerpColorInto(channels.tint, a.tint, b.tint, u)
  channels.night.value = lerp(a.night, b.night, u)
  channels.envIntensity.value = lerp(a.envIntensity, b.envIntensity, u)
  channels.exposure.value = lerp(a.exposure, b.exposure, u)
  lerpColorInto(channels.fogColor, a.horizon, b.horizon, u)
  channels.fogNear.value = lerp(a.fogNear, b.fogNear, u)
  channels.fogFar.value = lerp(a.fogFar, b.fogFar, u)
  lerpColorInto(channels.hemiSky, a.hemiSky, b.hemiSky, u)
  lerpColorInto(channels.hemiGround, a.hemiGround, b.hemiGround, u)
  channels.hemiIntensity.value = lerp(a.hemiIntensity, b.hemiIntensity, u)
  channels.interior.value = lerp(a.interior, b.interior, u)
  channels.landscape.value = lerp(a.landscape, b.landscape, u)
  channels.pool.value = lerp(a.pool, b.pool, u)

  // Sun disc dims toward the horizon; at night the same disc, heavily
  // attenuated, reads as the moon.
  const discFade = THREE.MathUtils.smoothstep(elevation, -2, 8)
  const nightAtten = 1 - channels.night.value * 0.82
  channels.disc.value = 55 * discFade * nightAtten
  channels.discIbl.value = 14 * discFade * nightAtten
  channels.bloom.value = THREE.MathUtils.lerp(0.14, 0.3, channels.night.value)

  // Ground bounce: lawn albedo lit by the sky's horizon brightness.
  channels.bounce
    .copy(GRASS_ALBEDO)
    .multiply(channels.horizon)
    .multiplyScalar(0.75)
}

// ————— Store (target time, damped playhead) ————————————————————————————

const listeners = new Set<() => void>()

function initialTod(): number {
  if (typeof window === 'undefined') return 0.5
  const p = new URLSearchParams(window.location.search).get('tod')
  const v = p === null ? NaN : Number(p)
  return Number.isFinite(v) ? THREE.MathUtils.clamp(v, 0, 1) : 0.5
}

export const daylight = {
  target: initialTod(),
  current: initialTod(),
  /** Set the desired time of day; the playhead eases toward it. */
  setTarget(t: number) {
    this.target = THREE.MathUtils.clamp(t, 0, 1)
    for (const l of listeners) l()
  },
  subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
  getTarget() {
    return daylight.target
  },
  /** Advance the playhead. Returns true while a transition is running. */
  tick(dt: number): boolean {
    const delta = this.target - this.current
    if (Math.abs(delta) < 1e-4) {
      if (delta !== 0) {
        this.current = this.target
        evaluateDaylight(this.current)
        return true
      }
      return false
    }
    this.current = THREE.MathUtils.damp(this.current, this.target, 3.2, dt)
    evaluateDaylight(this.current)
    return true
  },
}

/** Phase name for a slider position (nearest keyframe). */
export function phaseNameAt(t: number): string {
  let best = KEYFRAMES[0]
  for (const k of KEYFRAMES) {
    if (Math.abs(k.t - t) < Math.abs(best.t - t)) best = k
  }
  return best.name
}

export const DAYLIGHT_STOPS = KEYFRAMES.filter((k) => !k.hidden).map((k) => ({ t: k.t, name: k.name }))

// Initialise channels so the first frame is correct before the rig ticks.
evaluateDaylight(daylight.current)

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__EP_SET_TOD = (t: number) =>
    daylight.setTarget(t)
}
