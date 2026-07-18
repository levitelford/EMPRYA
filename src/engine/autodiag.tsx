import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  type DebugConfig,
  initialConfig,
  setDebugConfig,
} from './debug-flags'
import {
  diagCounters,
  snapshotCounters,
  setOverlayStatus,
} from './diagnostics'

/**
 * Automated pipeline bisection (`?autodiag=1`).
 *
 * Cycles the live scene through isolation configurations — no reloads, no
 * manual URL juggling — while the camera flies a fixed choreography (far
 * orbit → close sweep hugging the cube → straight-down pass → low close
 * pass) and the black-frame detector counts artifacts per camera-distance
 * bucket. Each stage discards a warm-up window (shader recompiles, render
 * target reallocation) before measuring, so stage transitions can't pollute
 * the numbers.
 *
 * Stage order answers, in order: is it the post pipeline at all (post=off is
 * a plain renderer.render(scene, camera)); is it N8AO; is it MSAA; is it the
 * resolution governor; is it bloom; is it PCSS.
 *
 * Results (including near/down/far event distributions) are persisted to
 * localStorage `EP_AUTODIAG` *after every stage*, so even an interrupted run
 * yields evidence. Frame counting is render-driven — hiding the tab pauses
 * the run instead of corrupting it.
 */

interface Stage {
  name: string
  patch: Partial<DebugConfig>
}

const ALL_STAGES: Stage[] = [
  { name: 'baseline', patch: {} },
  // Positive control: with the scrub stages removed, the artifact must
  // come back (bloom-coupled full-frame black).
  { name: 'sanitize=off', patch: { sanitizeOff: true } },
  // Only the isolated pre-bloom scrub, no post scrub — discriminates
  // whether the poison arises inside the bloom pass from clean inputs.
  { name: 'prescrub-only', patch: { sanitizePostOff: true } },
  { name: 'post=off', patch: { postOff: true } },
  { name: 'ao=off', patch: { aoOff: true } },
  { name: 'msaa=0', patch: { msaaOverride: 0 } },
  { name: 'bloom=off', patch: { bloomOff: true } },
]

const urlParams = new URLSearchParams(
  typeof window !== 'undefined' ? window.location.search : '',
)

/** `?stages=baseline,sanitize=off` narrows the run; `?frames=N` lengthens
 *  each measurement window for soak-level confidence. */
const stageFilter = urlParams.get('stages')
const STAGES: Stage[] = stageFilter
  ? ALL_STAGES.filter((s) => stageFilter.split(',').includes(s.name))
  : ALL_STAGES

/** Frames ignored after each configuration switch. */
const WARMUP_FRAMES = 120
/** Frames measured per stage (~8 s at 60 fps — one full drive loop is 16 s,
 *  so each stage sees at least half of every choreography segment; the
 *  drive clock keeps running across stages, covering the rest). */
const MEASURE_FRAMES = Math.max(120, Number(urlParams.get('frames') ?? 480))

interface BucketResult {
  frames: number
  events: number
  ratePerK: number
}

interface StageResult {
  stage: string
  frames: number
  fullBlack: number
  partialBlack: number
  ratePerK: number
  resizes: number
  insideCubeFrames: number
  near: BucketResult
  down: BucketResult
  far: BucketResult
}

function bucketDelta(
  after: ReturnType<typeof snapshotCounters>,
  before: ReturnType<typeof snapshotCounters>,
  key: 'near' | 'down' | 'far',
): BucketResult {
  const frames = after.buckets[key].frames - before.buckets[key].frames
  const events =
    after.buckets[key].full - before.buckets[key].full +
    after.buckets[key].partial - before.buckets[key].partial
  return {
    frames,
    events,
    ratePerK: frames > 0 ? Math.round((events / frames) * 10000) / 10 : 0,
  }
}

function persist(payload: unknown): void {
  try {
    localStorage.setItem('EP_AUTODIAG', JSON.stringify(payload))
  } catch {
    /* storage unavailable — window/console still carry the result */
  }
}

function verdictFor(results: StageResult[]): string {
  // Verdicts key on FULL-frame blackouts only: that is the proven artifact
  // signature. Partial probe hits are unreliable in scenes containing
  // legitimately near-black content (dark glazing, shaded interiors) — the
  // stage-2 house triggers them constantly on healthy frames.
  const baseline = results[0]
  const isolations = results.slice(1)
  if (baseline.fullBlack === 0) {
    return (
      `Baseline drew 0 FULL black frames (${baseline.partialBlack} partial ` +
      'probe hits, expected on dark content). Pipeline clean; if flicker is ' +
      'visible to the eye, corruption happens at presentation time.'
    )
  }
  const clean = isolations.filter((r) => r.fullBlack === 0)
  let verdict =
    clean.length > 0
      ? `ELIMINATED by: ${clean.map((r) => r.stage).join(', ')}`
      : 'No stage fully eliminated the artifact.'
  // Distance correlation from the baseline stage.
  if (baseline.near.frames > 0 && baseline.far.frames > 0) {
    verdict +=
      ` | baseline distance profile: near ${baseline.near.ratePerK}/1k, ` +
      `down ${baseline.down.ratePerK}/1k, far ${baseline.far.ratePerK}/1k`
  }
  return verdict
}

