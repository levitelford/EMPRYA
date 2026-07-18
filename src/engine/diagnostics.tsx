import { useEffect } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { getDebugConfig, describeConfig } from './debug-flags'
import { HOUSE, HOUSE_CENTER } from './site'

/**
 * Render-pipeline diagnostics. Dev-only, enabled with `?diag=1` (implied by
 * `?autodiag=1`).
 *
 * Beyond plain black-frame counting, every frame and every event is tagged
 * by camera relationship to the placeholder building:
 *
 *   near — camera within NEAR_THRESHOLD of the cube's AABB
 *   down — camera looking near-straight down
 *   far  — everything else
 *
 * plus an explicit check for the camera near-plane intersecting the cube.
 * This turns "the flicker seems distance-dependent" into a measured
 * distribution: events/1k frames per bucket, per pipeline configuration.
 *
 * The auto-driver (`?drive=1`) flies a fixed 16 s choreography — far orbit,
 * close sweep hugging the cube, straight-down pass, low close pass — so
 * every configuration in an autodiag run is exposed to the exact conditions
 * reported to trigger the artifact.
 */

const PATCHED = Symbol('ep-diag-patched')

const CUBE_MIN = new THREE.Vector3(HOUSE.minX, HOUSE.minY, HOUSE.minZ)
const CUBE_MAX = new THREE.Vector3(HOUSE.maxX, HOUSE.maxY, HOUSE.maxZ)
const CUBE_CENTER = new THREE.Vector3(HOUSE_CENTER.x, HOUSE_CENTER.y, HOUSE_CENTER.z)

/** Camera counts as "near" the house within this distance of its AABB (m). */
const NEAR_THRESHOLD = 4.5

export type DistanceBucket = 'near' | 'down' | 'far'

export interface BucketCounts {
  frames: number
  full: number
  partial: number
}

export const diagCounters = {
  resizes: 0,
  fullBlack: 0,
  partialBlack: 0,
  lastEventMs: 0,
  frames: 0,
  /** Frames where the camera near-plane region intersects the cube AABB. */
  insideCubeFrames: 0,
  buckets: {
    near: { frames: 0, full: 0, partial: 0 } as BucketCounts,
    down: { frames: 0, full: 0, partial: 0 } as BucketCounts,
    far: { frames: 0, full: 0, partial: 0 } as BucketCounts,
  },
}

export function snapshotCounters() {
  return JSON.parse(JSON.stringify(diagCounters)) as typeof diagCounters
}

let overlayEl: HTMLDivElement | null = null
let statusLine = ''
let lastDpr = 0
let lastDist = 0
let lastBucket: DistanceBucket = 'far'

/** Extra line shown in the overlay (used by autodiag for progress/verdict). */
export function setOverlayStatus(text: string): void {
  statusLine = text
  if (overlayEl) updateOverlay(lastDpr)
}

function updateOverlay(dpr: number) {
  lastDpr = dpr
  if (!overlayEl) return
  overlayEl.textContent =
    `EP diag [${describeConfig(getDebugConfig())}]  ` +
    `dpr ${dpr.toFixed(2)}  resizes ${diagCounters.resizes}  ` +
    `black full ${diagCounters.fullBlack} / partial ${diagCounters.partialBlack}  ` +
    `dist ${lastDist.toFixed(1)}m [${lastBucket}]` +
    (diagCounters.insideCubeFrames > 0
      ? `  INSIDE-CUBE frames ${diagCounters.insideCubeFrames}`
      : '') +
    (statusLine ? `\n${statusLine}` : '')
}

function logEvent(message: string) {
  const total = diagCounters.fullBlack + diagCounters.partialBlack
  if (total <= 20 || total % 10 === 0) {
    // eslint-disable-next-line no-console
    console.warn(`[EP-DIAG] ${message} @ ${performance.now().toFixed(1)}ms`)
  }
}

const tmp = new THREE.Vector3()
const viewDir = new THREE.Vector3()

/** Distance from a point to the cube AABB (0 when inside). */
function distanceToCube(p: THREE.Vector3): number {
  tmp.set(
    Math.max(CUBE_MIN.x - p.x, 0, p.x - CUBE_MAX.x),
    Math.max(CUBE_MIN.y - p.y, 0, p.y - CUBE_MAX.y),
    Math.max(CUBE_MIN.z - p.z, 0, p.z - CUBE_MAX.z),
  )
  return tmp.length()
}

