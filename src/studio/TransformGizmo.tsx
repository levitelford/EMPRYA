import { useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { setCameraControlsEnabled } from '../configurator/cameraDirector'
import { sceneDocument } from './document'
import { studio, useStudio } from './store'

/**
 * The transform gizmo system — Move / Rotate / Scale on the selected
 * document node, in the Roblox Studio / Unreal tradition: RGB axis
 * convention (X red, Y green, Z blue), screen-constant sizing, handles
 * drawn over the scene.
 *
 * Architecture: the gizmos know NOTHING about object types. They read the
 * selected node's transform from the document and write back through
 * sceneDocument.setPosition/setRotation/setScale — the renderer, outline,
 * properties panel and shadow re-bake all react to that one mutation.
 * Any node — window, wall, pool, furniture — inherits every tool.
 *
 * Interaction contract (shared by all three tools):
 * - pointer capture for the duration of a drag,
 * - camera-controls interlocked (orbit never fights a drag),
 * - studio.dragging suppresses hover/selection side effects,
 * - snapping: fine step by default, the house's 300 mm module (or 15°)
 *   with Shift held,
 * - live document writes — the scene updates in real time.
 *
 * Gizmos are world-axis aligned (Roblox default). Rotation edits the
 * node's euler component for the dragged axis.
 */

// ————— Snap steps ———————————————————————————————————————————————————————
const MOVE_SNAP = 0.05
const MOVE_SNAP_COARSE = 0.3
const ROTATE_SNAP = Math.PI / 180 // 1°
const ROTATE_SNAP_COARSE = Math.PI / 12 // 15°
const SCALE_SNAP = 0.05
const SCALE_SNAP_COARSE = 0.3

/** Screen-constant sizing: world scale = camera distance × this. */
const SCREEN_SCALE = 0.055

// ————— Axis conventions (reference: Roblox/Unreal RGB) ——————————————————
interface AxisSpec {
  dir: THREE.Vector3
  base: string
  hover: string
  /** Rotation taking a +Y-authored handle onto this axis. */
  arrowRot: [number, number, number]
  /** Rotation taking the XY-plane ring onto this axis's plane. */
  ringRot: [number, number, number]
}

const AXES: AxisSpec[] = [
  {
    dir: new THREE.Vector3(1, 0, 0),
    base: '#d84b40', hover: '#ff7a66',
    arrowRot: [0, 0, -Math.PI / 2],
    ringRot: [0, Math.PI / 2, 0],
  },
  {
    dir: new THREE.Vector3(0, 1, 0),
    base: '#4fae43', hover: '#7bd66c',
    arrowRot: [0, 0, 0],
    ringRot: [Math.PI / 2, 0, 0],
  },
  {
    dir: new THREE.Vector3(0, 0, 1),
    base: '#3f79dd', hover: '#6fa5ff',
    arrowRot: [Math.PI / 2, 0, 0],
    ringRot: [0, 0, 0],
  },
]

// Module-scope geometries/materials: created once, survive tool switches
// (the gizmo root carries dispose={null}). Basic materials only — their
// shader program is already warmed by the highlight rig.
const axisMaterials = AXES.map(
  (a) =>
    new THREE.MeshBasicMaterial({
      color: a.base,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      depthWrite: false,
    }),
)
const centerMaterial = new THREE.MeshBasicMaterial({
  color: '#e8ebef',
  transparent: true,
  opacity: 0.9,
  depthTest: false,
  depthWrite: false,
})
const CENTER_HOVER = '#8fc1ff'
const CENTER_BASE = '#e8ebef'

const ARROW_SHAFT = new THREE.CylinderGeometry(0.02, 0.02, 0.72, 10)
ARROW_SHAFT.translate(0, 0.44, 0)
const ARROW_TIP = new THREE.ConeGeometry(0.06, 0.24, 14)
ARROW_TIP.translate(0, 0.92, 0)
const MOVE_CENTER = new THREE.OctahedronGeometry(0.11)
const RING = new THREE.TorusGeometry(1.05, 0.022, 8, 56)
const SCALE_STEM = new THREE.CylinderGeometry(0.014, 0.014, 0.62, 8)
SCALE_STEM.translate(0, 0.39, 0)
const SCALE_TIP = new THREE.BoxGeometry(0.11, 0.11, 0.11)
SCALE_TIP.translate(0, 0.74, 0)
const SCALE_CENTER = new THREE.BoxGeometry(0.15, 0.15, 0.15)

// ————— Shared drag maths ————————————————————————————————————————————————

/** Axes closer than ~10° to the view ray are unusable: the line/ray
 * projection denominator collapses and a pixel of mouse motion becomes
 * metres of movement (measured: a head-on Z drag threw a node 23 m).
 * Pro editors disable and dim those axes; so do we. */
const AXIS_ALIGN_LIMIT = 0.985
/** Rings are unusable when viewed edge-on (plane ∥ view ray). */
const RING_ALIGN_LIMIT = 0.1

/** Param along the axis line (C + t·a) closest to the pointer ray.
 * Returns null when the axis is too aligned with the ray to be stable —
 * callers bail WITHOUT stopPropagation, so the event falls through to
 * the next handle in the intersection list (e.g. the centre handle
 * behind a camera-facing arrow). */
function axisParam(ray: THREE.Ray, origin: THREE.Vector3, axis: THREE.Vector3): number | null {
  const b = axis.dot(ray.direction)
  if (Math.abs(b) > AXIS_ALIGN_LIMIT) return null
  const r = origin.clone().sub(ray.origin)
  return (b * ray.direction.dot(r) - axis.dot(r)) / (1 - b * b)
}

/** Pointer-ray hit on the plane through `origin` with `normal`. */
function planeHit(ray: THREE.Ray, origin: THREE.Vector3, normal: THREE.Vector3): THREE.Vector3 | null {
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin)
  return ray.intersectPlane(plane, new THREE.Vector3())
}