export function AutoDiagnostics() {
  const state = useRef({
    stageIndex: 0,
    phase: 'warmup' as 'warmup' | 'measure' | 'done',
    phaseFrames: 0,
    startSnapshot: null as ReturnType<typeof snapshotCounters> | null,
    results: [] as StageResult[],
    applied: false,
  })

  useFrame(() => {
    const s = state.current
    if (s.phase === 'done') return

    if (!s.applied) {
      // Reset to the URL-loaded config so stage patches never stack.
      setDebugConfig({ ...initialConfig, ...STAGES[s.stageIndex].patch })
      s.applied = true
      s.phaseFrames = 0
      return
    }

    s.phaseFrames++
    const stage = STAGES[s.stageIndex]

    if (s.phase === 'warmup') {
      setOverlayStatus(
        `AUTODIAG ${s.stageIndex + 1}/${STAGES.length} [${stage.name}] warm-up ${s.phaseFrames}/${WARMUP_FRAMES}`,
      )
      if (s.phaseFrames >= WARMUP_FRAMES) {
        s.phase = 'measure'
        s.phaseFrames = 0
        s.startSnapshot = snapshotCounters()
      }
      return
    }

    // measure
    const before = s.startSnapshot!
    const eventsSoFar =
      diagCounters.fullBlack - before.fullBlack +
      diagCounters.partialBlack - before.partialBlack
    setOverlayStatus(
      `AUTODIAG ${s.stageIndex + 1}/${STAGES.length} [${stage.name}] ` +
        `${s.phaseFrames}/${MEASURE_FRAMES} frames, events ${eventsSoFar}`,
    )
    if (s.phaseFrames < MEASURE_FRAMES) return

    const after = snapshotCounters()
    const full = after.fullBlack - before.fullBlack
    const partial = after.partialBlack - before.partialBlack
    s.results.push({
      stage: stage.name,
      frames: MEASURE_FRAMES,
      fullBlack: full,
      partialBlack: partial,
      ratePerK: Math.round(((full + partial) / MEASURE_FRAMES) * 10000) / 10,
      resizes: after.resizes - before.resizes,
      insideCubeFrames: after.insideCubeFrames - before.insideCubeFrames,
      near: bucketDelta(after, before, 'near'),
      down: bucketDelta(after, before, 'down'),
      far: bucketDelta(after, before, 'far'),
    })
    persist({ inProgress: true, stages: s.results })

    if (s.stageIndex < STAGES.length - 1) {
      s.stageIndex++
      s.phase = 'warmup'
      s.phaseFrames = 0
      s.applied = false
      return
    }

    // Finished — publish everywhere and restore the loaded configuration.
    s.phase = 'done'
    const verdict = verdictFor(s.results)
    const payload = {
      inProgress: false,
      finishedAt: new Date().toISOString(),
      verdict,
      stages: s.results,
    }
    ;(window as unknown as Record<string, unknown>).__EP_AUTODIAG = payload
    persist(payload)
    // eslint-disable-next-line no-console
    console.warn('[EP-AUTODIAG] verdict:', verdict)
    // eslint-disable-next-line no-console
    console.table(
      s.results.map((r) => ({
        stage: r.stage,
        events: r.fullBlack + r.partialBlack,
        'rate/1k': r.ratePerK,
        'near/1k': r.near.ratePerK,
        'down/1k': r.down.ratePerK,
        'far/1k': r.far.ratePerK,
        inside: r.insideCubeFrames,
        resizes: r.resizes,
      })),
    )
    setOverlayStatus(
      `AUTODIAG DONE — ${verdict}\n` +
        s.results
          .map(
            (r) =>
              `${(r.fullBlack + r.partialBlack).toString().padStart(4)} ev ` +
              `(near ${r.near.ratePerK}/1k, down ${r.down.ratePerK}/1k, far ${r.far.ratePerK}/1k)  ${r.stage}`,
          )
          .join('\n'),
    )
    setDebugConfig({ ...initialConfig })
  }, 20)

  return null
}
