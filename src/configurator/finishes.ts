import * as THREE from 'three'

/**
 * The finish engine — single source of truth for configurable options.
 *
 * Same architecture as the daylight engine (and for the same reasons): the
 * user's selection is a plain state object the UI reads, and every visual
 * consequence flows through SHARED channel objects that materials and scene
 * components hold references to. tick() damps the channels toward the
 * selection's targets each frame, so every change is an animated material
 * morph — colours glide, screens retract, the pool sinks — and NOTHING here
 * can ever trigger a shader recompile:
 *
 * - Stone / timber / roof / frame changes are uniform + material-property
 *   writes on materials compiled once at load.
 * - Timber "None" retracts the screen fins by animating instance matrices
 *   (geometry, not materials) and toggling `visible`.
 * - Pool off sinks the pool group beneath the lawn and toggles `visible`.
 *
 * The DaylightRig ticks this engine alongside the daylight one, so finish
 * transitions also re-bake the shadow map and the IBL while they run
 * (retracting fins changes shadows; recolouring stone changes bounce).
 */

export type StoneId = 'limestone' | 'travertine' | 'render'
export type FrameId = 'black' | 'bronze' | 'white'
export type TimberId = 'walnut' | 'oak' | 'none'
export type RoofId = 'light' | 'dark'

export interface FinishSelection {
  stone: StoneId
  frames: FrameId
  timber: TimberId
  roof: RoofId
  pool: boolean
  poolLight: boolean
}

/** Option metadata the UI renders from — extend here, not in components. */
export const FINISH_OPTIONS = {
  stone: [
    { id: 'limestone' as StoneId, label: 'Limestone', swatch: '#ddd6c6' },
    { id: 'travertine' as StoneId, label: 'Travertine', swatch: '#d2c5ae' },
    { id: 'render' as StoneId, label: 'White Render', swatch: '#e9e5db' },
  ],
  frames: [
    { id: 'black' as FrameId, label: 'Black', swatch: '#2b2d2e' },
    { id: 'bronze' as FrameId, label: 'Bronze', swatch: '#5d4a2f' },
    { id: 'white' as FrameId, label: 'White', swatch: '#e9e7e1' },
  ],
  timber: [
    { id: 'walnut' as TimberId, label: 'Walnut', swatch: '#8a5f3a' },
    { id: 'oak' as TimberId, label: 'Oak', swatch: '#c2a37b' },
    { id: 'none' as TimberId, label: 'None', swatch: null },
  ],
  roof: [
    { id: 'light' as RoofId, label: 'Light', swatch: '#e7e2d6' },
    { id: 'dark' as RoofId, label: 'Dark', swatch: '#313436' },
  ],
}

// ————— Target tables ————————————————————————————————————————————————————

interface StoneSpec {
  light: string
  dark: string
  /** Texture-feature gains, 0..1: banding, pores, coursing joints. */
  strata: number
  pore: number
  joint: number
}

const STONES: Record<StoneId, StoneSpec> = {
  // The stage-2 approved finish — coursed Roman travertine.
  travertine: { light: '#d9cebc', dark: '#bcab93', strata: 1, pore: 1, joint: 1 },
  // Paler, cooler, finer-grained; ashlar joints stay, pores nearly vanish.
  limestone: { light: '#ded8c9', dark: '#c6bda9', strata: 0.35, pore: 0.2, joint: 1 },
  // Monolithic mineral render: no coursing, no pores, faint mottle only.
  render: { light: '#e9e5db', dark: '#dfdacd', strata: 0.15, pore: 0, joint: 0 },
}

interface FrameSpec {
  color: string
  metalness: number
  roughness: number
}

const FRAMES: Record<FrameId, FrameSpec> = {
  black: { color: '#2b2d2e', metalness: 0.82, roughness: 0.45 },
  bronze: { color: '#5d4a2f', metalness: 0.88, roughness: 0.38 },
  // Powder-coated white reads painted, not chromed.
  white: { color: '#e9e7e1', metalness: 0.25, roughness: 0.52 },
}

interface TimberSpec {
  light: string
  dark: string
  soffitLight: string
  soffitDark: string
  /** Grain contrast gain (0 flattens colour + roughness variation). */
  grain: number
  presence: number
}

