import type CameraControlsImpl from 'camera-controls'

/**
 * Camera director — named viewpoints flown through the damped rig.
 *
 * The rig (camera-controls) already gives critically-damped orbit, dolly
 * and truck; the director's job is choreography: each preset is a
 * composition (eye + subject), flown with a temporarily longer smoothTime
 * so moves feel like a crane shot, then handed back to the user with
 * responsive damping. Interrupting a flight with any input simply takes
 * over — no locks, no waiting.
 */

export type PresetName =
  | 'Front'
  | 'Entrance'
  | 'Terrace'
  | 'Pool'
  | 'Rear'
  | 'Balcony'
  | 'Aerial'

interface Preset {
  pos: [number, number, number]
  tgt: [number, number, number]
}

export const CAMERA_PRESETS: Record<PresetName, Preset> = {
  Front: { pos: [24, 4.6, 29], tgt: [0, 3.0, 0] },
  Entrance: { pos: [1.5, 1.9, 12.5], tgt: [-5.3, 2.2, 0.7] },
  Terrace: { pos: [10.5, 2.1, -14.5], tgt: [-4, 2.9, -6.5] },
  Pool: { pos: [-16.5, 2.3, -20], tgt: [4, 3.2, -6] },
  Rear: { pos: [-3, 3.4, -27], tgt: [0, 3.3, -4] },
  Balcony: { pos: [12.5, 5.9, -11.5], tgt: [-14, 3.4, -22] },
  Aerial: { pos: [29, 25, 33], tgt: [0, 1.0, -2] },
}

export const PRESET_ORDER: PresetName[] = [
  'Front',
  'Entrance',
  'Terrace',
  'Pool',
  'Rear',
  'Balcony',
  'Aerial',
]

/** SmoothTime while a preset flight is in progress vs. under user input. */
const FLIGHT_SMOOTH_TIME = 0.85
const USER_SMOOTH_TIME = 0.3

let controls: CameraControlsImpl | null = null
let flightId = 0

export function registerCameraControls(c: CameraControlsImpl): void {
  controls = c
}

export function flyToPreset(name: PresetName): void {
  if (!controls) return
  const p = CAMERA_PRESETS[name]
  const id = ++flightId
  controls.smoothTime = FLIGHT_SMOOTH_TIME
  void controls
    .setLookAt(p.pos[0], p.pos[1], p.pos[2], p.tgt[0], p.tgt[1], p.tgt[2], true)
    .finally(() => {
      // Restore responsive damping unless a newer flight took over.
      if (id === flightId && controls) controls.smoothTime = USER_SMOOTH_TIME
    })
}

/** Called on user input — cancels flight-mode damping immediately. */
export function onUserTakeover(): void {
  flightId++
  if (controls) controls.smoothTime = USER_SMOOTH_TIME
}

/** Studio gizmo interlock: orbiting must not fight a transform drag. */
export function setCameraControlsEnabled(enabled: boolean): void {
  if (controls) controls.enabled = enabled
}
