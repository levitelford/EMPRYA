/**
 * Shared GLSL chunks for the procedural materials.
 *
 * Everything in the ground plane is generated in-shader (no texture assets),
 * so these primitives — hashing, value noise, fBm — are the foundation of the
 * whole material system. They are injected into MeshStandardMaterial via
 * onBeforeCompile so the materials keep three's full PBR lighting, shadows
 * and environment response.
 */

export const NOISE_GLSL = /* glsl */ `
// — Hashing (Dave Hoskins style, stable across GPUs) ————————————————————
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// — Value noise with smooth interpolation ————————————————————————————————
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// — Fractal Brownian motion, 4 octaves ———————————————————————————————————
float fbm4(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.03;
    a *= 0.5;
  }
  return v;
}

// — 2-octave variant for cheap micro detail ——————————————————————————————
float fbm2(vec2 p) {
  float v = vnoise(p) * 0.667 + vnoise(p * 2.13) * 0.333;
  return v;
}
`

/**
 * Vertex-stage varying that gives fragment shaders the world-space position,
 * correct for instanced meshes. Injected after <begin_vertex> — at that point
 * `transformed` holds the (possibly displaced) local-space position.
 */
export const WORLD_POS_VERTEX = /* glsl */ `
{
  vec4 ep_wp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ep_wp = instanceMatrix * ep_wp;
  #endif
  ep_wp = modelMatrix * ep_wp;
  vEpWorldPos = ep_wp.xyz;
}
`

export const WORLD_POS_VARYING = /* glsl */ `
varying vec3 vEpWorldPos;
`
