import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { channels } from '../../configurator/daylight'
import { finishChannels } from '../../configurator/finishes'

/**
 * Artificial lighting: interior, landscape and pool — the layer that makes
 * dusk and night feel inhabited.
 *
 * Two kinds of element, both driven by the daylight engine's channels:
 * - Emissive fixtures (LED coves, uplight pucks, the pool's underwater
 *   glow): cheap meshes whose emissiveIntensity animates; HDR values feed
 *   the bloom pass for a soft, believable glow.
 * - Real lights (2 interior points, 1 pool point, 2 landscape spots) that
 *   actually illuminate surfaces. They are ALWAYS mounted — three.js
 *   recompiles every shader when the light count changes, so intensities
 *   animate from zero instead of lights mounting at dusk.
 *
 * No artificial light casts shadows; the budget stays with the sun.
 */

const WARM = '#ffd9a3'
const POOL_GLOW = '#5fc5da'

interface Fixture {
  box: [number, number, number, number, number, number]
  channel: 'interior' | 'landscape' | 'pool'
  gain: number
  color?: string
}

/** Emissive fixture strips/pucks. Coordinates follow the house grid. */
const FIXTURES: Fixture[] = [
  // Ground-floor ceiling coves, washing light toward the glass
  { box: [-8.0, 5.0, 3.66, 3.7, -7.9, -7.82], channel: 'interior', gain: 3.2 },
  { box: [-5.2, 6.2, 3.66, 3.7, 0.68, 0.76], channel: 'interior', gain: 2.6 },
  // Upper-floor cove along the rear glazing
  { box: [-10.5, 11.7, 6.52, 6.56, -6.14, -6.08], channel: 'interior', gain: 2.8 },
  // Entry: lit reveal above the pivot leaf, washing the door face
  { box: [-6.0, -4.68, 3.53, 3.57, 0.63, 0.69], channel: 'interior', gain: 2.4 },
  // Balcony cove under the roof soffit edge
  { box: [-10.5, 11.7, 6.52, 6.56, -8.2, -8.14], channel: 'landscape', gain: 1.8 },
  // ————— Front elevation (reference-match pass) —————
  // LED line under the roof's leading edge, tip to tip
  { box: [-11.65, 12.85, 6.62, 6.66, 3.12, 3.18], channel: 'landscape', gain: 2.2 },
  // Loggia cove behind the slat tops — backlights screen + tree
  { box: [5.9, 11.65, 6.56, 6.6, 1.88, 1.94], channel: 'landscape', gain: 2.8 },
  // Continuous strip under the floor blade across the glazed runs
  { box: [-10.5, 5.6, 3.71, 3.74, 2.0, 2.06], channel: 'landscape', gain: 2.0 },
  // Upper interior ceiling downlights behind the west glazing run
  { box: [-9.3, -9.1, 6.6, 6.63, 1.32, 1.52], channel: 'interior', gain: 2.4 },
  { box: [-7.2, -7.0, 6.6, 6.63, 1.32, 1.52], channel: 'interior', gain: 2.4 },
  { box: [-5.1, -4.9, 6.6, 6.63, 1.32, 1.52], channel: 'interior', gain: 2.4 },
  // Uplight pucks grazing the front stone pier
  { box: [-3.3, -3.1, 0.45, 0.47, 2.28, 2.42], channel: 'landscape', gain: 5 },
  { box: [-2.3, -2.1, 0.45, 0.47, 2.28, 2.42], channel: 'landscape', gain: 5 },
  // Landscape uplight pucks along the spine wall + terrace edge
  { box: [-13.9, -13.7, 0.45, 0.47, -6.9, -6.7], channel: 'landscape', gain: 5 },
  { box: [-12.3, -12.1, 0.45, 0.47, -6.9, -6.7], channel: 'landscape', gain: 5 },
  { box: [-9.0, -8.8, 0.45, 0.47, -11.5, -11.3], channel: 'landscape', gain: 5 },
  { box: [-3.0, -2.8, 0.45, 0.47, -11.5, -11.3], channel: 'landscape', gain: 5 },
  { box: [3.0, 3.2, 0.45, 0.47, -11.5, -11.3], channel: 'landscape', gain: 5 },
  { box: [9.0, 9.2, 0.45, 0.47, -11.5, -11.3], channel: 'landscape', gain: 5 },
  // Pool: underwater glow plane just beneath the water surface
  { box: [-11.7, -1.5, 0.045, 0.055, -17.25, -13.95], channel: 'pool', gain: 1.6, color: POOL_GLOW },
]

