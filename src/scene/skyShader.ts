import * as THREE from 'three'
import { channels } from '../configurator/daylight'

/**
 * Procedural sky, driven by the daylight engine.
 *
 * Every uniform points at a SHARED channel object from
 * configurator/daylight.ts — when the daylight rig evaluates a new time of
 * day it mutates those objects in place and both sky variants (the visible
 * background dome and the IBL capture dome) update on the next frame with
 * zero React involvement and zero material recompiles.
 *
 * Output is linear, scene-referred radiance; tone mapping happens once in
 * the post chain. At night the gradient collapses to deep blue and a
 * procedural star field fades in.
 */

export const SKY_VERTEX = /* glsl */ `
varying vec3 vWorldPos;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

export const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunTint;
uniform vec3 uSunColor;
uniform float uSunDiscIntensity;
uniform float uSunDiscSoftness;
uniform float uHaloIntensity;
uniform float uNight;

varying vec3 vWorldPos;

float dhash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 dir = normalize(vWorldPos - cameraPosition);
  float h = dir.y;

  // Zenith → horizon gradient; bright band concentrated near the horizon.
  float horizonW = pow(1.0 - clamp(h, 0.0, 1.0), 3.0);
  vec3 sky = mix(uZenith, uHorizon, horizonW);
  sky = mix(sky, uGround, smoothstep(0.0, -0.06, h));

  float cosSun = dot(dir, uSunDir);
  float sunAmt = max(cosSun, 0.0);

  // Warm forward scattering, strongest near the horizon on the sun side.
  float horizonBoost = 0.35 + 0.65 * horizonW;
  sky += uSunTint * pow(sunAmt, 7.0) * 0.42 * horizonBoost;

  // Tight halo + HDR disc (the disc fades out via its intensity channel).
  sky += uSunColor * pow(sunAmt, 380.0) * uHaloIntensity;
  float discEdge = 0.999989;
  float disc = smoothstep(discEdge - uSunDiscSoftness, discEdge, cosSun);
  sky += uSunColor * disc * uSunDiscIntensity;

  // Star field after dusk — stable per-direction cells, above the horizon.
  if (uNight > 0.001) {
    vec2 su = vec2(atan(dir.x, dir.z) * 60.0, asin(clamp(dir.y, -1.0, 1.0)) * 60.0);
    vec2 cell = floor(su);
    float hstar = dhash(cell * 1.37);
    vec2 f = fract(su) - 0.5;
    float pt = smoothstep(0.16, 0.02, length(f));
    float star = step(0.9895, hstar) * pt;
    float mag = 0.35 + 1.35 * fract(hstar * 91.7); // varied brightness
    sky += vec3(0.9, 0.95, 1.0) * star * mag * uNight * smoothstep(0.02, 0.25, h);
  }

  // Dither so gradients never band after tone mapping.
  sky += (dhash(gl_FragCoord.xy) - 0.5) * 0.004;

  gl_FragColor = vec4(sky, 1.0);
}
`

export type SkyVariant = 'background' | 'ibl'

export function createSkyMaterial(variant: SkyVariant): THREE.ShaderMaterial {
  const isIbl = variant === 'ibl'
  return new THREE.ShaderMaterial({
    name: `EpSky_${variant}`,
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms: {
      uSunDir: { value: channels.sunDir },
      uZenith: { value: channels.zenith },
      uHorizon: { value: channels.horizon },
      uGround: { value: channels.ground },
      uSunTint: { value: channels.tint },
      uSunColor: { value: channels.sunColor },
      uSunDiscIntensity: isIbl ? channels.discIbl : channels.disc,
      uSunDiscSoftness: { value: isIbl ? 0.0035 : 0.00016 },
      uHaloIntensity: { value: isIbl ? 0.5 : 0.35 },
      uNight: channels.night,
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
}