const TIMBERS: Record<TimberId, TimberSpec> = {
  // The stage-2 approved tone — warm oiled walnut.
  walnut: {
    light: '#96683f', dark: '#6d4526',
    soffitLight: '#ab8154', soffitDark: '#7e5a34',
    grain: 1, presence: 1,
  },
  oak: {
    light: '#c4a67c', dark: '#977450',
    soffitLight: '#cfb28a', soffitDark: '#a8875f',
    grain: 0.85, presence: 1,
  },
  // Screens retract; the roof soffit crossfades to white plaster so the
  // underside stays a deliberate surface, not orphaned timber.
  none: {
    light: '#96683f', dark: '#6d4526',
    soffitLight: '#e7e2d6', soffitDark: '#ddd6c8',
    grain: 0, presence: 0,
  },
}

const ROOFS: Record<RoofId, string> = {
  light: '#e7e2d6',
  dark: '#313436',
}

// ————— Shared channels ——————————————————————————————————————————————————

/** Hold references, never replace. Scalar channels double as IUniforms. */
export const finishChannels = {
  stoneLight: new THREE.Color(STONES.travertine.light),
  stoneDark: new THREE.Color(STONES.travertine.dark),
  stoneStrata: { value: 1 },
  stonePore: { value: 1 },
  stoneJoint: { value: 1 },
  frameColor: new THREE.Color(FRAMES.black.color),
  frameMetalness: { value: FRAMES.black.metalness },
  frameRoughness: { value: FRAMES.black.roughness },
  timberLight: new THREE.Color(TIMBERS.walnut.light),
  timberDark: new THREE.Color(TIMBERS.walnut.dark),
  soffitLight: new THREE.Color(TIMBERS.walnut.soffitLight),
  soffitDark: new THREE.Color(TIMBERS.walnut.soffitDark),
  timberGrain: { value: 1 },
  /** 0..1 — screen-fin cross-section scale; 0 hides the instanced mesh. */
  timberPresence: { value: 1 },
  roofColor: new THREE.Color(ROOFS.light),
  /** 0..1 — pool sunk beneath the lawn at 0; gates pool light with it. */
  poolPresence: { value: 1 },
  /** 0..1 — the pool-lighting switch, damped so the glow fades. */
  poolLightGain: { value: 1 },
}

interface Targets {
  stoneLight: THREE.Color
  stoneDark: THREE.Color
  stoneStrata: number
  stonePore: number
  stoneJoint: number
  frameColor: THREE.Color
  frameMetalness: number
  frameRoughness: number
  timberLight: THREE.Color
  timberDark: THREE.Color
  soffitLight: THREE.Color
  soffitDark: THREE.Color
  timberGrain: number
  timberPresence: number
  roofColor: THREE.Color
  poolPresence: number
  poolLightGain: number
}

const targets: Targets = {
  stoneLight: new THREE.Color(STONES.travertine.light),
  stoneDark: new THREE.Color(STONES.travertine.dark),
  stoneStrata: 1,
  stonePore: 1,
  stoneJoint: 1,
  frameColor: new THREE.Color(FRAMES.black.color),
  frameMetalness: FRAMES.black.metalness,
  frameRoughness: FRAMES.black.roughness,
  timberLight: new THREE.Color(TIMBERS.walnut.light),
  timberDark: new THREE.Color(TIMBERS.walnut.dark),
  soffitLight: new THREE.Color(TIMBERS.walnut.soffitLight),
  soffitDark: new THREE.Color(TIMBERS.walnut.soffitDark),
  timberGrain: 1,
  timberPresence: 1,
  roofColor: new THREE.Color(ROOFS.light),
  poolPresence: 1,
  poolLightGain: 1,
}

