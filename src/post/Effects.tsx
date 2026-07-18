import { useContext, useEffect, useMemo, useRef } from 'react'
import { ACESFilmicToneMapping, HalfFloatType } from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import {
  EffectComposer,
  EffectComposerContext,
  N8AO,
  ToneMapping,
  BrightnessContrast,
  HueSaturation,
  Vignette,
} from '@react-three/postprocessing'
import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectAttribute,
  ToneMappingMode,
} from 'postprocessing'
import { Uniform } from 'three'
import { quality } from '../engine/quality'
import { resolution } from '../engine/resolution'
import { channels } from '../configurator/daylight'
import { getDebugConfig, useDebugConfig } from '../engine/debug-flags'

/**
 * The post chain — where the linear HDR frame becomes a photograph.
 *
 * Pipeline (scene-referred → display-referred):
 *   1. Scene renders into a HalfFloat buffer with MSAA. The renderer itself
 *      does NO tone mapping (`<Canvas flat>`) — light stays linear.
 *   2. N8AO      — ground-truth-ish ambient occlusion; contact shading that
 *                  shadow maps can't provide.
 *   3. Bloom     — threshold ≥ 1.0, so only genuinely HDR sources (the sun
 *                  disc, future bright reflections) glow. No fantasy haze.
 *   4. Exposure  — explicit photographic exposure, pre-tonemap.
 *   5. ACES Filmic — the industry tone curve; graceful highlight roll-off.
 *   6. Grade     — a restrained finishing pass: +contrast, +saturation.
 *   7. Vignette  — barely-there lens falloff to hold the eye in frame.
 */

/** Fallback exposure for the diagnostic direct-render path; the composer
 * path reads the daylight engine's exposure channel every frame. */
const EXPOSURE = 1.12

const exposureFragment = /* glsl */ `
uniform float uExposure;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = vec4(inputColor.rgb * uExposure, inputColor.a);
}
`

class ExposureEffect extends Effect {
  constructor(exposure: number) {
    super('ExposureEffect', exposureFragment, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, Uniform>([['uExposure', new Uniform(exposure)]]),
    })
  }
}

function Exposure() {
  const effect = useMemo(() => new ExposureEffect(channels.exposure.value), [])
  // Photographic exposure follows the time of day (pre-tonemap, linear).
  useFrame(() => {
    const u = effect.uniforms.get('uExposure')
    if (u) u.value = channels.exposure.value
  })
  return <primitive object={effect} />
}

/**
 * Bloom, owned directly (not via the wrapper component): the wrapper
 * memoises by JSON.stringify(props), and any ref/object prop that reaches
 * it can be circular (BloomEffect's internal passes own a fullscreen
 * Scene). Owning the instance also lets the daylight engine drive
 * intensity every frame — glow lifts at night.
 */
function LuxBloom() {
  const effect = useMemo(
    () =>
      new BloomEffect({
        mipmapBlur: true,
        intensity: channels.bloom.value,
        luminanceThreshold: 1.0,
        luminanceSmoothing: 0.25,
        levels: 8,
      }),
    [],
  )
  useFrame(() => {
    effect.intensity = channels.bloom.value
  })
  return <primitive object={effect} />
}

const sanitizeFragment = /* glsl */ `
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb;
  // Bit-exact non-finite detection. isnan()/isinf() are compiled under
  // fast-math on ANGLE/Metal and can constant-fold to false; the exponent
  // bit pattern cannot be optimised away.
  uvec3 bits = floatBitsToUint(c);
  bvec3 bad = equal(bits & uvec3(0x7F800000u), uvec3(0x7F800000u));
  #ifdef EP_NANVIZ
    if (any(bad)) {
      outputColor = vec4(500.0, 0.0, 500.0, 1.0);
      return;
    }
  #else
    // Per-component select — mix()/multiply would propagate NaN (NaN*0=NaN).
    if (bad.x) c.x = 0.0;
    if (bad.y) c.y = 0.0;
    if (bad.z) c.z = 0.0;
  #endif
  outputColor = vec4(clamp(c, vec3(0.0), vec3(512.0)), inputColor.a);
}
`

/**
 * HDR scrub stage: removes non-finite values (bit-exact, fast-math-proof)
 * and clamps negatives/runaway magnitudes.
 *
 * CRITICAL: this effect declares the CONVOLUTION attribute even though it
 * isn't one. postprocessing merges consecutive plain effects into a single
 * EffectPass, and BloomEffect's update() renders its luminance/mip textures
 * from that pass's *raw input buffer* — before any merged fragment code
 * (including a merged scrub) executes. A merged scrub therefore cannot
 * protect bloom's input, and once one poisoned pixel enters the mip chain
 * it is averaged across the whole frame; scrubbing afterwards just turns
 * the poisoned frame into a black one (observed empirically: double merged
 * scrub, events unchanged). CONVOLUTION forces this effect into its own
 * pass, so bloom reads scrubbed data. Do not "simplify" this away.
 *
 * `?sanitize=off` disables both instances (diagnosis A/B).
 * `?nanviz=1` renders poisoned pixels HDR magenta instead of scrubbing, so
 * the diagnostics full-frame scan can report their exact coordinates.
 */
