import type * as THREE from 'three'
import {
  createStoneMaterial,
  createSlatWoodMaterial,
  createSoffitMaterial,
  createDarkWoodMaterial,
  createFrameMaterial,
  createBronzeMaterial,
  createSlabMaterial,
  createRoofMaterial,
  createInteriorMaterial,
  createGlassMaterial,
  createWaterMaterial,
  createGravelMaterial,
} from './materials'

/**
 * The material registry — single instances of every architectural
 * material, shared by ALL consumers: the scene-graph node renderer, the
 * bespoke systems (fins, pool, tree), and the studio's catalog.
 *
 * This registry is what keeps the studio compatible with the finish
 * engine: document nodes reference materials by ID, the IDs resolve to
 * these singletons, and the singletons hold the finish channels as
 * uniforms — so a node placed from the object library morphs with the
 * configurator exactly like the built house does, and no assignment can
 * ever create a new shader program.
 */

export type MaterialId =
  | 'travertine'
  | 'slatWood'
  | 'soffit'
  | 'darkWood'
  | 'alu'
  | 'bronze'
  | 'concrete'
  | 'roof'
  | 'interior'
  | 'glass'
  | 'water'
  | 'gravel'

export const MATERIALS: Record<MaterialId, THREE.Material> = {
  travertine: createStoneMaterial(),
  slatWood: createSlatWoodMaterial(),
  soffit: createSoffitMaterial(),
  darkWood: createDarkWoodMaterial(),
  alu: createFrameMaterial(),
  bronze: createBronzeMaterial(),
  concrete: createSlabMaterial(),
  roof: createRoofMaterial(),
  interior: createInteriorMaterial(),
  glass: createGlassMaterial(),
  water: createWaterMaterial(),
  gravel: createGravelMaterial(),
}

export const MATERIAL_LABELS: Record<MaterialId, string> = {
  travertine: 'Stone',
  slatWood: 'Timber · Screen',
  soffit: 'Timber · Soffit',
  darkWood: 'Timber · Dark',
  alu: 'Frame Aluminium',
  bronze: 'Bronze',
  concrete: 'White Render',
  roof: 'Roof',
  interior: 'Interior Dark',
  glass: 'Glazing',
  water: 'Water',
  gravel: 'Gravel',
}
