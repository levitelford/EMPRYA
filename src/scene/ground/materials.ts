import * as THREE from 'three'
import { NOISE_GLSL, WORLD_POS_VARYING, WORLD_POS_VERTEX } from '../../engine/shaderlib'
import {
  GRASS_DEEP,
  GRASS_MID,
  GRASS_TIP,
  GRASS_DRY,
} from '../../engine/palette'

/**
 * Procedural ground materials.
 *
 * Every material here is a real MeshStandardMaterial — full PBR lighting,
 * PCSS shadows, IBL response — with its albedo/roughness/normal generated
 * in-shader from world-space position. No texture assets, no tiling seams,
 * and detail holds up at any zoom level.
 *
 * The injection points used are stable three.js chunk includes:
 *   <begin_vertex>            → world-position varying
 *   <map_fragment>            → albedo
 *   <roughnessmap_fragment>   → roughness
 *   <normal_fragment_maps>    → normal perturbation (paver bevels)
 *   <project_vertex>          → vertex animation (grass wind, see GrassBlades)
 */

export interface StandardShaderHooks {
  uniforms?: Record<string, THREE.IUniform>
  /** Declarations/functions prepended to the fragment shader. */
  fragmentPrelude?: string
  /** Runs in place of <map_fragment>; write to `diffuseColor.rgb`. */
  colorBlock?: string
  /** Runs after `roughnessFactor` is defined; may modify it. */
  roughnessBlock?: string
  /** Runs after <normal_fragment_maps>; may modify `normal` (view space). */
  normalBlock?: string
  /** Declarations prepended to the vertex shader. */
  vertexPrelude?: string
  /** Runs right after <begin_vertex> (local position in `transformed`). */
  vertexBlock?: string
  /** Full replacement for <project_vertex> (for world-space vertex FX). */
  projectVertexOverride?: string
}

let materialId = 0

export function extendStandardMaterial(
  params: THREE.MeshStandardMaterialParameters,
  hooks: StandardShaderHooks,
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial(params)
  const cacheKey = `EpGroundMaterial_${materialId++}`

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, hooks.uniforms ?? {})

    let vs = shader.vertexShader
    vs = (hooks.vertexPrelude ?? '') + vs
    if (hooks.vertexBlock) {
      vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>\n${hooks.vertexBlock}`)
    }
    if (hooks.projectVertexOverride) {
      vs = vs.replace('#include <project_vertex>', hooks.projectVertexOverride)
    }
    shader.vertexShader = vs

    let fs = shader.fragmentShader
    fs = (hooks.fragmentPrelude ?? '') + fs
    if (hooks.colorBlock) {
      fs = fs.replace('#include <map_fragment>', hooks.colorBlock)
    }
    if (hooks.roughnessBlock) {
      fs = fs.replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;\n${hooks.roughnessBlock}`,
      )
    }
    if (hooks.normalBlock) {
      fs = fs.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>\n${hooks.normalBlock}`,
      )
    }
    shader.fragmentShader = fs
  }
  // Each material has unique injected GLSL — keep three's program cache from
  // reusing a program compiled for a sibling material.
  material.customProgramCacheKey = () => cacheKey
  return material
}

// ————————————————————————————————————————————————————————————————————————
// Lawn — the base plane. Blade-level detail comes from GrassBlades on top;
// this shader carries the colour story: broad patch drift, mower-scale
// variation, dry patches, micro sparkle.
// ————————————————————————————————————————————————————————————————————————

export function createLawnMaterial(): THREE.MeshStandardMaterial {
  return extendStandardMaterial(
    { color: 0xffffff, roughness: 0.94, metalness: 0 },
    {
      uniforms: {
        uGrassDeep: { value: GRASS_DEEP },
        uGrassMid: { value: GRASS_MID },
        uGrassTip: { value: GRASS_TIP },
        uGrassDry: { value: GRASS_DRY },
      },
      vertexPrelude: WORLD_POS_VARYING + NOISE_GLSL,
      vertexBlock: /* glsl */ `
      {
        // Gentle terrain undulation beyond the plot (plane is XY-local,
        // rotated flat: local z displaces world y). The plot itself stays
        // perfectly flat for the architecture.
        float d = length(position.xy);
        float lift = smoothstep(55.0, 220.0, d);
        transformed.z += lift * (fbm4(position.xy * 0.012) - 0.45) * 7.0;
      }
      ${WORLD_POS_VERTEX}
      `,
      fragmentPrelude: /* glsl */ `
        ${WORLD_POS_VARYING}
        ${NOISE_GLSL}
        uniform vec3 uGrassDeep;
        uniform vec3 uGrassMid;
        uniform vec3 uGrassTip;
        uniform vec3 uGrassDry;
        float epMicro;
      `,
      colorBlock: /* glsl */ `
      {
        vec2 p = vEpWorldPos.xz;
        float patches = fbm4(p * 0.045);
        float meso = fbm4(p * 0.5 + 7.3);
        epMicro = fbm2(p * 7.0);
        // Patch drift is kept gentle — high-contrast fbm blobs read as
        // camouflage from a distance, not as a lawn.
        vec3 g = mix(uGrassDeep, uGrassMid, 0.3 + 0.4 * smoothstep(0.25, 0.75, patches));
        g = mix(g, uGrassTip, meso * 0.3);
        float dry = smoothstep(0.62, 0.88, fbm4(p * 0.09 + 31.7));
        g = mix(g, uGrassDry, dry * 0.3);
        g *= 0.72 + 0.34 * epMicro;
        // Mown stripes — alternating reflectance bands, fading with
        // distance so the horizon stays calm.
        float stripe = smoothstep(-0.35, 0.35, sin(p.x * 0.8727));
        float stripeFade = 1.0 - smoothstep(40.0, 90.0, length(p));
        g *= 1.0 + (stripe - 0.5) * 0.09 * stripeFade;
        diffuseColor.rgb = g;
      }
      `,
      roughnessBlock: /* glsl */ `
        roughnessFactor = clamp(roughnessFactor - epMicro * 0.08, 0.0, 1.0);
      `,
      // (vertexBlock also computes the world-pos varying after displacement)
    },
  )
}
