import { Canvas } from '@react-three/fiber'
import { PerformanceMonitor } from '@react-three/drei'
import { ArchitecturalCamera } from './camera/ArchitecturalCamera'
import { Atmosphere } from './scene/Atmosphere'
import { DaylightRig } from './scene/DaylightRig'
import { Ground } from './scene/ground/Ground'
import { House } from './scene/house/House'
import { HouseLighting } from './scene/house/HouseLighting'
import { Effects } from './post/Effects'
import { ConfiguratorUI } from './ui/ConfiguratorUI'
import { quality } from './engine/quality'
import { resolution } from './engine/resolution'
import { useDebugConfig } from './engine/debug-flags'
import { RenderDiagnostics } from './engine/diagnostics'
import { AutoDiagnostics } from './engine/autodiag'
import { MetricsProbe } from './engine/metrics'
import { StudioCursor } from './studio/SceneNodes'
import { TransformGizmo } from './studio/TransformGizmo'
import { studioPointerMissed } from './studio/store'

/**
 * EMPRYA visualisation engine — stage 1: the rendering pipeline.
 *
 * Renderer contract:
 * - `flat`: the WebGL renderer performs no tone mapping. The scene is lit
 *   and rendered in linear, scene-referred HDR; ACES Filmic is applied once
 *   in the post chain (see post/Effects.tsx). Output colour space is sRGB.
 * - `antialias: false` on the context — geometric AA is done with MSAA on
 *   the composer's HalfFloat target, where it belongs in an HDR pipeline.
 * - Shadows are three r182's built-in Vogel-disk PCF (hardware depth
 *   compare) with the penumbra width set via the light's shadow.radius.
 *   Do NOT reintroduce drei <SoftShadows/> — its PCSS chunk patch targets
 *   pre-r18x shader internals and generates GLSL that fails to compile
 *   against this three version.
 * - The shadow map and IBL are frozen while idle; the DaylightRig marks
 *   them dirty only while a time-of-day transition is running.
 * - Adaptive resolution: the PerformanceMonitor *requests* a DPR; the
 *   ResolutionGovernor in the post chain applies it inside the frame loop.
 *   Never route DPR through React state / the Canvas prop — R3F applies
 *   that outside the rAF, and the cleared canvas buffer can be presented
 *   as a single-frame black flash (see engine/resolution.ts).
 */

/** Stable identity — an inline object would be re-applied to the camera on
 * every re-render (e.g. when PerformanceMonitor changes dpr), teleporting it
 * out from under the controls. */
const CAMERA_CONFIG = {
  fov: 32,
  near: 0.5,
  far: 900,
  position: [36, 11, 40] as [number, number, number],
}

const GL_CONFIG = {
  antialias: false,
  stencil: false,
  powerPreference: 'high-performance' as const,
}

/** Dev-only introspection handle (renderer stats, scene graph) for tuning. */
function exposeDebugHandle(state: { gl: unknown; scene: unknown; camera: unknown }) {
  if (import.meta.env.DEV) {
    ;(window as unknown as Record<string, unknown>).__EP_STATE = state
  }
}

export function App() {
  const cfg = useDebugConfig()

  return (
    <>
    <Canvas
      flat
      shadows
      dpr={resolution.initial}
      camera={CAMERA_CONFIG}
      gl={GL_CONFIG}
      onCreated={exposeDebugHandle}
      onPointerMissed={studioPointerMissed}
    >
      <PerformanceMonitor
        onIncline={() => resolution.request(quality.maxDpr)}
        onDecline={() => resolution.request(quality.maxDpr - 0.75)}
      />
      {cfg.diag && <RenderDiagnostics />}
      {cfg.autodiag && <AutoDiagnostics />}

      <Atmosphere />
      <DaylightRig />
      <ArchitecturalCamera />

      <Ground />
      <House />
      <HouseLighting />

      <Effects />
      <MetricsProbe />
      <StudioCursor />
      <TransformGizmo />
    </Canvas>
    <ConfiguratorUI />
    </>
  )
}
