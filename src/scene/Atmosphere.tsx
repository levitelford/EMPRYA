import { useMemo } from 'react'
import { createSkyMaterial } from './skyShader'
import { channels } from '../configurator/daylight'

/**
 * The visible backdrop: procedural sky dome + aerial-perspective fog.
 *
 * Both are channel-driven — the dome's material shares the daylight
 * engine's uniform objects, and the fog instance is retuned per-frame by
 * the DaylightRig (colour = sky horizon, so the ground always dissolves
 * seamlessly into the sky). The IBL counterpart of this sky lives inside
 * the rig and re-captures only while the light is changing.
 */

export function Atmosphere() {
  const material = useMemo(() => createSkyMaterial('background'), [])
  return (
    <>
      <mesh material={material} frustumCulled={false}>
        <sphereGeometry args={[620, 48, 24]} />
      </mesh>
      <fog
        attach="fog"
        args={[channels.fogColor, channels.fogNear.value, channels.fogFar.value]}
      />
    </>
  )
}
