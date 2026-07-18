import type { MaterialId } from '../scene/house/materialRegistry'
import type { SceneNode } from './document'
import { sceneDocument } from './document'

/**
 * The object library — placeable templates. Each entry stamps a new
 * document node with a default size and material; because materials
 * resolve through the shared registry, everything placed from here
 * participates in the finish engine (stone switches species, frames
 * recolour) with zero extra cost.
 *
 * Placement today is click-to-add at a staging spot in front of the
 * house, pre-selected with the Move tool armed — drag it where it
 * belongs. True drag-and-drop placement builds on the same addNode()
 * call.
 */

export interface CatalogEntry {
  id: string
  label: string
  material: MaterialId
  /** Default extents, metres. */
  size: [number, number, number]
  castShadow?: boolean
  receiveShadow?: boolean
}

export const CATALOG: CatalogEntry[] = [
  { id: 'stone-wall', label: 'Stone Wall', material: 'travertine', size: [3.0, 3.3, 0.3] },
  { id: 'render-wall', label: 'Render Wall', material: 'concrete', size: [3.0, 3.3, 0.3] },
  { id: 'glass-panel', label: 'Glass Panel', material: 'glass', size: [3.0, 3.3, 0.06], castShadow: false, receiveShadow: false },
  { id: 'frame-profile', label: 'Frame Profile', material: 'alu', size: [0.05, 3.3, 0.1] },
  { id: 'floor-slab', label: 'Floor Slab', material: 'concrete', size: [4.2, 0.18, 4.2] },
  { id: 'timber-panel', label: 'Timber Panel', material: 'darkWood', size: [1.5, 3.0, 0.06] },
  { id: 'stone-pier', label: 'Stone Pier', material: 'travertine', size: [1.8, 4.5, 1.86] },
  { id: 'timber-soffit', label: 'Timber Soffit', material: 'soffit', size: [4.2, 0.06, 4.2] },
]

/** Where new objects appear: on the forecourt, south of the podium. */
const STAGING: [number, number] = [0, 9.9]

let placeCounter = 1

export function placeFromCatalog(entry: CatalogEntry): SceneNode {
  const [w, h, d] = entry.size
  return sceneDocument.addNode({
    name: `${entry.label} ${placeCounter}`,
    id: `${entry.id}-${placeCounter++}`,
    category: 'Added',
    type: 'box',
    material: entry.material,
    castShadow: entry.castShadow ?? true,
    receiveShadow: entry.receiveShadow ?? true,
    transform: {
      position: [STAGING[0], h / 2, STAGING[1]],
      rotation: [0, 0, 0],
      scale: [w, h, d],
    },
    metadata: { library: entry.id },
  })
}