class SanitizeEffect extends Effect {
  constructor(nanViz: boolean) {
    super('SanitizeEffect', sanitizeFragment, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.CONVOLUTION,
      defines: nanViz ? new Map([['EP_NANVIZ', '1']]) : undefined,
    })
  }
}

function Sanitize({ nanViz = false }: { nanViz?: boolean }) {
  const effect = useMemo(() => new SanitizeEffect(nanViz), [nanViz])
  return <primitive object={effect} />
}

/** Minimum interval between applied resolution changes. Changes are visually
 * seamless, but reallocating the MSAA/HalfFloat target set has a cost — and
 * the PerformanceMonitor is allowed to be indecisive. */
const RESOLUTION_CHANGE_INTERVAL_MS = 3000

/**
 * Applies adaptive-resolution requests *inside* the frame loop.
 *
 * Runs at priority 0 — before the composer's priority-1 render in the same
 * requestAnimationFrame. Sequence within one frame: resize the drawing
 * buffer (the browser clears it), resize every composer target, then the
 * composer immediately repaints every pixel. The compositor never gets a
 * chance to present a cleared buffer, which is exactly the failure mode of
 * routing DPR through React state (see engine/resolution.ts).
 *
 * Renders nothing; it must live inside <EffectComposer> to reach the
 * composer instance via context.
 */
function ResolutionGovernor() {
  const { composer } = useContext(EffectComposerContext)
  const gl = useThree((s) => s.gl)
  const size = useThree((s) => s.size)
  const lastChange = useRef(0)

  useFrame(() => {
    if (getDebugConfig().adaptOff) return
    const current = gl.getPixelRatio()
    const target = resolution.desired
    if (Math.abs(current - target) < 0.01) return
    const now = performance.now()
    if (now - lastChange.current < RESOLUTION_CHANGE_INTERVAL_MS) return
    lastChange.current = now
    gl.setPixelRatio(target)
    composer.setSize(size.width, size.height, false)
  }, 0)

  return null
}

/**
 * Diagnostic bypass (`?post=off`): renders the scene directly with
 * gl.render(scene, camera) — no EffectComposer, no passes, no MSAA target,
 * no AO/bloom/grade. Tone mapping moves back onto the renderer so the image
 * stays viewable. If black flicker survives in this mode, the fault is in
 * the renderer/scene/camera; if it disappears, it's in the post pipeline.
 */
function DirectRender() {
  const gl = useThree((s) => s.gl)

  useEffect(() => {
    const prevToneMapping = gl.toneMapping
    const prevExposure = gl.toneMappingExposure
    gl.toneMapping = ACESFilmicToneMapping
    gl.toneMappingExposure = EXPOSURE
    return () => {
      gl.toneMapping = prevToneMapping
      gl.toneMappingExposure = prevExposure
    }
  }, [gl])

  useFrame((state) => {
    state.gl.render(state.scene, state.camera)
  }, 1)

  return null
}

export function Effects() {
  const cfg = useDebugConfig()

  if (cfg.postOff) return <DirectRender />

  const passes = [
    <ResolutionGovernor key="governor" />,
    !cfg.aoOff && (
      <N8AO
        key="ao"
        quality={quality.aoQuality}
        halfRes={!cfg.aoFullRes}
        screenSpaceRadius={cfg.aoScreenSpace}
        aoRadius={cfg.aoScreenSpace ? 40 : 1.8}
        intensity={2.2}
        distanceFalloff={cfg.aoScreenSpace ? 0.2 : 1.0}
        renderMode={cfg.aoView ? 1 : 0}
      />
    ),
    !cfg.sanitizeOff && <Sanitize key="sanitize-pre" nanViz={cfg.nanViz} />,
    !cfg.bloomOff && <LuxBloom key="bloom" />,
    !cfg.sanitizeOff && !cfg.nanViz && !cfg.sanitizePostOff && (
      <Sanitize key="sanitize-post" />
    ),
    <Exposure key="exposure" />,
    <ToneMapping key="tonemap" mode={ToneMappingMode.ACES_FILMIC} />,
    !cfg.gradeOff && <BrightnessContrast key="bc" brightness={0} contrast={0.06} />,
    !cfg.gradeOff && <HueSaturation key="hs" saturation={0.04} />,
    !cfg.gradeOff && <Vignette key="vignette" eskil={false} offset={0.28} darkness={0.42} />,
  ].filter((el): el is React.JSX.Element => Boolean(el))

  return (
    <EffectComposer
      multisampling={cfg.msaaOverride ?? quality.multisampling}
      frameBufferType={HalfFloatType}
    >
      {passes}
    </EffectComposer>
  )
}