/** Deterministic 16 s camera choreography reproducing the reported
 *  trigger conditions. Frame-count driven (u in [0,1) at 60 fps-equivalent)
 *  so runs are identical regardless of wall-clock frame pacing. */
function drivePose(frame: number, out: THREE.Vector3): void {
  const u = ((frame / 60) % 16) / 16
  if (u < 0.28) {
    // far orbit
    const a = (u / 0.28) * Math.PI * 2
    out.set(
      CUBE_CENTER.x + Math.cos(a) * 36,
      10,
      CUBE_CENTER.z + Math.sin(a) * 36,
    )
  } else if (u < 0.56) {
    // close sweep around the house envelope
    const v = (u - 0.28) / 0.28
    const a = Math.PI * 0.5 + v * Math.PI * 1.6
    out.set(
      CUBE_CENTER.x + Math.cos(a) * 19,
      3.0 + Math.sin(v * Math.PI * 3) * 1.6,
      CUBE_CENTER.z + Math.sin(a) * 19,
    )
  } else if (u < 0.74) {
    // straight-down pass
    const v = (u - 0.56) / 0.18
    out.set(
      CUBE_CENTER.x + Math.cos(v * Math.PI * 2) * 2.0,
      30,
      CUBE_CENTER.z + Math.sin(v * Math.PI * 2) * 2.0,
    )
  } else if (u < 0.92) {
    // low, close pass
    const v = (u - 0.74) / 0.18
    const a = -Math.PI * 0.3 + v * Math.PI
    out.set(
      CUBE_CENTER.x + Math.cos(a) * 20.5,
      1.7,
      CUBE_CENTER.z + Math.sin(a) * 20.5,
    )
  } else {
    // facade graze: slide along the south face inside the envelope AABB —
    // exercises the near-plane-versus-geometry regime
    const v = (u - 0.92) / 0.08
    out.set(
      CUBE_CENTER.x + (v - 0.5) * 14,
      2.2,
      HOUSE.maxZ - 1.0,
    )
  }
}

const drivePos = new THREE.Vector3()
let driveFrame = 0
let scanBuffer: Uint8Array | null = null

/** First few black frames get captured as PNG data-URLs for visual
 *  inspection of the artifact's shape (tile-block vs splotch vs full). */
const shots: Array<{ config: string; dist: number; bucket: string; dataUrl: string }> = []
const MAX_SHOTS = 4

