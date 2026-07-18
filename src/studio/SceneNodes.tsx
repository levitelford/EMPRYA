import { memo, useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { MATERIALS } from '../scene/house/materialRegistry'
import { sceneDocument, useDocumentRevision, type SceneNode } from './document'
import { studio, useStudio } from './store'

/**
 * The document renderer — draws whatever the scene document contains.
 *
 * One mesh per node on a SHARED unit-box geometry (node scale = extents),
 * shared registry materials, per-node shadow flags. Universal selection:
 * while the studio is enabled every node mesh carries pointer handlers;
 * hover/selection visuals are ONE reusable highlight rig (an overlay box
 * and an edge outline repositioned to the active node), so the cost is
 * constant regardless of node count.
 *
 * Rendering discipline:
 * - Editing writes to the document; this renderer reacts. Nothing here
 *   mutates meshes imperatively except the highlight rig and the frozen
 *   shadow map re-bake, both driven by store/document changes.
 * - Highlight materials warm up through the real render path for the
 *   first frames (sub-pixel scale, culling off) — gl.compile() bakes the
 *   wrong cache-key variants (see README) and lazy compilation would
 *   stutter on first selection.
 */

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1)
const UNIT_EDGES = new THREE.EdgesGeometry(UNIT_BOX)

// Studio selection language: neutral hover, restrained blue selection —
// the professional-editor palette (Roblox/Unreal/Figma), distinct from
// the customer configurator's warm accent. The outline is HDR so the
// 1 px line survives ACES at daylight exposure.
const hoverMaterial = new THREE.MeshBasicMaterial({
  color: '#ffffff',
  transparent: true,
  opacity: 0.1,
  depthWrite: false,
})
const selectionFillMaterial = new THREE.MeshBasicMaterial({
  color: '#58a6ff',
  transparent: true,
  opacity: 0.08,
  depthWrite: false,
})
const edgeMaterial = new THREE.LineBasicMaterial()
edgeMaterial.color.setRGB(0.55, 1.5, 2.9)

/** Extra world-space size added around the highlighted node so outlines
 * clear frames/rails that sit proud of the node bounds. */
const HIGHLIGHT_INFLATE = 0.2

const NodeMesh = memo(function NodeMesh({
  node,
  interactive,
}: {
  node: SceneNode
  interactive: boolean
}) {
  const handlers = interactive
    ? {
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation()
          studio.setHovered(node.id)
        },
        onPointerOut: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation()
          if (studio.get().hoveredId === node.id) studio.setHovered(null)
        },
        onClick: (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation()
          // R3F fires click on pointer-up regardless of distance moved —
          // a gizmo drag or camera orbit released over a node must not
          // steal the selection. e.delta = px travelled since pointerdown.
          if (e.delta > 4 || studio.get().dragging) return
          studio.select(node.id)
        },
      }
    : {}
  return (
    <mesh
      name={`node:${node.id}`}
      geometry={UNIT_BOX}
      material={MATERIALS[node.material]}
      position={node.transform.position}
      rotation={node.transform.rotation}
      scale={node.transform.scale}
      castShadow={node.castShadow}
      receiveShadow={node.receiveShadow}
      {...handlers}
    />
  )
})

/** One highlight rig for the whole document: overlay + outline follow the
 * hovered/selected node. */
function HighlightRig() {
  const { enabled, hoveredId, selectedId } = useStudio()
  const revision = useDocumentRevision()
  const hoverRef = useRef<THREE.Mesh>(null)
  const fillRef = useRef<THREE.Mesh>(null)
  const edgeRef = useRef<THREE.LineSegments>(null)
  const warmRef = useRef(3)

  useEffect(() => {
    const place = (
      obj: THREE.Object3D | null,
      node: SceneNode | null,
      extra: number,
    ) => {
      if (!obj) return
      if (!node) {
        obj.visible = false
        return
      }
      obj.visible = true
      obj.position.set(...node.transform.position)
      obj.rotation.set(...node.transform.rotation)
      obj.scale.set(
        node.transform.scale[0] + extra,
        node.transform.scale[1] + extra,
        node.transform.scale[2] + extra,
      )
    }
    const hovered = enabled && hoveredId !== selectedId ? sceneDocument.get(hoveredId) : null
    const selected = enabled ? sceneDocument.get(selectedId) : null
    if (warmRef.current >= 0) return // warm-up owns visibility this frame
    place(hoverRef.current, hovered, HIGHLIGHT_INFLATE)
    place(fillRef.current, selected, HIGHLIGHT_INFLATE)
    place(edgeRef.current, selected, HIGHLIGHT_INFLATE + 0.04)
  }, [enabled, hoveredId, selectedId, revision])

  // Shader warm-up through the real render path (see module docstring).
  useFrame(() => {
    if (warmRef.current < 0) return
    const objs = [hoverRef.current, fillRef.current, edgeRef.current]
    if (warmRef.current > 0) {
      for (const o of objs) {
        if (o) {
          o.visible = true
          o.scale.setScalar(1e-4)
        }
      }
    } else {
      for (const o of objs) if (o) o.visible = false
    }
    warmRef.current--
  })

  return (
    <group>
      <mesh ref={hoverRef} geometry={UNIT_BOX} material={hoverMaterial} visible={false} frustumCulled={false} />
      <mesh ref={fillRef} geometry={UNIT_BOX} material={selectionFillMaterial} visible={false} frustumCulled={false} />
      <lineSegments ref={edgeRef} geometry={UNIT_EDGES} material={edgeMaterial} visible={false} frustumCulled={false} />
    </group>
  )
}

/** Re-bakes the frozen shadow map when the document changes (a node was
 * moved/added/removed) — a few frames, then idle again. */
function ShadowInvalidator() {
  const gl = useThree((s) => s.gl)
  const settle = useRef(0)
  useFrame(() => {
    if (sceneDocument.shadowsDirty) {
      sceneDocument.shadowsDirty = false
      settle.current = 3
    }
    if (settle.current > 0) {
      settle.current--
      gl.shadowMap.needsUpdate = true
    }
  })
  return null
}

/** Crosshair cursor while the studio is active. */
export function StudioCursor() {
  const gl = useThree((s) => s.gl)
  const { enabled, hoveredId, dragging } = useStudio()
  useEffect(() => {
    gl.domElement.style.cursor = !enabled
      ? ''
      : dragging
        ? 'grabbing'
        : hoveredId
          ? 'pointer'
          : 'crosshair'
    return () => {
      gl.domElement.style.cursor = ''
    }
  }, [enabled, hoveredId, dragging, gl])
  return null
}

export function SceneNodes() {
  useDocumentRevision()
  const { enabled } = useStudio()
  const nodes = sceneDocument.list()
  return (
    <group name="scene-nodes">
      {nodes.map((n) => (
        <NodeMesh key={n.id} node={n} interactive={enabled} />
      ))}
      <HighlightRig />
      <ShadowInvalidator />
    </group>
  )
}
