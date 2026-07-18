import * as THREE from 'three'

/**
 * Material palette for the landscaping, shared between the procedural ground
 * shaders and the instanced grass blades so the lawn plane and the blades on
 * top of it read as one continuous surface.
 *
 * All values are authored as sRGB hex; three's colour management converts to
 * the linear working space on assignment.
 */

// — Lawn ————————————————————————————————————————————————————————————————
/** Deep base green — soil-shadowed under-layer of the lawn. */
export const GRASS_DEEP = new THREE.Color('#2d4a1e')
/** Mid green — healthy body colour of the lawn. */
export const GRASS_MID = new THREE.Color('#48682a')
/** Tip green — sunlit, slightly yellowed blade tips. */
export const GRASS_TIP = new THREE.Color('#7a9440')
/** Dry patch tint — sparse sun-dried variation. */
export const GRASS_DRY = new THREE.Color('#8c8a4e')

// — Stone terrace ————————————————————————————————————————————————————————
/** Base limestone tone of the large-format pavers. */
export const STONE_LIGHT = new THREE.Color('#c3b7a5')
/** Darker paver variation. */
export const STONE_DARK = new THREE.Color('#a4998b')
/** Grout / joint colour. */
export const STONE_GROUT = new THREE.Color('#877c6d')

// — Driveway ————————————————————————————————————————————————————————————
/** Clean in-situ concrete, light warm grey. */
export const CONCRETE = new THREE.Color('#a9a49a')
/** Saw-cut expansion joint colour. */
export const CONCRETE_JOINT = new THREE.Color('#7d786f')

// — Atmosphere ——————————————————————————————————————————————————————————
/** Sky zenith, late afternoon — kept moderately saturated so IBL-lit
 * shadows stay airy rather than dyeing everything slate blue. */
export const SKY_ZENITH = new THREE.Color('#4a6f9c')
/** Sky at the horizon (also the fog colour — they must match). */
export const SKY_HORIZON = new THREE.Color('#dce4e8')
/** Haze below the horizon line. */
export const SKY_GROUND = new THREE.Color('#b3bfc4')
/** Warm scatter tint around the sun. */
export const SUN_TINT = new THREE.Color('#ffb66b')