const snap = (v: number, step: number) => Math.round(v / step) * step
const round3 = (v: number) => Math.round(v * 1000) / 1000

type Vec3 = [number, number, number]

/** Drag lifecycle shared by every handle: capture, interlock, apply. */
function useDragHandlers() {
  const activeRef = useRef<{
    move: (e: ThreeEvent<PointerEvent>) => void
  } | null>(null)

  const begin = (
    e: ThreeEvent<PointerEvent>,
    move: (e: ThreeEvent<PointerEvent>) => void,
  ) => {
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture(e.pointerId)
    activeRef.current = { move }
    studio.setDragging(true)
    setCameraControlsEnabled(false)
  }
  const onPointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!activeRef.current) return
    e.stopPropagation()
    activeRef.current.move(e)
  }
  const onPointerUp = (e: ThreeEvent<PointerEvent>) => {
    if (!activeRef.current) return
    e.stopPropagation()
    ;(e.target as Element).releasePointerCapture(e.pointerId)
    activeRef.current = null
    studio.setDragging(false)
    setCameraControlsEnabled(true)
  }
  const dragging = () => activeRef.current !== null
  return { begin, onPointerMove, onPointerUp, dragging }
}

const axisHover = (i: number) => ({
  onPointerOver: (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    axisMaterials[i].color.set(AXES[i].hover)
  },
  onPointerOut: () => {
    if (!studio.get().dragging) axisMaterials[i].color.set(AXES[i].base)
  },
})

const centerHover = {
  onPointerOver: (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    centerMaterial.color.set(CENTER_HOVER)
  },
  onPointerOut: () => {
    if (!studio.get().dragging) centerMaterial.color.set(CENTER_BASE)
  },
}

// ————— Move ————————————————————————————————————————————————————————————

