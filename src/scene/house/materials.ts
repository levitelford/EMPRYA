import * as THREE from 'three'
import { extendStandardMaterial } from '../ground/materials'
import { NOISE_GLSL, WORLD_POS_VARYING, WORLD_POS_VERTEX } from '../../engine/shaderlib'
import { finishChannels } from '../../configurator/finishes'

/**
 * Material library for the flagship residence.
 *
 * Three materials and glass — restraint is the palette: coursed stone
 * (podium, spine wall, core), warm timber (brise-soleil, soffits, entry),
 * dark frames, plus reflective low-iron glazing. Everything is procedural
 * world-space PBR via the engine's extendStandardMaterial hook system; a
 * triplanar axis pick keeps patterns correct on walls, floors and soffits.
 *
 * CONFIGURABILITY CONTRACT: the switchable materials (stone, timber,
 * frames, roof) reference the finish engine's shared channel objects as
 * their uniforms/colours. Selections morph by writing those channels —
 * never by swapping materials or editing defines — so no finish change can
 * ever recompile a shader. Texture *features* (strata, pores, joints,
 * grain) are gain uniforms, letting one compiled program span travertine →
 * limestone → smooth render and walnut → oak → plaster.
 */

const WORLD_NORMAL_VARYING = /* glsl */ `
varying vec3 vEpWorldNormal;
`

const WORLD_NORMAL_VERTEX = /* glsl */ `
vEpWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
`

/** Picks a 2D projection plane from the dominant world-normal axis.
 *  `p.y` is world height on walls, world Z on floors/soffits. */
const TRIPLANAR_PICK = /* glsl */ `
vec3 epWn = normalize(vEpWorldNormal);
vec3 epAw = abs(epWn);
vec2 p = epAw.y > 0.6
  ? vEpWorldPos.xz
  : (epAw.x > epAw.z ? vEpWorldPos.zy : vEpWorldPos.xy);
`

// — Coursed stone (travertine / limestone / render via feature gains) ————
// Horizontal strata, elongated pores, 0.6 m courses with staggered 1.8 m
// verticals and fine recessed joints — each feature behind a gain uniform
// driven by the finish engine (render = all gains near zero).

export function createStoneMaterial(): THREE.MeshStandardMaterial {
  return extendStandardMaterial(
    { color: 0xffffff, roughness: 0.55, metalness: 0 },
    {
      uniforms: {
        uStoneLight: { value: finishChannels.stoneLight },
        uStoneDark: { value: finishChannels.stoneDark },
        uStrata: finishChannels.stoneStrata,
        uPore: finishChannels.stonePore,
        uJoint: finishChannels.stoneJoint,
      },
      vertexPrelude: WORLD_POS_VARYING + WORLD_NORMAL_VARYING,
      vertexBlock: WORLD_POS_VERTEX + WORLD_NORMAL_VERTEX,
      fragmentPrelude: /* glsl */ `
        ${WORLD_POS_VARYING}
        ${WORLD_NORMAL_VARYING}
        ${NOISE_GLSL}
        uniform vec3 uStoneLight;
        uniform vec3 uStoneDark;
        uniform float uStrata;
        uniform float uPore;
        uniform float uJoint;
        float epPore;
        float epJoint;
      `,
      colorBlock: /* glsl */ `
      {
        ${TRIPLANAR_PICK}
        // horizontal strata — stretched noise, banding follows height
        float strata = fbm4(vec2(p.x * 0.55, p.y * 4.5)) * uStrata;
        // elongated pores characteristic of unfilled travertine
        epPore = smoothstep(0.60, 0.78, fbm2(p * vec2(2.5, 26.0))) * uPore;
        // coursing: 0.6 m beds, verticals staggered every 1.8 m
        float courseY = floor(p.y / 0.6);
        float stagger = mod(courseY, 2.0) * 0.9;
        vec2 cell = vec2(floor((p.x + stagger) / 1.8), courseY);
        float fy = fract(p.y / 0.6);
        float dH = min(fy, 1.0 - fy) * 0.6;
        float fx = fract((p.x + stagger) / 1.8);
        float dV = min(fx, 1.0 - fx) * 1.8;
        epJoint = (1.0 - smoothstep(0.003, 0.010, min(dH, dV))) * uJoint;

        // Per-block tonal shift belongs to the coursing — it fades with it.
        vec3 stone = mix(uStoneLight, uStoneDark,
          strata * 0.7 + hash12(cell * 7.1) * 0.18 * uJoint);
        stone *= 1.0 - epPore * 0.16;
        stone *= 1.0 - epJoint * 0.28;
        diffuseColor.rgb = stone;
      }
      `,
      roughnessBlock: /* glsl */ `
        roughnessFactor = clamp(roughnessFactor + epPore * 0.25 + epJoint * 0.2, 0.05, 1.0);
      `,
    },
  )
}

// — Timber ———————————————————————————————————————————————————————————————
// Grain runs along the member's long axis; per-element tint comes from
// instance colours (slats) or a world-space low-frequency drift. Colour
// pairs are shared Color references (the finish engine morphs species);
// grain contrast is a gain uniform so a wood can flatten to plaster.

