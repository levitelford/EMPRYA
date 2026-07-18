import { useMemo } from 'react'
import { createLawnMaterial } from './materials'
import { GROUND_EXTENT } from '../../engine/site'

/**
 * The ground plane: a continuous procedural lawn running to the fogged
 * horizon, with gentle vertex-noise undulation beyond the plot so the
 * horizon reads as landscape rather than a table top. Hard landscaping
 * belongs to the house (podium, steps, gravel apron in scene/house/).
 */

export function Ground() {
  const lawnMaterial = useMemo(createLawnMaterial, [])

  return (
    <mesh rotation-x={-Math.PI / 2} receiveShadow material={lawnMaterial}>
      <planeGeometry args={[GROUND_EXTENT * 2, GROUND_EXTENT * 2, 128, 128]} />
    </mesh>
  )
}