function MoveGizmo() {
  const camera = useThree((s) => s.camera)
  const drag = useDragHandlers()
  const state = useRef<{
    id: string
    start: Vec3
    axis?: THREE.Vector3
    t0?: number
    planeNormal?: THREE.Vector3
    p0?: THREE.Vector3
    origin: THREE.Vector3
  } | null>(null)

  const beginAxis = (e: ThreeEvent<PointerEvent>, i: number) => {
    const node = sceneDocument.get(studio.get().selectedId)
    if (!node) return
    const origin = new THREE.Vector3(...node.transform.position)
    const t0 = axisParam(e.ray, origin, AXES[i].dir)
    if (t0 === null) return
    state.current = { id: node.id, start: [...node.transform.position], axis: AXES[i].dir, t0, origin }
    drag.begin(e, (ev) => {
      const s = state.current
      if (!s?.axis || s.t0 === undefined) return
      const t = axisParam(ev.ray, s.origin, s.axis)
      if (t === null) return
      const step = ev.shiftKey ? MOVE_SNAP_COARSE : MOVE_SNAP
      const d = snap(t - s.t0, step)
      sceneDocument.setPosition(s.id, [
        round3(s.start[0] + s.axis.x * d),
        round3(s.start[1] + s.axis.y * d),
        round3(s.start[2] + s.axis.z * d),
      ])
    })
  }

  /** Centre handle: free move on the camera-facing plane. When the view
   * is near-axis-aligned (elevation/plan views) the plane snaps to the
   * world axis plane, so head-on moves stay perfectly planar (Roblox
   * behaviour — architectural views are axis views). */
  const beginPlane = (e: ThreeEvent<PointerEvent>) => {
    const node = sceneDocument.get(studio.get().selectedId)
    if (!node) return
    const origin = new THREE.Vector3(...node.transform.position)
    const normal = camera.getWorldDirection(new THREE.Vector3())
    const dominant = [Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)]
    const di = dominant.indexOf(Math.max(...dominant))
    if (dominant[di] > 0.95) {
      const snapped = [0, 0, 0] as [number, number, number]
      snapped[di] = Math.sign(normal.getComponent(di)) || 1
      normal.set(...snapped)
    }
    const p0 = planeHit(e.ray, origin, normal)
    if (!p0) return
    state.current = { id: node.id, start: [...node.transform.position], planeNormal: normal, p0, origin }
    drag.begin(e, (ev) => {
      const s = state.current
      if (!s?.planeNormal || !s.p0) return
      const p1 = planeHit(ev.ray, s.origin, s.planeNormal)
      if (!p1) return
      const step = ev.shiftKey ? MOVE_SNAP_COARSE : MOVE_SNAP
      sceneDocument.setPosition(s.id, [
        round3(s.start[0] + snap(p1.x - s.p0.x, step)),
        round3(s.start[1] + snap(p1.y - s.p0.y, step)),
        round3(s.start[2] + snap(p1.z - s.p0.z, step)),
      ])
    })
  }

  return (
    <group>
      {AXES.map((a, i) => (
        <group key={i} rotation={a.arrowRot}>
          <mesh
            geometry={ARROW_SHAFT}
            material={axisMaterials[i]}
            renderOrder={999}
            onPointerDown={(e) => beginAxis(e, i)}
            onPointerMove={drag.onPointerMove}
            onPointerUp={drag.onPointerUp}
            {...axisHover(i)}
          />
          <mesh
            geometry={ARROW_TIP}
            material={axisMaterials[i]}
            renderOrder={999}
            onPointerDown={(e) => beginAxis(e, i)}
            onPointerMove={drag.onPointerMove}
            onPointerUp={drag.onPointerUp}
            {...axisHover(i)}
          />
        </group>
      ))}
      <mesh
        geometry={MOVE_CENTER}
        material={centerMaterial}
        renderOrder={1000}
        onPointerDown={beginPlane}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        {...centerHover}
      />
    </group>
  )
}

