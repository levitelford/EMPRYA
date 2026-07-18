import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { channels, daylight } from '../configurator/daylight'
import { finishes } from '../configurator/finishes'
import { createSkyMaterial } from './skyShader'
import { quality } from '../engine/quality'

/**
 * The daylight rig — applies the daylight engine to the scene every frame
 * a transition is running, then goes idle.
 *
 * Owns:
 * - the sun (directional + shadows) and the hemisphere fill,
 * - the dynamic IBL: a private mini-scene (IBL sky dome + ground-bounce
 *   disc) captured by a CubeCamera into the scene environment. The capture
 *   re-renders (and re-PMREMs via texture.needsPMREMUpdate) only while the
 *   time of day is changing — idle cost is zero,
 * - shadow-map refresh policy: the shadow map is frozen
 *   (autoUpdate = false) and marked dirty only during transitions,
 * - fog colour/range and scene environment intensity.
 *
 * Everything is driven by the shared channel objects — no React state, no
 * material recompiles, no light count changes (lights are always mounted;
 * only intensities move, so shader programs are compiled exactly once).
 */

const SUN_DISTANCE = 140
const SHADOW_EXTENT = 32
/** Extra frames applied after a transition settles (final crisp bake). */
const SETTLE_FRAMES = 3

export function DaylightRig() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const sunRef = useRef<THREE.DirectionalLight>(null)
  const hemiRef = useRef<THREE.HemisphereLight>(null)
  const settleRef = useRef(SETTLE_FRAMES)
  const shadowSettleRef = useRef(0)

  const ibl = useMemo(() => {
    const iblScene = new THREE.Scene()
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(90, 40, 20),
      createSkyMaterial('ibl'),
    )
    dome.frustumCulled = false
    iblScene.add(dome)
    const bounceMaterial = new THREE.MeshBasicMaterial({ color: channels.bounce })
    const bounce = new THREE.Mesh(new THREE.CircleGeometry(85, 40), bounceMaterial)
    bounce.rotation.x = -Math.PI / 2
    bounce.position.y = -0.4
    iblScene.add(bounce)

    const rt = new THREE.WebGLCubeRenderTarget(quality.environmentResolution, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      type: THREE.HalfFloatType,
    })
    const cubeCamera = new THREE.CubeCamera(0.5, 500, rt)
    return { iblScene, rt, cubeCamera, bounceMaterial }
  }, [])

  useEffect(() => {
    scene.environment = ibl.rt.texture
    // Shadow map is frozen; the rig marks it dirty during transitions.
    gl.shadowMap.autoUpdate = false
    settleRef.current = SETTLE_FRAMES
    return () => {
      scene.environment = null
      ibl.rt.dispose()
    }
  }, [scene, gl, ibl])

  useFrame((state, dt) => {
    // The rig is the frame director for both engines. Work is billed to
    // what actually changed:
    // - daylight moving → sun/sky/fog/env applies + IBL re-capture + shadow
    //   re-bake (the full transition cost),
    // - a finish SHADOW channel moving (fins retracting, pool sinking) →
    //   shadow re-bake only,
    // - a colour-only finish morph → nothing here at all; the materials
    //   read their shared channels through uniforms for free.
    const step = Math.min(dt, 0.1)
    const dayActive = daylight.tick(step)
    finishes.tick(step)
    settleRef.current = dayActive ? SETTLE_FRAMES : Math.max(0, settleRef.current - 1)
    shadowSettleRef.current = finishes.shadowDirty
      ? SETTLE_FRAMES
      : Math.max(0, shadowSettleRef.current - 1)

    const dayWork = dayActive || settleRef.current > 0
    if (finishes.shadowDirty || shadowSettleRef.current > 0) {
      gl.shadowMap.needsUpdate = true
    }
    if (!dayWork) return

    const sun = sunRef.current
    if (sun) {
      sun.position
        .copy(channels.sunDir)
        .multiplyScalar(SUN_DISTANCE)
      sun.intensity = channels.sunIntensity.value
      sun.color.copy(channels.sunColor)
      // Softer penumbra as the sun drops toward the horizon.
      sun.shadow.radius = THREE.MathUtils.lerp(
        11,
        7,
        THREE.MathUtils.smoothstep(channels.elevationDeg.value, 4, 30),
      )
    }
    const hemi = hemiRef.current
    if (hemi) {
      hemi.color.copy(channels.hemiSky)
      hemi.groundColor.copy(channels.hemiGround)
      hemi.intensity = channels.hemiIntensity.value
    }

    // Fog + environment
    const fog = state.scene.fog as THREE.Fog | null
    if (fog) {
      fog.color.copy(channels.fogColor)
      fog.near = channels.fogNear.value
      fog.far = channels.fogFar.value
    }
    state.scene.environmentIntensity = channels.envIntensity.value
    ibl.bounceMaterial.color.copy(channels.bounce)

    // Re-capture the IBL and refresh the shadow map for this frame.
    ibl.cubeCamera.update(gl, ibl.iblScene)
    ibl.rt.texture.needsPMREMUpdate = true
    gl.shadowMap.needsUpdate = true
  })

  return (
    <>
      <directionalLight
        ref={sunRef}
        castShadow
        position={[
          channels.sunDir.x * SUN_DISTANCE,
          channels.sunDir.y * SUN_DISTANCE,
          channels.sunDir.z * SUN_DISTANCE,
        ]}
        intensity={channels.sunIntensity.value}
        shadow-mapSize={[quality.shadowMapSize, quality.shadowMapSize]}
        shadow-camera-left={-SHADOW_EXTENT}
        shadow-camera-right={SHADOW_EXTENT}
        shadow-camera-top={SHADOW_EXTENT}
        shadow-camera-bottom={-SHADOW_EXTENT}
        shadow-camera-near={SUN_DISTANCE - 60}
        shadow-camera-far={SUN_DISTANCE + 80}
        shadow-bias={-0.0001}
        shadow-normalBias={0.035}
        shadow-radius={7}
      />
      <hemisphereLight ref={hemiRef} args={['#c4d4e4', '#5c5a46', 0.32]} />
    </>
  )
}