export function RenderDiagnostics() {
  const gl = useThree((s) => s.gl)

  // Resize spy + overlay lifecycle.
  useEffect(() => {
    const target = gl as unknown as Record<PropertyKey, unknown>
    if (!target[PATCHED]) {
      target[PATCHED] = true
      const origSetPixelRatio = gl.setPixelRatio.bind(gl)
      const origSetSize = gl.setSize.bind(gl)
      gl.setPixelRatio = (value: number) => {
        diagCounters.resizes++
        logEvent(`setPixelRatio(${value})`)
        origSetPixelRatio(value)
      }
      gl.setSize = (w: number, h: number, updateStyle?: boolean) => {
        diagCounters.resizes++
        logEvent(`setSize(${w}x${h})`)
        origSetSize(w, h, updateStyle)
      }
    }

    if (!overlayEl) {
      overlayEl = document.createElement('div')
      overlayEl.style.cssText =
        'position:fixed;top:8px;left:8px;z-index:9999;padding:6px 10px;' +
        'font:12px/1.4 ui-monospace,monospace;color:#9f9;background:rgba(0,0,0,0.72);' +
        'border-radius:6px;pointer-events:none;white-space:pre'
      document.body.appendChild(overlayEl)
    }
    updateOverlay(gl.getPixelRatio())

    // Identify the actual GPU path (hardware Metal vs SwiftShader software
    // rasterizer) — essential when interpreting headless runs.
    try {
      const ctx = gl.getContext()
      const info = ctx.getExtension('WEBGL_debug_renderer_info')
      const renderer = info
        ? (ctx.getParameter(info.UNMASKED_RENDERER_WEBGL) as string)
        : 'unavailable'
      ;(window as unknown as Record<string, unknown>).__EP_GPU = renderer
      // eslint-disable-next-line no-console
      console.warn(`[EP-DIAG] GPU: ${renderer}`)
    } catch {
      /* renderer id unavailable — non-fatal */
    }
    ;(window as unknown as Record<string, unknown>).__EP_SHOTS = shots

    return () => {
      overlayEl?.remove()
      overlayEl = null
    }
  }, [gl])

  // Camera driver — flies the fixed choreography (before controls update).
  useFrame(() => {
    if (!getDebugConfig().drive) return
    const controls = (window as unknown as Record<string, unknown>).__EP_CONTROLS as
      | {
          setLookAt: (
            px: number, py: number, pz: number,
            tx: number, ty: number, tz: number,
            transition: boolean,
          ) => void
        }
      | undefined
    if (!controls) return
    driveFrame++
    drivePose(driveFrame, drivePos)
    controls.setLookAt(
      drivePos.x, drivePos.y, drivePos.z,
      CUBE_CENTER.x, CUBE_CENTER.y, CUBE_CENTER.z,
      false,
    )
  }, -1)

  // Black-frame detector — runs after every render of the frame.
  useFrame((state) => {
    const ctx = gl.getContext() as WebGL2RenderingContext
    const w = ctx.drawingBufferWidth
    const h = ctx.drawingBufferHeight
    if (w === 0 || h === 0) return

    // Camera↔cube relationship for this frame.
    const camera = state.camera
    const dist = distanceToCube(camera.position)
    camera.getWorldDirection(viewDir)
    const bucket: DistanceBucket =
      dist < NEAR_THRESHOLD ? 'near' : viewDir.y < -0.92 ? 'down' : 'far'
    lastDist = dist
    lastBucket = bucket
    if (dist <= camera.near) diagCounters.insideCubeFrames++

    diagCounters.frames++
    diagCounters.buckets[bucket].frames++

    const px = new Uint8Array(4)
    let black = 0
    const total = 9
    for (let ix = 0; ix < 3; ix++) {
      for (let iy = 0; iy < 3; iy++) {
        const x = Math.floor(((ix + 0.5) / 3) * w)
        const y = Math.floor(((iy + 0.5) / 3) * h)
        ctx.readPixels(x, y, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px)
        if (px[0] < 6 && px[1] < 6 && px[2] < 6) black++
      }
    }
    if (black > 0) {
      diagCounters.lastEventMs = performance.now()
      if (black === total) {
        diagCounters.fullBlack++
        diagCounters.buckets[bucket].full++
        logEvent(`FULL black frame (${black}/${total}) dist=${dist.toFixed(1)}m [${bucket}]`)
      } else {
        diagCounters.partialBlack++
        diagCounters.buckets[bucket].partial++
        logEvent(`PARTIAL black frame (${black}/${total}) dist=${dist.toFixed(1)}m [${bucket}]`)
      }
      // Capture the first few offending frames as PNGs — same-task read of
      // the freshly drawn buffer is valid without preserveDrawingBuffer.
      if (shots.length < MAX_SHOTS) {
        try {
          shots.push({
            config: describeConfig(getDebugConfig()),
            dist: Math.round(dist * 10) / 10,
            bucket,
            dataUrl: gl.domElement.toDataURL('image/png'),
          })
        } catch {
          /* capture is best-effort */
        }
      }
    }
    // NaN visualization mode: scan the full framebuffer for the magenta
    // marker every few frames and report exact poison coordinates.
    if (getDebugConfig().nanViz && diagCounters.frames % 6 === 0) {
      const size = w * h * 4
      if (!scanBuffer || scanBuffer.length !== size) scanBuffer = new Uint8Array(size)
      ctx.readPixels(0, 0, w, h, ctx.RGBA, ctx.UNSIGNED_BYTE, scanBuffer)
      let found = -1
      let count = 0
      for (let i = 0; i < size; i += 16) {
        // bright magenta after ACES: strong R and B, low G
        if (scanBuffer[i] > 140 && scanBuffer[i + 2] > 140 && scanBuffer[i + 1] < 60) {
          if (found < 0) found = i
          count++
        }
      }
      if (found >= 0) {
        const pixelIndex = found / 4
        const x = pixelIndex % w
        const y = h - 1 - Math.floor(pixelIndex / w)
        logEvent(
          `NANVIZ poison ~${count * 4}px, first at (${x},${y}) of ${w}x${h}, ` +
            `dist=${dist.toFixed(1)}m [${bucket}]`,
        )
        if (shots.length < MAX_SHOTS) {
          try {
            shots.push({
              config: `nanviz first(${x},${y}) count~${count * 4}`,
              dist: Math.round(dist * 10) / 10,
              bucket,
              dataUrl: gl.domElement.toDataURL('image/png'),
            })
          } catch {
            /* best-effort */
          }
        }
      }
    }

    if (diagCounters.frames % 30 === 0 || black > 0) updateOverlay(gl.getPixelRatio())
  }, 10)

  return null
}