// ————— Rotate ——————————————————————————————————————————————————————————

function RotateGizmo() {
  const drag = useDragHandlers()
  const state = useRef<{
    id: string
    axisIndex: number
    startRot: Vec3
    origin: THREE.Vector3
    vPrev: THREE.Vector3
    accum: number
  } | null>(null)

  const beginRing = (e: ThreeEvent<PointerEvent>, i: number) => {
    const node = sceneDocument.get(studio.get().selectedId)
    if (!node) return
    // Edge-on rings give garbage angles — let the event fall through.
    if (Math.abs(AXES[i].dir.dot(e.ray.direction)) < RING_ALIGN_LIMIT) return
    const origin = new THREE.Vector3(...node.transform.position)
    const hit = planeHit(e.ray, origin, AXES[i].dir)
    if (!hit) return
    const v0 = hit.sub(origin)
    if (v0.lengthSq() < 1e-8) return
    state.current = {
      id: node.id,
      axisIndex: i,
      startRot: [...node.transform.rotation],
      origin,
      vPrev: v0.normalize(),
      accum: 0,
    }
    drag.begin(e, (ev) => {
      const s = state.current
      if (!s) return
      const axis = AXES[s.axisIndex].dir
      const h = planeHit(ev.ray, s.origin, axis)
      if (!h) return
      const v1 = h.sub(s.origin)
      if (v1.lengthSq() < 1e-8) return
      v1.normalize()
      // Incremental signed angle — accumulates smoothly past ±180°.
      const cross = new THREE.Vector3().crossVectors(s.vPrev, v1)
      s.accum += Math.atan2(cross.dot(axis), s.vPrev.dot(v1))
      s.vPrev.copy(v1)
      const step = ev.shiftKey ? ROTATE_SNAP_COARSE : ROTATE_SNAP
      const next = [...s.startRot] as Vec3
      next[s.axisIndex] = s.startRot[s.axisIndex] + snap(s.accum, step)
      sceneDocument.setRotation(s.id, next)
    })
  }

  return (
    <group>
      {AXES.map((a, i) => (
        <mesh
          key={i}
          geometry={RING}
          material={axisMaterials[i]}
          rotation={a.ringRot}
          renderOrder={998}
          onPointerDown={(e) => beginRing(e, i)}
          onPointerMove={drag.onPointerMove}
          onPointerUp={drag.onPointerUp}
          {...axisHover(i)}
        />
      ))}
    </group>
  )
}

// ————— Scale ———————————————————————————————————————————————————————————

