import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { finishes, finishChannels } from '../../configurator/finishes'
import { SceneNodes } from '../../studio/SceneNodes'
import { MATERIALS } from './materialRegistry'
import { BAR, PLATE, SLAT, LOGGIA, UPPER_TOP } from './houseDocument'

/**
 * The flagship residence — composition root.
 *
 * The architectural shell lives in the SCENE DOCUMENT
 * (houseDocument.ts) and is drawn by the generic node renderer — every
 * wall, slab, glazing run and frame is an editable object in the Design
 * Studio, not JSX. What remains here are the BEHAVIOURAL systems the
 * document cannot express yet (each is a future node type):
 *
 * - ScreenFins — one instanced mesh; the Timber "None" finish retracts
 *   the fin cross-section via instance matrices.
 * - The pool assembly — sinks beneath the lawn when the Pool option is
 *   off (group transform driven by the finish engine).
 * - The loggia tree — planter + trunk + faceted canopy.
 * - A per-frame applier for finish channels that aren't shared-object
 *   references (frame metalness/roughness scalars, pool transform).
 */

interface BoxSpec {
  b: [number, number, number, number, number, number] // x1,x2,y1,y2,z1,z2
  m: THREE.Material
  cast?: boolean
  receive?: boolean
}

function Box({ b, m, cast = true, receive = true }: BoxSpec) {
  const [x1, x2, y1, y2, z1, z2] = b
  return (
    <mesh
      position={[(x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2]}
      castShadow={cast}
      receiveShadow={receive}
      material={m}
    >
      <boxGeometry args={[x2 - x1, y2 - y1, z2 - z1]} />
    </mesh>
  )
}

interface FinRun {
  /** 'x' fins march along x (south/north faces); 'z' along z (east/west). */
  axis: 'x' | 'z'
  fixed: number // the constant coordinate (z for axis 'x', x for axis 'z')
  from: number
  to: number
  y1: number
}

function finInstances(runs: FinRun[]): { mats: THREE.Matrix4[]; y1s: number[] } {
  const mats: THREE.Matrix4[] = []
  const y1s: number[] = []
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const rot90 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2)
  for (const run of runs) {
    for (let c = run.from + SLAT.pitch / 2; c <= run.to - SLAT.pitch / 2 + 1e-6; c += SLAT.pitch) {
      const pos =
        run.axis === 'x'
          ? new THREE.Vector3(c, 0, run.fixed)
          : new THREE.Vector3(run.fixed, 0, c)
      mats.push(m.clone().compose(pos, run.axis === 'x' ? q : rot90, new THREE.Vector3(1, 1, 1)))
      y1s.push(run.y1)
    }
  }
  return { mats, y1s }
}

/** All screen fins in one instanced mesh (unit-height geometry, per-fin
 *  vertical placement baked into the matrix scale/offset).
 *
 *  The Timber "None" option retracts the screens by animating the fin
 *  cross-section (matrix x/z scale) toward zero — pure geometry, no
 *  transparency, no material change — then hides the mesh. Transforms are
 *  kept decomposed so the per-frame recompose is allocation-free. */
function ScreenFins({ material }: { material: THREE.Material }) {
  const { geometry, positions, quaternions, heights, colors, count } = useMemo(() => {
    const geometry = new THREE.BoxGeometry(SLAT.w, 1, SLAT.d)
    geometry.translate(0, 0.5, 0) // origin at fin base

    const zFront = BAR.z2 + SLAT.gapToGlass + SLAT.d / 2
    const zRear = BAR.z1 - SLAT.gapToGlass - SLAT.d / 2
    const xEast = BAR.x2 + SLAT.gapToGlass + SLAT.d / 2
    const xWest = BAR.x1 - SLAT.gapToGlass - SLAT.d / 2
    // Front/side fins lap alongside the blade fascia (no air gap beneath —
    // they read blade-to-blade); rear fins stand on the balcony pavers.
    const yBlade = PLATE.y1 + 0.02
    const yDeck = PLATE.y2 + 0.05

    const { mats, y1s } = finInstances([
      { axis: 'x', fixed: zFront, from: LOGGIA.x1, to: BAR.x2, y1: yBlade },
      { axis: 'z', fixed: xEast, from: BAR.z1, to: BAR.z2, y1: yBlade },
      { axis: 'z', fixed: xWest, from: BAR.z1, to: -4.5, y1: yBlade },
      { axis: 'x', fixed: zRear, from: BAR.x1, to: -6.0, y1: yDeck },
      { axis: 'x', fixed: zRear, from: 7.2, to: 9.6, y1: yDeck },
    ])

    // Decompose once: position (lifted to y1), rotation, unit height →
    // (UPPER_TOP - y1). Recomposed per frame only while presence animates.
    const positions: THREE.Vector3[] = []
    const quaternions: THREE.Quaternion[] = []
    const heights: number[] = []
    const s = new THREE.Vector3()
    for (let i = 0; i < mats.length; i++) {
      const p = new THREE.Vector3()
      const q = new THREE.Quaternion()
      mats[i].decompose(p, q, s)
      p.y = y1s[i]
      positions.push(p)
      quaternions.push(q)
      heights.push(UPPER_TOP - y1s[i])
    }

    let seed = 7
    const rand = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    const colors = new Float32Array(mats.length * 3)
    for (let i = 0; i < mats.length; i++) {
      const t = 0.96 + rand() * 0.08
      colors[i * 3] = t
      colors[i * 3 + 1] = t
      colors[i * 3 + 2] = t
    }
    return { geometry, positions, quaternions, heights, colors, count: mats.length }
  }, [])

  const meshRef = useRef<THREE.InstancedMesh>(null)
  const appliedPresence = useRef(-1)
  const scratch = useMemo(
    () => ({ m: new THREE.Matrix4(), s: new THREE.Vector3() }),
    [],
  )

  const writeMatrices = (mesh: THREE.InstancedMesh, presence: number) => {
    const w = Math.max(presence, 1e-3)
    for (let i = 0; i < count; i++) {
      scratch.s.set(w, heights[i], w)
      scratch.m.compose(positions[i], quaternions[i], scratch.s)
      mesh.setMatrixAt(i, scratch.m)
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.visible = presence > 0.002
    appliedPresence.current = presence
  }

  useFrame(() => {
    const mesh = meshRef.current
    const p = finishChannels.timberPresence.value
    if (!mesh || p === appliedPresence.current) return
    writeMatrices(mesh, p)
  })

  return (
    <instancedMesh
      name="screen-fins"
      args={[geometry, material, count]}
      castShadow
      receiveShadow
      ref={(mesh) => {
        meshRef.current = mesh
        if (!mesh) return
        writeMatrices(mesh, finishChannels.timberPresence.value)
        if (!mesh.instanceColor) {
          mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3)
        }
        mesh.instanceColor.needsUpdate = true
      }}
    />
  )
}