function createWoodMaterial(
  light: THREE.Color,
  dark: THREE.Color,
  grain: { value: number },
  roughness: number,
): THREE.MeshStandardMaterial {
  return extendStandardMaterial(
    { color: 0xffffff, roughness, metalness: 0 },
    {
      uniforms: {
        uWoodLight: { value: light },
        uWoodDark: { value: dark },
        uGrain: grain,
      },
      vertexPrelude: WORLD_POS_VARYING + WORLD_NORMAL_VARYING,
      vertexBlock: WORLD_POS_VERTEX + WORLD_NORMAL_VERTEX,
      fragmentPrelude: /* glsl */ `
        ${WORLD_POS_VARYING}
        ${WORLD_NORMAL_VARYING}
        ${NOISE_GLSL}
        uniform vec3 uWoodLight;
        uniform vec3 uWoodDark;
        uniform float uGrain;
        float epGrain;
      `,
      colorBlock: /* glsl */ `
      {
        ${TRIPLANAR_PICK}
        // long grain: compressed across, stretched along the member
        epGrain = fbm4(vec2(p.x * 34.0, p.y * 2.2)) * uGrain;
        float streak = fbm2(vec2(p.x * 110.0, p.y * 5.0)) * uGrain;
        float drift = fbm2(vEpWorldPos.xz * 0.16 + vEpWorldPos.y * 0.11) * uGrain;
        vec3 wood = mix(uWoodLight, uWoodDark, epGrain * 0.6 + drift * 0.22);
        wood *= 0.95 + 0.07 * streak;
        diffuseColor.rgb = wood;
      }
      `,
      roughnessBlock: /* glsl */ `
        roughnessFactor = clamp(roughnessFactor + (epGrain - 0.5 * uGrain) * 0.18, 0.05, 1.0);
      `,
    },
  )
}

/** Brise-soleil / feature-wall timber — follows the Timber selection. */
export function createSlatWoodMaterial(): THREE.MeshStandardMaterial {
  return createWoodMaterial(
    finishChannels.timberLight,
    finishChannels.timberDark,
    finishChannels.timberGrain,
    0.52,
  )
}

/** Soffit timber — lighter and IBL-boosted so shaded undersides glow warm.
 *  Crossfades to plaster when Timber is "None". */
export function createSoffitMaterial(): THREE.MeshStandardMaterial {
  const m = createWoodMaterial(
    finishChannels.soffitLight,
    finishChannels.soffitDark,
    finishChannels.timberGrain,
    0.5,
  )
  m.envMapIntensity = 1.5
  return m
}

/** Entry panel timber — near-black stained oak, deliberately constant:
 *  the entry statement doesn't follow the screen species. */
export function createDarkWoodMaterial(): THREE.MeshStandardMaterial {
  return createWoodMaterial(
    new THREE.Color('#4a3828'),
    new THREE.Color('#2b1e15'),
    { value: 1 },
    0.48,
  )
}

// — Simple materials ————————————————————————————————————————————————————

/** Dark architectural bronze — accent only (the door pull). */
export function createBronzeMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: '#4d3d2b',
    metalness: 0.85,
    roughness: 0.42,
  })
}

/** Glazing frames, rails, shoes — colour follows the Frames selection via
 *  the shared channel Color; metalness/roughness scalars are copied from
 *  the channels each frame by the House while a finish transition runs. */
export function createFrameMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    metalness: finishChannels.frameMetalness.value,
    roughness: finishChannels.frameRoughness.value,
  })
  m.color = finishChannels.frameColor
  return m
}

/** Still water for the reflecting pool — a dark sky mirror. */
export function createWaterMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: '#101c1e',
    metalness: 0,
    roughness: 0.02,
    envMapIntensity: 1.2,
  })
}

/** The white render cladding / blade fascias / partitions. */
export function createSlabMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: '#e7e2d6',
    roughness: 0.68,
    metalness: 0,
  })
}

/** The roof blade only — colour follows the Roof selection. Same shader
 *  shape as the slab material, so it shares the compiled program. */
export function createRoofMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    roughness: 0.62,
    metalness: 0,
  })
  m.color = finishChannels.roofColor
  return m
}

/** Interior shell glimpsed through the glazing — deep, matte, warm-dark. */
export function createInteriorMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: '#2b221a',
    roughness: 0.95,
    metalness: 0,
  })
}

/** Low-iron glazing: mostly a mirror for the sky, slightly transmissive so
 *  the interior shell reads behind it. */
export function createGlassMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: '#33403d',
    metalness: 0,
    roughness: 0.05,
    envMapIntensity: 2.4,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  })
}

/** Fine dark gravel apron ringing the podium. */
export function createGravelMaterial(): THREE.MeshStandardMaterial {
  return extendStandardMaterial(
    { color: 0xffffff, roughness: 0.95, metalness: 0 },
    {
      uniforms: {
        uGravelA: { value: new THREE.Color('#6b655c') },
        uGravelB: { value: new THREE.Color('#4a453e') },
      },
      vertexPrelude: WORLD_POS_VARYING,
      vertexBlock: WORLD_POS_VERTEX,
      fragmentPrelude: /* glsl */ `
        ${WORLD_POS_VARYING}
        ${NOISE_GLSL}
        uniform vec3 uGravelA;
        uniform vec3 uGravelB;
      `,
      colorBlock: /* glsl */ `
      {
        vec2 p = vEpWorldPos.xz;
        float pebble = vnoise(p * 48.0);
        // NB: 'patch' is a reserved word in GLSL ES 3.0 — do not rename back.
        float mottle = fbm2(p * 3.0);
        diffuseColor.rgb = mix(uGravelA, uGravelB, pebble * 0.7 + mottle * 0.3);
      }
      `,
    },
  )
}