function ScaleGizmo() {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const drag = useDragHandlers()
  const state = useRef<{
    id: string
    startScale: Vec3
    axisIndex?: number
    t0?: number
    origin: THREE.Vector3
    startDist?: number
  } | null>(null)

  const beginAxis = (e: ThreeEvent<PointerEvent>, i: number) => {
    const node = sceneDocument.get(studio.get().selectedId)
    if (!node) return
    const origin = new THREE.Vector3(...node.transform.position)
    const t0 = axisParam(e.ray, origin, AXES[i].dir)
    if (t0 === null) return
    state.current = { id: node.id, startScale: [...node.transform.scale], axisIndex: i, t0, origin }
    drag.begin(e, (ev) => {
      const s = state.current
      if (!s || s.axisIndex === undefined || s.t0 === undefined) return
      const t = axisParam(ev.ray, s.origin, AXES[s.axisIndex].dir)
      if (t === null) return
      const step = ev.shiftKey ? SCALE_SNAP_COARSE : SCALE_SNAP
      const next = [...s.startScale] as Vec3
      next[s.axisIndex] = round3(Math.max(0.02, s.startScale[s.axisIndex] + snap(t - s.t0, step)))
      sceneDocument.setScale(s.id, next)
    })
  }

  /** Screen-space distance from the gizmo centre, for uniform scaling. */
  const screenDist = (clientX: number, clientY: number, origin: THREE.Vector3) => {
    const p = origin.clone().project(camera)
    const cx = ((p.x + 1) / 2) * size.width
    const cy = ((1 - p.y) / 2) * size.height
    return Math.hypot(clientX - cx, clientY - cy)
  }

  const beginUniform = (e: ThreeEvent<PointerEvent>) => {
    const node = sceneDocument.get(studio.get().selectedId)
    if (!node) return
    const origin = new THREE.Vector3(...node.transform.position)
    const d0 = screenDist(e.clientX, e.clientY, origin)
    state.current = { id: node.id, startScale: [...node.transform.scale], origin, startDist: d0 }
    drag.begin(e, (ev) => {
      const s = state.current
      if (s?.startDist === undefined) return
      // Delta-based factor (not a ratio): stable even when the drag
      // starts at the exact centre — outward grows, inward shrinks.
      const d = screenDist(ev.clientX, ev.clientY, s.origin)
      const factor = Math.max(0.05, 1 + (d - s.startDist) / 120)
      sceneDocument.setScale(
        s.id,
        s.startScale.map((v) => round3(Math.max(0.02, Math.round((v * factor) / 0.01) * 0.01))) as Vec3,
      )
    })
  }

  return (
    <group>
      {AXES.map((a, i) => (
        <group key={i} rotation={a.arrowRot}>
          <mesh
            geometry={SCALE_STEM}
            material={axisMaterials[i]}
            renderOrder={999}
            onPointerDown={(e) => beginAxis(e, i)}
            onPointerMove={drag.onPointerMove}
            onPointerUp={drag.onPointerUp}
            {...axisHover(i)}
          />
          <mesh
            geometry={SCALE_TIP}
            material={axisMaterials[i]}
            renderOrder={999}
            onPointerDown={(e) => beginAxis(e, i)}
            onPointerMove={drag.onPointerMove}
            onPointerUp={drag.onPointerUp}
            {...axisHover(i)}
          />
        </group>
      ))}
      <mesh
        geometry={SCALE_CENTER}
        material={centerMaterial}
        renderOrder={1000}
        onPointerDown={beginUniform}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        {...centerHover}
      />
    </group>
  )
}

// ————— Root ————————————————————————————————————————————————————————————

const GIZMO_TOOLS = new Set(['move', 'rotate', 'scale'])

const viewScratch = new THREE.Vector3()

export function TransformGizmo() {
  const { enabled, tool, selectedId } = useStudio()
  const groupRef = useRef<THREE.Group>(null)

  // Follow the selected node; keep a constant screen size; dim handles
  // that are degenerate from the current view (axis pointing at the
  // camera, ring seen edge-on) — their drag handlers refuse anyway.
  useFrame(({ camera }) => {
    const group = groupRef.current
    if (!group) return
    const st = studio.get()
    const node = sceneDocument.get(st.selectedId)
    const show = st.enabled && GIZMO_TOOLS.has(st.tool) && !!node
    group.visible = show
    if (!show || !node) return
    group.position.set(...node.transform.position)
    group.scale.setScalar(camera.position.distanceTo(group.position) * SCREEN_SCALE)
    viewScratch.copy(group.position).sub(camera.position).normalize()
    for (let i = 0; i < 3; i++) {
      const align = Math.abs(AXES[i].dir.dot(viewScratch))
      const usable =
        st.tool === 'rotate' ? align > RING_ALIGN_LIMIT : align < AXIS_ALIGN_LIMIT - 0.01
      axisMaterials[i].opacity = usable ? 0.95 : 0.22
    }
  })

  const active = enabled && selectedId !== null
  return (
    <group ref={groupRef} name="studio-gizmo" visible={false} dispose={null}>
      {active && tool === 'move' && <MoveGizmo />}
      {active && tool === 'rotate' && <RotateGizmo />}
      {active && tool === 'scale' && <ScaleGizmo />}
    </group>
  )
}