/** The loggia's tree: planter, trunk, faceted canopy blobs. Reads as a
 *  pruned silhouette behind the slats — mostly seen at dusk, backlit by
 *  the loggia cove. Foliage is flat-shaded so it reads clipped, not
 *  balloon-smooth. */
function LoggiaTree() {
  const mats = useMemo(
    () => ({
      trunk: new THREE.MeshStandardMaterial({ color: '#3a2d20', roughness: 0.9 }),
      leaf: new THREE.MeshStandardMaterial({
        color: '#31402a',
        roughness: 0.95,
        flatShading: true,
      }),
    }),
    [],
  )
  return (
    <group>
      <Box b={[6.35, 7.45, 3.98, 4.38, 1.05, 1.95]} m={MATERIALS.interior} cast={false} />
      <mesh position={[6.9, 4.85, 1.5]} material={mats.trunk} castShadow>
        <cylinderGeometry args={[0.03, 0.05, 1.0, 8]} />
      </mesh>
      <mesh position={[6.9, 5.5, 1.5]} material={mats.leaf} castShadow>
        <icosahedronGeometry args={[0.56, 1]} />
      </mesh>
      <mesh position={[6.48, 5.14, 1.32]} material={mats.leaf} castShadow>
        <icosahedronGeometry args={[0.36, 1]} />
      </mesh>
      <mesh position={[7.3, 5.22, 1.66]} material={mats.leaf} castShadow>
        <icosahedronGeometry args={[0.4, 1]} />
      </mesh>
    </group>
  )
}

/** How far the pool sinks beneath the lawn when switched off (m). */
const POOL_SINK = 0.24
/** Extra frames applied after a finish transition settles. */
const FINISH_SETTLE_FRAMES = 2

export function House() {
  const poolRef = useRef<THREE.Group>(null)
  const settleRef = useRef(FINISH_SETTLE_FRAMES)

  // Apply the finish channels that aren't shared-object references:
  // frame scalars (three uploads material.metalness/roughness from the
  // material, not a uniform object) and the pool group's sink transform.
  // Idle cost: one boolean check.
  useFrame(() => {
    if (!finishes.animating && settleRef.current <= 0) return
    settleRef.current = finishes.animating
      ? FINISH_SETTLE_FRAMES
      : settleRef.current - 1

    const alu = MATERIALS.alu as THREE.MeshStandardMaterial
    alu.metalness = finishChannels.frameMetalness.value
    alu.roughness = finishChannels.frameRoughness.value

    const pool = poolRef.current
    if (pool) {
      const p = finishChannels.poolPresence.value
      pool.position.y = (p - 1) * POOL_SINK
      pool.visible = p > 0.002
    }
  })

  return (
    <group>
      {/* The architectural shell — every element an editable document node */}
      <SceneNodes />

      {/* Reflecting pool: travertine curb, dark basin, still water.
          Grouped so the configurator can sink it beneath the lawn. */}
      <group ref={poolRef} name="pool">
        <Box b={[-12.0, -1.2, 0, 0.12, -17.55, -17.4]} m={MATERIALS.travertine} cast={false} />
        <Box b={[-12.0, -1.2, 0, 0.12, -13.8, -13.65]} m={MATERIALS.travertine} cast={false} />
        <Box b={[-12.0, -11.85, 0, 0.12, -17.4, -13.8]} m={MATERIALS.travertine} cast={false} />
        <Box b={[-1.35, -1.2, 0, 0.12, -17.4, -13.8]} m={MATERIALS.travertine} cast={false} />
        <Box b={[-11.85, -1.35, 0, 0.06, -17.4, -13.8]} m={MATERIALS.interior} cast={false} />
        <Box b={[-11.85, -1.35, 0.06, 0.09, -17.4, -13.8]} m={MATERIALS.water} cast={false} receive={false} />
      </group>

      {/* The screens */}
      <ScreenFins material={MATERIALS.slatWood} />

      {/* The loggia tree */}
      <LoggiaTree />
    </group>
  )
}
