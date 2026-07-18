# EMPRYA — Visualisation Engine

The EMPRYA luxury architectural configurator. Stage 1 built **the rendering
pipeline** (now frozen — build on it, don't refactor it); stage 2 built
**the flagship residence**; the refinement pass made the rear the primary
living facade. The parti: a bar cantilevered 5.4 m over a glass pavilion,
anchored by a travertine spine wall and one off-centre stone core, on a
0.3 m module (see `src/scene/house/`). Rear: floor-to-ceiling glazing on
both levels, a full-width balcony on frameless glass over real interior
space, a deep terrace with garden steps and a reflecting pool. Timber
appears only as accents (screen, soffits, feature walls); glazing frames
are dark aluminium. Elevation renders live in `renders/`
(`node scripts/shoot.mjs` regenerates; `scripts/shoot-front.mjs` for the
front set). Geometry rule from the refinement: the bar soffit and balcony
are ONE floor plate — never two boxes sharing a plane (that was the
z-fighting source).

Front (south) elevation — second reference-match pass (2026-07-17): a
stone pier rises from the podium THROUGH both glazing lines and past the
roof as the front chimney (same x-file as the rear core, so the two
stacks pair); the upper level is full-height glazing with a frameless
glass guard band at its base, and the screened cantilever zone is an OPEN
loggia (recessed glazing, travertine deck, planted tree) — depth behind
the slats, not glass behind fins. Ground floor reads coursed stone wall →
recessed dark entry portal → glazing. The dusk story is drawn in light:
LED line under the roof's leading edge, loggia cove, a continuous strip
under the floor blade, door-head wash, pier downwash + base pucks.
Front-composition rules: glass runs die 50 mm INTO the pier (never leave
coincident exterior faces), and shadowless accent spots must be
distance-limited so their cones can't shine through walls onto interior
floors.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production bundle
```

Quality override: `?quality=low|medium|high` (defaults by hardware detection).

---

## Architecture

```
src/
  engine/          Cross-cutting engine state — single sources of truth
    sun.ts         Sun elevation/azimuth → direction, colour, intensities
    palette.ts     Material & atmosphere colours (sRGB, converted by three)
    site.ts        Site plan in metres (terrace, driveway, grass field)
    quality.ts     Quality tiers (shadow res, blade count, AO, MSAA, DPR)
    shaderlib.ts   Shared GLSL: hashing, value noise, fBm, world-pos varying
  scene/
    Atmosphere.tsx        Sky dome + IBL environment + fog
    skyShader.ts          Procedural HDR sky (background & IBL variants)
    Sunlight.tsx          Directional sun (PCSS shadows) + hemisphere fill
    PlaceholderBuilding.tsx
    ground/
      materials.ts        Procedural PBR materials (lawn, paving, driveway)
      GrassBlades.tsx     ~140k instanced wind-animated blades, one draw call
      Ground.tsx          Lawn plane + terrace slab + driveway composition
  camera/
    ArchitecturalCamera.tsx   camera-controls rig: damped orbit/dolly/truck
  post/
    Effects.tsx    N8AO → Bloom → Exposure → ACES → grade → vignette
  App.tsx          Canvas configuration and composition root
```

## The rendering contract

Everything hangs off a few non-negotiable decisions. Keep these invariants
when extending the engine:

1. **Linear HDR until the very end.** The `Canvas` is `flat` (renderer does
   no tone mapping) and the composer runs on `HalfFloatType` buffers. ACES
   Filmic is applied exactly once, in the post chain, after bloom and
   exposure. Never enable `toneMapped` maths mid-pipeline; never author
   emissive values assuming display-referred colour.
2. **One sun.** `engine/sun.ts` drives the sky shader, the directional
   light, and (via the shared sky material) the IBL environment. If you
   change the time of day, change it there and nowhere else.
3. **The IBL is the visible sky.** `Atmosphere.tsx` renders the same
   procedural sky into a PMREM cubemap (plus a lawn-coloured bounce plane),
   so ambient light, reflections and the backdrop can never disagree. The
   IBL variant carries a wider, dimmer sun disc so direct-specular energy
   isn't double-counted against the analytic light.
4. **Geometric AA is MSAA on the composer target** (`multisampling` per
   quality tier); the WebGL context itself has `antialias: false`.
5. **World-space procedural materials.** Ground materials generate albedo /
   roughness / normal detail in-shader from world position — no texture
   tiling, no UV seams, infinite zoom. Extend them via the
   `extendStandardMaterial` hook system in `scene/ground/materials.ts`
   rather than replacing them with textured materials.
6. **Site geometry is real.** Slabs are boxes, not decals — edges must cast
   shadow lines and catch screen-space AO.

## Camera

`camera-controls` (not OrbitControls): every axis is critically damped
(`smoothTime`), dolly targets the cursor, distance/polar limits frame the
plot, and an invisible ground collider keeps the camera above the lawn while
still allowing true worm's-eye angles. 32° vertical FOV ≈ 65 mm full-frame.
On load the camera performs one long damped move from an establishing shot
into the hero frame (skipped when the tab loads hidden — rAF is throttled
and transitions can't play).

## Performance

Tuned for Apple Silicon at the `high` tier: 4k shadow map, 8× MSAA,
half-res N8AO, ~140k grass instances in a single instanced draw call
(cast-shadow off; wind is vertex-stage), `BakeShadows` freezes the static
sun shadow map after the first frame, and adaptive resolution trades DPR
(2 → 1.25) before any visual feature is sacrificed. Lower tiers reduce
counts/resolutions — see `engine/quality.ts`.

**Adaptive resolution must stay in-frame.** `PerformanceMonitor` only
*requests* a DPR (`engine/resolution.ts`); the `ResolutionGovernor` inside
the EffectComposer applies it in a priority-0 `useFrame`, immediately before
the composer renders. Routing DPR through React state instead makes R3F
resize the canvas outside the rAF — the browser clears the drawing buffer on
resize, and the compositor can present that cleared (black) buffer for one
frame. That was the cause of a single-frame black flicker during camera
movement; don't reintroduce it. Pipeline diagnostics (black-frame detector,
resize spy) are available in dev via `?diag=1`.

## Platform bug: bloom black-frame flicker (fixed 2026-07-16)

Single-frame full/partial-viewport black flashes during camera movement on
Apple Silicon (ANGLE Metal). Root-caused by automated staged bisection
(`?autodiag=1`, headless runner in `scripts/run-diag.mjs`):

- Only removing Bloom or bypassing the composer eliminated it; MSAA, N8AO,
  PCSS, resolution changes and canvas resizes were all exonerated by
  measurement (events with zero resizes, events at msaa=0, events with AO
  off, event poses deterministic).
- No non-finite values exist upstream of bloom at event frames (bit-exact
  `floatBitsToUint` visualizer showed zero hits while black frames occurred)
  — the corruption arises inside the bloom composite path itself, dependent
  on the compiled shader shape: an ANGLE/Metal fast-math compilation defect,
  not scene content and not engine architecture.
- Fix: two bit-exact scrub stages around Bloom (see `SanitizeEffect` in
  `post/Effects.tsx`; the pre-bloom instance MUST carry the CONVOLUTION
  attribute so it isn't merged into bloom's own pass). Verified: 5,100+
  measured frames across close/down/far/inside-geometry choreography,
  0 events; removing either scrub brings the artifact back (~8–14/1k).

Also fixed in the same investigation: drei `<SoftShadows/>` generates
invalid GLSL against three r182's rebuilt shadow chunks (global-scope
`return`, missing `unpackRGBAToDepth`) — replaced with three's built-in
Vogel-disk PCF driven by `shadow.radius`.

## Dev debugging

In dev builds two handles are exposed on `window`:

- `__EP_CONTROLS` — the camera-controls instance (`setLookAt`, limits, …)
- `__EP_STATE` — the R3F root state (`gl`, `scene`, `camera`; check
  `gl.info` for draw calls / triangles)

Diagnostics (dev-only URL flags): `?diag=1` black-frame detector + overlay,
`?drive=1` scripted camera choreography, `?autodiag=1` staged pipeline
bisection with verdict (add `&stages=…&frames=…` to focus/soak),
`?nanviz=1` non-finite pixel visualizer, plus per-pass kill switches
(`post=off`, `ao=off`, `bloom=off`, `msaa=N`, `sanitize=off`, …) — see
`engine/debug-flags.ts`. Headless run: `node scripts/run-diag.mjs`
(Playwright; writes results + evidence PNGs).

## Stage 3: the configurator experience

The renderer became an interactive product: a keyframed **daylight engine**
(`configurator/daylight.ts`) drives sun path, sky palette, fog, exposure,
bloom and artificial-light channels through SHARED channel objects — sky
materials, lights and the post chain hold references and update per frame
with zero React re-renders and zero shader recompiles (verified: constant
42 programs across full day/night cycling). The shadow map and the dynamic
IBL (CubeCamera + `needsPMREMUpdate`) re-bake only while a transition runs;
idle cost is zero. Night is *moonlit* (a cool faint directional) with a
procedural star field, LED coves, landscape uplights, chimney wash and pool
glow — all lights permanently mounted at zero intensity so light-count
never changes (that would recompile every shader). Camera presets fly
through the damped rig (`configurator/cameraDirector.ts`); the glass UI
lives in `src/ui/`. Verification: `node scripts/verify-stage3.mjs` asserts
presets, recompiles, fps, memory and UI behaviour headlessly.

Two hard-won rules: never pass refs/objects through @react-three/
postprocessing wrapper components (they memoise via JSON.stringify — own
the effect instance and `<primitive>` it instead), and `patch` is a
reserved GLSL ES 3.0 word.

## Diagnostics note (stage 2)

The autodiag verdict keys on **FULL-frame** black events only. Partial probe
hits fire constantly on healthy frames now that the scene contains true
near-black content (dark glazing, shaded interiors) — verified by inspecting
captured event frames (normal renders, probe on dark glass). Regression
signal for the bloom platform bug = full-frame count. Architectural stills:
`node scripts/shoot.mjs` (five fixed compositions to PNG).

## Stage 4: the configurator

Finish switching runs on a second channel engine, `configurator/finishes.ts`
— the daylight architecture applied to materials. The selection (stone,
frames, timber, roof, pool, pool lighting) retargets shared channel objects
that the house materials hold as uniforms/colour references; `tick()` damps
them every frame, so every change is an animated material morph. The
recompile-proofing is structural, not disciplined-by-convention:

- Stone spans travertine → limestone → white render inside ONE compiled
  program via feature-gain uniforms (strata / pores / coursing joints).
  Timber species morph the same way (colour pair + grain gain; "None"
  crossfades the roof soffit to plaster).
- Timber "None" retracts the screen fins GEOMETRICALLY — instance-matrix
  cross-section scale, then `visible = false`. Never fade instanced
  overlapping geometry with transparency, and never toggle
  `material.transparent` (both change program state).
- Pool off sinks the pool group beneath the lawn. The pool POINT LIGHT
  never unmounts or hides — hiding a light changes the light count and
  recompiles every shader; it animates to zero via the presence channel.
- The DaylightRig bills work to what moved: colour-only morphs cost zero
  extra (uniform uploads only, 121 fps measured mid-morph); fins/pool
  movement re-bakes the frozen shadow map; only daylight changes re-capture
  the IBL. `finishes.shadowDirty` is the flag between them.

The UI (`src/ui/`) is one token system: the unified bottom control panel
(camera presets + time of day as a single glass component — it glides aside
when the drawer opens) and the right-hand configurator drawer (accordion
sections: Exterior live, Pool live, Interior/Landscaping/Garage staged as
placeholders, Settings with real telemetry). Entrance animations use
`backwards` fill only — a `forwards`/`both` fill would override class-driven
transforms (the panel shift, the configure button fade) forever.

Settings metrics come from `engine/metrics.tsx`: FPS + CPU frame time from
rAF deltas, GPU frame time from EXT_disjoint_timer_query_webgl2 with a
plausibility gate — ANGLE/Metal reports GPU times that include queue wait
(23 ms at 121 fps), so implausible readings flip `gpuReliable` and the UI
falls back to the honest CPU label. Queries only run while Settings is open.

Verification: `node scripts/verify-stage4.mjs` — real DOM clicks through
every option, scene-graph assertions (fins hidden, pool sunk, channel
values), program-count stability across all flips (42 = 42), morph fps, and
variant renders into `renders/variants/`. Run `verify-stage3.mjs` too; its
selectors (`.ui-dock`, `.ui-daylight`) are stable API for the harness.

## Design Studio (internal) — the scene-graph editor

The house is DATA. `src/scene/house/houseDocument.ts` holds the flagship
residence as 91 scene nodes (id / name / category / material / shadow
flags / position / rotation / scale / metadata); the JSX that used to
hard-code those boxes is gone. `src/studio/` is the editor over that
document:

- `document.ts` — the serializable document store. Every edit — gizmo
  drag, panel field, library add, delete, import — is a document
  mutation; the renderer reacts. Immutable node replacement + per-node
  memo keeps edits O(1); every mutation flags the frozen shadow map for
  re-bake. `serialize()/load()/revert()` round-trip JSON (v1).
- `SceneNodes.tsx` — the generic renderer: one mesh per node on a shared
  unit-box geometry, materials resolved through
  `scene/house/materialRegistry.ts` (the same singletons the finish
  engine drives — placed objects morph with the configurator). Universal
  selection via per-node pointer handlers (studio-gated); hover/selection
  visuals are ONE reusable highlight rig, constant cost at any node count.
- `TransformGizmo.tsx` — the full Move / Rotate / Scale system
  (W / E / R), Roblox/Unreal conventions: RGB axis handles,
  screen-constant sizing, drawn over the scene. Move: axis arrows +
  centre handle (free move on the view plane — snapped to the world axis
  plane in elevation/plan views). Rotate: three rings, incremental signed
  angles, 1° snap (15° with Shift). Scale: axis handles + centre cube for
  uniform (delta-based factor, stable from a dead-centre grab). All
  writes go through document.setPosition/setRotation/setScale — any node
  of any type inherits every tool. Camera-controls interlock during
  drags. Hard-won rules baked in: axes within ~10° of the view ray are
  DISABLED AND DIMMED (the closest-point projection explodes — a head-on
  drag once threw a node 23 m), edge-on rings likewise; degenerate
  handles bail WITHOUT stopPropagation so the event falls through to the
  handle behind; and node onClick guards `e.delta > 4` because R3F fires
  synthetic clicks after ANY pointer-up — without the guard, releasing a
  drag or camera orbit over a node steals the selection.
- `catalog.ts` — the object library: templates that stamp new nodes
  (staged on the forecourt, pre-selected, Move armed).
- The studio palette is SCOPED (`.ui-studio` token override): graphite
  glass, charcoal insets, restrained blue (#58a6ff) only on
  selection/focus — professional-CAD neutrality. The customer
  configurator keeps the warm luxury palette; the blue selection
  outline/fill in the viewport belongs to the studio language.
- Bespoke systems (screen fins, pool assembly, loggia tree) remain typed
  components in `House.tsx` — each is a future node type with its own
  renderer; they consume the envelope constants from houseDocument.

Not yet built (deliberately): undo, multi-select, node
hierarchy/grouping, drag-and-drop placement, per-face resize handles,
local-space gizmo orientation. All of them are document mutations +
gizmo variants on this foundation.

Engine discipline notes learned here: `gl.compile()` is NOT a reliable
shader warm-up — it bakes programs under a different cache-key context
(measured: zero-light variants the render pass never reuses). The only
guaranteed warm-up is the real render path: the highlight meshes draw for
the first 3 frames at 1e-4 scale with frustumCulled off. Verified by
`node scripts/verify-studio.mjs` — real canvas clicks at projected
coordinates AND a real mouse gizmo drag (position moves on one axis,
snapped, mesh follows, camera held); programs 46 = 46 across everything.

## Stage 5 and beyond (not yet built)

Interior finishes, landscaping (trees, planting, driveway), garage variants,
walkthrough mode, pricing. Add options by extending `FINISH_OPTIONS` +
targets in `finishes.ts` and binding channels in materials — the drawer
renders from the data.