function retarget(sel: FinishSelection): void {
  const s = STONES[sel.stone]
  targets.stoneLight.set(s.light)
  targets.stoneDark.set(s.dark)
  targets.stoneStrata = s.strata
  targets.stonePore = s.pore
  targets.stoneJoint = s.joint

  const f = FRAMES[sel.frames]
  targets.frameColor.set(f.color)
  targets.frameMetalness = f.metalness
  targets.frameRoughness = f.roughness

  const w = TIMBERS[sel.timber]
  targets.timberLight.set(w.light)
  targets.timberDark.set(w.dark)
  targets.soffitLight.set(w.soffitLight)
  targets.soffitDark.set(w.soffitDark)
  targets.timberGrain = w.grain
  targets.timberPresence = w.presence

  targets.roofColor.set(ROOFS[sel.roof])
  targets.poolPresence = sel.pool ? 1 : 0
  targets.poolLightGain = sel.poolLight ? 1 : 0
}

// ————— Store + damped tick ——————————————————————————————————————————————

/** Material-morph damping — a touch quicker than daylight; selections
 * should feel responsive (~0.7 s to visually settle). */
const LAMBDA = 5.0
const EPS = 1e-3

const listeners = new Set<() => void>()

let selection: FinishSelection = {
  stone: 'travertine',
  frames: 'black',
  timber: 'walnut',
  roof: 'light',
  pool: true,
  poolLight: true,
}

function dampColor(c: THREE.Color, t: THREE.Color, k: number): number {
  const d =
    Math.abs(c.r - t.r) + Math.abs(c.g - t.g) + Math.abs(c.b - t.b)
  if (d < EPS) {
    c.copy(t)
    return 0
  }
  c.lerp(t, k)
  return d
}

function dampScalar(ch: { value: number }, t: number, k: number): number {
  const d = Math.abs(ch.value - t)
  if (d < EPS) {
    ch.value = t
    return 0
  }
  ch.value += (t - ch.value) * k
  return d
}

export const finishes = {
  /** True while any channel is still moving (set by tick). */
  animating: false,
  /** True while a shadow-casting channel (fins, pool) moved this tick —
   * the DaylightRig re-bakes the frozen shadow map only when this is set;
   * colour-only morphs cost nothing beyond their uniform uploads. */
  shadowDirty: false,

  get(): FinishSelection {
    return selection
  },
  set(partial: Partial<FinishSelection>): void {
    selection = { ...selection, ...partial }
    retarget(selection)
    this.animating = true
    for (const l of listeners) l()
  },
  subscribe(l: () => void): () => void {
    listeners.add(l)
    return () => listeners.delete(l)
  },

  /** Advance all channels. Returns true while a transition is running. */
  tick(dt: number): boolean {
    if (!this.animating) {
      this.shadowDirty = false
      return false
    }
    const k = 1 - Math.exp(-LAMBDA * dt)
    const ch = finishChannels
    let d = 0
    d += dampColor(ch.stoneLight, targets.stoneLight, k)
    d += dampColor(ch.stoneDark, targets.stoneDark, k)
    d += dampScalar(ch.stoneStrata, targets.stoneStrata, k)
    d += dampScalar(ch.stonePore, targets.stonePore, k)
    d += dampScalar(ch.stoneJoint, targets.stoneJoint, k)
    d += dampColor(ch.frameColor, targets.frameColor, k)
    d += dampScalar(ch.frameMetalness, targets.frameMetalness, k)
    d += dampScalar(ch.frameRoughness, targets.frameRoughness, k)
    d += dampColor(ch.timberLight, targets.timberLight, k)
    d += dampColor(ch.timberDark, targets.timberDark, k)
    d += dampColor(ch.soffitLight, targets.soffitLight, k)
    d += dampColor(ch.soffitDark, targets.soffitDark, k)
    d += dampScalar(ch.timberGrain, targets.timberGrain, k)
    d += dampColor(ch.roofColor, targets.roofColor, k)
    d += dampScalar(ch.poolLightGain, targets.poolLightGain, k)
    // Shadow-casting channels, tracked separately.
    let s = 0
    s += dampScalar(ch.timberPresence, targets.timberPresence, k)
    s += dampScalar(ch.poolPresence, targets.poolPresence, k)
    this.shadowDirty = s > 0
    if (d + s === 0) this.animating = false
    return true
  },
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  const w = window as unknown as Record<string, unknown>
  w.__EP_FINISHES = finishes
  w.__EP_FINISH_CHANNELS = finishChannels
}