export function HouseLighting() {
  const fixtureMats = useMemo(
    () =>
      FIXTURES.map(
        (f) =>
          new THREE.MeshStandardMaterial({
            color: '#141210',
            roughness: 0.9,
            emissive: new THREE.Color(f.color ?? WARM),
            emissiveIntensity: 0,
          }),
      ),
    [],
  )

  const groundPoint = useRef<THREE.PointLight>(null)
  const upperPoint = useRef<THREE.PointLight>(null)
  const poolPoint = useRef<THREE.PointLight>(null)
  const corePoint = useRef<THREE.PointLight>(null)
  const loggiaPoint = useRef<THREE.PointLight>(null)
  const spineSpot = useRef<THREE.SpotLight>(null)
  const entrySpot = useRef<THREE.SpotLight>(null)
  const pierSpot = useRef<THREE.SpotLight>(null)
  const spineTarget = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(-12.6, 2.5, -6.05)
    return o
  }, [])
  const entryTarget = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(-5.35, 0.4, 0.66)
    return o
  }, [])
  const pierTarget = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(-2.7, 0.6, 1.9)
    return o
  }, [])

  const poolGroup = useRef<THREE.Group>(null)

  useFrame(() => {
    const i = channels.interior.value
    const l = channels.landscape.value
    // Pool light = time-of-day channel, gated by the configurator: the
    // Pool Lighting switch (damped gain) and the pool's own presence.
    const presence = finishChannels.poolPresence.value
    const p = channels.pool.value * finishChannels.poolLightGain.value * presence
    for (let k = 0; k < FIXTURES.length; k++) {
      const f = FIXTURES[k]
      const v = f.channel === 'interior' ? i : f.channel === 'landscape' ? l : p
      fixtureMats[k].emissiveIntensity = v * f.gain
    }
    if (groundPoint.current) groundPoint.current.intensity = i * 26
    if (upperPoint.current) upperPoint.current.intensity = i * 18
    if (poolPoint.current) poolPoint.current.intensity = p * 10
    if (corePoint.current) corePoint.current.intensity = l * 14
    if (loggiaPoint.current) loggiaPoint.current.intensity = l * 9
    if (spineSpot.current) spineSpot.current.intensity = l * 30
    if (entrySpot.current) entrySpot.current.intensity = l * 16
    if (pierSpot.current) pierSpot.current.intensity = l * 24
    // The glow plane sinks with the pool (matches the House pool group).
    const pg = poolGroup.current
    if (pg) {
      pg.position.y = (presence - 1) * 0.24
      pg.visible = presence > 0.002
    }
  })

  const fixtureMesh = (f: Fixture, k: number) => {
    const [x1, x2, y1, y2, z1, z2] = f.box
    return (
      <mesh
        key={k}
        position={[(x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2]}
        material={fixtureMats[k]}
      >
        <boxGeometry args={[x2 - x1, y2 - y1, z2 - z1]} />
      </mesh>
    )
  }

  return (
    <group>
      {FIXTURES.map((f, k) => (f.channel === 'pool' ? null : fixtureMesh(f, k)))}
      {/* Pool glow fixtures sink out of sight with the pool itself. The
          pool POINT LIGHT stays outside this group: hiding a light changes
          the scene's light count and forces a full shader recompile — it
          animates to zero intensity instead (presence gates it above). */}
      <group ref={poolGroup} name="pool-lights">
        {FIXTURES.map((f, k) => (f.channel === 'pool' ? fixtureMesh(f, k) : null))}
      </group>
      <pointLight ref={poolPoint} position={[-6.6, 0.7, -15.6]} color={POOL_GLOW} intensity={0} distance={10} decay={2} />

      {/* Interior fills */}
      <pointLight ref={groundPoint} position={[-1.5, 2.7, -3.5]} color={WARM} intensity={0} distance={16} decay={2} />
      <pointLight ref={upperPoint} position={[0.5, 5.4, -2.5]} color={WARM} intensity={0} distance={14} decay={2} />
      {/* Chimney uplight — keeps the stone core present after dark */}
      <pointLight ref={corePoint} position={[-2.7, 4.6, -7.3]} color={WARM} intensity={0} distance={8} decay={2} />
      {/* Loggia fill — warms the slats and the tree from inside */}
      <pointLight ref={loggiaPoint} position={[7.7, 5.4, 1.45]} color={WARM} intensity={0} distance={5.5} decay={2} />
      {/* Landscape washes */}
      <primitive object={spineTarget} />
      <primitive object={entryTarget} />
      <primitive object={pierTarget} />
      <spotLight
        ref={spineSpot}
        position={[-12.6, 0.4, -8.2]}
        target={spineTarget}
        color={WARM}
        intensity={0}
        angle={0.7}
        penumbra={0.9}
        distance={14}
        decay={2}
      />
      {/* Door wash — a narrow downlight from the portal head */}
      <spotLight
        ref={entrySpot}
        position={[-5.35, 3.35, 1.75]}
        target={entryTarget}
        color={WARM}
        intensity={0}
        angle={0.5}
        penumbra={0.9}
        distance={9}
        decay={2}
      />
      {/* Front pier downwash — grazes the stone from the roof edge. The
          distance limit matters: artificial lights cast no shadows, so an
          unbounded cone would shine THROUGH the pier onto the interior
          floor behind it. 7 m reaches the pier base and dies before the
          floor beyond. */}
      <spotLight
        ref={pierSpot}
        position={[-2.7, 6.4, 3.1]}
        target={pierTarget}
        color={WARM}
        intensity={0}
        angle={0.5}
        penumbra={0.9}
        distance={7}
        decay={2}
      />
    </group>
  )
}
