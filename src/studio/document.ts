import { useSyncExternalStore } from 'react'
import type { MaterialId } from '../scene/house/materialRegistry'

/**
 * The scene document — the house as DATA.
 *
 * Every editable architectural element is a SceneNode: a serializable
 * record with a shared transform (position/rotation/scale), a material
 * reference, and free-form metadata. The renderer (SceneNodes.tsx) draws
 * whatever this document contains; the studio edits the document; nothing
 * edits meshes directly. That one-way flow is what makes drag editing,
 * snapping, serialization and an object library all the same operation:
 * a document mutation.
 *
 * Node `type` names a renderer. 'box' is the only type today (a unit cube
 * scaled by `transform.scale` = extents in metres); behavioural systems
 * (screen fins, pool, tree) become node types with their own renderers in
 * a later pass, at which point they join the document too.
 *
 * Editing API notes:
 * - updateNode() replaces the node object immutably — per-node React.memo
 *   means only the touched node re-renders.
 * - Every mutation bumps `revision` and sets `shadowsDirty`; the renderer
 *   re-bakes the frozen shadow map when it sees it (see SceneNodes).
 * - The initial document is kept pristine for revert().
 */

export interface NodeTransform {
  /** World-space centre, metres. */
  position: [number, number, number]
  /** Euler XYZ, radians. */
  rotation: [number, number, number]
  /** Extents per axis, metres (unit-geometry scale). */
  scale: [number, number, number]
}

export interface SceneNode {
  id: string
  name: string
  /** Outliner grouping. */
  category: string
  /** Renderer id — only 'box' exists today. */
  type: 'box'
  material: MaterialId
  castShadow: boolean
  receiveShadow: boolean
  transform: NodeTransform
  metadata: Record<string, string | number | boolean>
}

export interface SceneDocumentData {
  version: 1
  name: string
  nodes: SceneNode[]
}

const DOC_VERSION = 1

let nodes: SceneNode[] = []
let index = new Map<string, SceneNode>()
let pristine: SceneNode[] = []
let docName = 'Untitled'
let revision = 0
let idCounter = 1

const listeners = new Set<() => void>()

function reindex() {
  index = new Map(nodes.map((n) => [n.id, n]))
}

function emit() {
  revision++
  sceneDocument.shadowsDirty = true
  for (const l of listeners) l()
}

export const sceneDocument = {
  /** Consumed (and cleared) by the renderer to re-bake frozen shadows. */
  shadowsDirty: false,

  /** Install the built-in document. Idempotent; keeps a pristine copy. */
  init(name: string, initial: SceneNode[]): void {
    if (pristine.length > 0) return
    docName = name
    pristine = initial
    nodes = [...initial]
    reindex()
    revision++
  },

  get revision(): number {
    return revision
  },
  get name(): string {
    return docName
  },
  list(): SceneNode[] {
    return nodes
  },
  get(id: string | null): SceneNode | null {
    return id === null ? null : (index.get(id) ?? null)
  },
  categories(): string[] {
    const seen: string[] = []
    for (const n of nodes) if (!seen.includes(n.category)) seen.push(n.category)
    return seen
  },

  updateNode(id: string, patch: Partial<Omit<SceneNode, 'id'>>): void {
    const current = index.get(id)
    if (!current) return
    const next: SceneNode = {
      ...current,
      ...patch,
      transform: patch.transform ?? current.transform,
      metadata: patch.metadata ?? current.metadata,
    }
    nodes = nodes.map((n) => (n.id === id ? next : n))
    reindex()
    emit()
  },

  /** Conveniences for the gizmos/panel: replace one transform channel. */
  setPosition(id: string, position: [number, number, number]): void {
    const current = index.get(id)
    if (!current) return
    this.updateNode(id, { transform: { ...current.transform, position } })
  },
  setRotation(id: string, rotation: [number, number, number]): void {
    const current = index.get(id)
    if (!current) return
    this.updateNode(id, { transform: { ...current.transform, rotation } })
  },
  setScale(id: string, scale: [number, number, number]): void {
    const current = index.get(id)
    if (!current) return
    const safe = scale.map((v) => Math.max(0.02, v)) as [number, number, number]
    this.updateNode(id, { transform: { ...current.transform, scale: safe } })
  },

  addNode(node: Omit<SceneNode, 'id'> & { id?: string }): SceneNode {
    let id = node.id ?? ''
    if (!id || index.has(id)) {
      do id = `node-${idCounter++}`
      while (index.has(id))
    }
    const complete: SceneNode = { ...node, id }
    nodes = [...nodes, complete]
    reindex()
    emit()
    return complete
  },

  removeNode(id: string): void {
    if (!index.has(id)) return
    nodes = nodes.filter((n) => n.id !== id)
    reindex()
    emit()
  },

  serialize(): string {
    const data: SceneDocumentData = { version: DOC_VERSION, name: docName, nodes }
    return JSON.stringify(data, null, 2)
  },

  /** Load a serialized document. Throws on shape mismatch. */
  load(json: string): void {
    const data = JSON.parse(json) as SceneDocumentData
    if (data.version !== DOC_VERSION || !Array.isArray(data.nodes)) {
      throw new Error('Unsupported document format')
    }
    for (const n of data.nodes) {
      if (!n.id || !n.transform?.position || !n.material) {
        throw new Error(`Malformed node: ${JSON.stringify(n).slice(0, 80)}`)
      }
    }
    docName = data.name || 'Imported'
    nodes = data.nodes
    reindex()
    emit()
  },

  /** Restore the built-in document. */
  revert(): void {
    nodes = [...pristine]
    reindex()
    emit()
  },

  subscribe(l: () => void): () => void {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

export function useDocumentRevision(): number {
  return useSyncExternalStore(
    sceneDocument.subscribe,
    () => revision,
    () => revision,
  )
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__EP_DOC = sceneDocument
}
