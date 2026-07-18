import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { CameraControls } from '@react-three/drei'
import type CameraControlsImpl from 'camera-controls'
import { registerCameraControls, onUserTakeover } from '../configurator/cameraDirector'
import { uiStore } from '../ui/store'

/**
 * The architectural camera rig.
 *
 * Built on camera-controls rather than OrbitControls: every degree of
 * freedom (orbit, dolly, truck) is critically damped through `smoothTime`,
 * so motion eases in and out like a fluid head on a tripod — no stepped
 * zoom, no hard stops at the limits.
 *
 * - 32° vertical FOV ≈ a 65 mm lens on full frame: flattering, low-distortion
 *   perspective, the staple of architectural photography (set on the Canvas).
 * - Polar limits keep the camera out of the ground and away from the zenith.
 * - Distance limits frame the plot: close enough for material detail, never
 *   so far the site becomes a diorama.
 * - Dolly targets the cursor, which is how people expect to inspect a model.
 * - On load, the camera performs one long, damped move from a wide establishing
 *   position into the hero frame.
 */

const HERO_POSITION = new THREE.Vector3(27, 4.4, 31)
const HERO_TARGET = new THREE.Vector3(-0.5, 2.9, 0)
const INTRO_POSITION = new THREE.Vector3(46, 13, 52)

/** How far the orbit target may wander from the plot centre. */
const TARGET_BOUNDS = new THREE.Box3(
  new THREE.Vector3(-32, 0.3, -32),
  new THREE.Vector3(32, 18, 32),
)

export function ArchitecturalCamera() {
  const controlsRef = useRef<CameraControlsImpl | null>(null)

  // Invisible collision plane just above the lawn. Polar limits alone can't
  // keep the camera above ground at every distance, and clamping the polar
  // angle below the horizon would forbid worm's-eye facade shots entirely.
  // A collider gives both: free low angles, and the ground stays solid.
  const groundCollider = useMemo(() => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(800, 800),
      new THREE.MeshBasicMaterial(),
    )
    mesh.rotation.x = -Math.PI / 2
    mesh.position.y = 0.35
    mesh.updateMatrixWorld()
    return mesh
  }, [])

  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) return

    controls.setBoundary(TARGET_BOUNDS)
    controls.colliderMeshes = [groundCollider]
    registerCameraControls(controls)

    // Any manual input takes over from preset flights and clears the
    // active-preset highlight in the UI.
    const handleTakeover = () => {
      onUserTakeover()
      uiStore.setPreset(null)
    }
    controls.addEventListener('controlstart', handleTakeover)

    if (import.meta.env.DEV) {
      // Debug handle for tuning camera moves from the browser console.
      ;(window as unknown as Record<string, unknown>).__EP_CONTROLS = controls
    }

    // Establishing shot → hero frame. A long smoothTime makes the entrance
    // cinematic; it tightens afterwards so interaction feels immediate.
    // If the tab is hidden (rAF throttled to zero, transitions can't play),
    // cut straight to the hero frame instead of animating blind.
    let raf = 0
    let settle = 0
    if (document.visibilityState === 'visible') {
      controls.smoothTime = 1.2
      controls.setLookAt(
        INTRO_POSITION.x, INTRO_POSITION.y, INTRO_POSITION.z,
        HERO_TARGET.x, HERO_TARGET.y, HERO_TARGET.z,
        false,
      )
      raf = requestAnimationFrame(() => {
        void controls.setLookAt(
          HERO_POSITION.x, HERO_POSITION.y, HERO_POSITION.z,
          HERO_TARGET.x, HERO_TARGET.y, HERO_TARGET.z,
          true,
        )
      })
      settle = window.setTimeout(() => {
        controls.smoothTime = 0.3
      }, 2800)
    } else {
      controls.smoothTime = 0.3
      controls.setLookAt(
        HERO_POSITION.x, HERO_POSITION.y, HERO_POSITION.z,
        HERO_TARGET.x, HERO_TARGET.y, HERO_TARGET.z,
        false,
      )
    }

    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(settle)
      controls.removeEventListener('controlstart', handleTakeover)
    }
  }, [groundCollider])

  return (
    <CameraControls
      ref={controlsRef}
      makeDefault
      minDistance={9}
      maxDistance={85}
      minPolarAngle={0.14}
      maxPolarAngle={1.72}
      draggingSmoothTime={0.14}
      azimuthRotateSpeed={0.55}
      polarRotateSpeed={0.5}
      dollySpeed={0.6}
      truckSpeed={1.6}
      dollyToCursor
      restThreshold={0.0025}
    />
  )
}
