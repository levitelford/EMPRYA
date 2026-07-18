import type { SceneNode } from '../../studio/document'
import { sceneDocument } from '../../studio/document'
import type { MaterialId } from './materialRegistry'

/**
 * The flagship residence as a DOCUMENT — every static architectural
 * element transcribed 1:1 from the stage-2/facade-v2 geometry into scene
 * nodes. This file is the source of truth for the built house; the JSX
 * that used to hard-code these boxes is gone. The behavioural systems
 * (screen fins, pool assembly, loggia tree) remain typed components in
 * House.tsx until they gain node types of their own — they consume the
 * same envelope constants exported here.
 *
 * Geometry discipline carried over from the hand-built passes:
 * - the bar soffit + balcony are ONE plate node;
 * - glass runs die 50 mm INTO the stone pier — never coincident faces;
 * - fins/glass stop 10 mm beneath the soffit plane (UPPER_TOP).
 */

// Envelope constants (metres). x: east+, z: south+ (entry side).
export const PODIUM = { x1: -15, x2: 15, z1: -12.0, z2: 7.2, y1: 0, y2: 0.45 }
export const GLASS_BOX = { x1: -9.6, x2: 6.6, z1: -8.1, z2: 0.9, y1: 0.45, y2: 3.75 }
export const BAR = { x1: -10.8, x2: 12.0, z1: -6.3, z2: 2.1, y1: 3.75, y2: 6.75 }
export const PLATE = { x1: BAR.x1, x2: BAR.x2, z1: -8.1, z2: BAR.z2, y1: 3.75, y2: 3.93 }
export const ROOF = { x1: -12.0, x2: 13.2, z1: -8.4, z2: 3.3, y1: 6.75, y2: 7.05 }
export const SPINE = { x1: -14.4, x2: -7.2, z1: -6.3, z2: -5.8, y1: 0, y2: 4.95 }
export const CORE = { x1: -3.6, x2: -1.8, z1: -6.3, z2: -4.5, y1: 0, y2: 8.55 }
export const SOFFIT_Y = 6.69
export const UPPER_TOP = SOFFIT_Y - 0.01
export const SLAT = { w: 0.08, d: 0.18, gapToGlass: 0.09, pitch: 0.3 }
export const PIER = { x1: -3.6, x2: -1.8, z1: 0.3, z2: 2.16, y1: 0, y2: 8.55 }
export const LOGGIA = { x1: 5.7, x2: 11.94, glassZ: 0.6, wallT: 0.24 }
export const PORTAL = { x1: -6.6, x2: -4.2 }

type Bounds = [number, number, number, number, number, number]

interface BoxOpts {
  cast?: boolean
  receive?: boolean
  metadata?: SceneNode['metadata']
}

function box(
  id: string,
  name: string,
  category: string,
  material: MaterialId,
  b: Bounds,
  opts: BoxOpts = {},
): SceneNode {
  const [x1, x2, y1, y2, z1, z2] = b
  return {
    id,
    name,
    category,
    type: 'box',
    material,
    castShadow: opts.cast ?? true,
    receiveShadow: opts.receive ?? true,
    transform: {
      position: [(x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2],
      rotation: [0, 0, 0],
      scale: [x2 - x1, y2 - y1, z2 - z1],
    },
    metadata: opts.metadata ?? {},
  }
}

const g = GLASS_BOX
const noShadow = { cast: false, receive: false }

export const HOUSE_NODES: SceneNode[] = [
  // ————— Landscape —————
  box('gravel-apron', 'Gravel Apron', 'Landscape', 'gravel', [-15.9, 15.9, 0, 0.035, -13.2, 8.4], { cast: false }),
  box('podium', 'Podium', 'Landscape', 'travertine', [PODIUM.x1, PODIUM.x2, PODIUM.y1, PODIUM.y2, PODIUM.z1, PODIUM.z2]),
  box('front-step-upper', 'Front Step · Upper', 'Landscape', 'travertine', [-0.6, 7.8, 0, 0.3, 7.2, 7.65]),
  box('front-step-lower', 'Front Step · Lower', 'Landscape', 'travertine', [-0.6, 7.8, 0, 0.15, 7.65, 8.1]),
  box('rear-step-upper', 'Rear Step · Upper', 'Landscape', 'travertine', [-3.0, 5.4, 0, 0.3, -12.45, -12.0]),
  box('rear-step-lower', 'Rear Step · Lower', 'Landscape', 'travertine', [-3.0, 5.4, 0, 0.15, -12.9, -12.45]),

  // ————— Ground floor —————
  box('ground-floor-slab', 'Interior Floor', 'Ground Floor', 'travertine', [g.x1 + 0.1, g.x2 - 0.1, 0.45, 0.51, g.z1 + 0.1, g.z2 - 0.1], { cast: false }),
  box('feature-wall', 'Timber Feature Wall', 'Ground Floor', 'slatWood', [-6.9, -6.6, 0.51, 3.65, -6.0, 0.0], { cast: false }),
  box('ground-stone-wall', 'Front Stone Wall', 'Ground Floor', 'travertine', [-9.6, PORTAL.x1, 0.45, 3.75, 0.58, 0.9]),
  box('east-end-wall', 'East End Wall', 'Ground Floor', 'travertine', [g.x2 - 0.18, g.x2, 0.45, 3.75, g.z1 + 0.18, g.z2]),
  box('rear-panel-west', 'Rear Panel · West', 'Ground Floor', 'travertine', [-12.0, -8.1, 0.45, 3.75, g.z1, g.z1 + 0.18]),
  box('rear-panel-east', 'Rear Panel · East', 'Ground Floor', 'travertine', [5.1, 6.6, 0.45, 3.75, g.z1, g.z1 + 0.18]),
  box('ground-glass-front-west', 'Ground Glazing · Front West', 'Ground Floor', 'glass', [PORTAL.x2, PIER.x1 + 0.05, 0.51, 3.69, g.z2 - 0.02, g.z2], noShadow),
  box('ground-glass-front-east', 'Ground Glazing · Front East', 'Ground Floor', 'glass', [PIER.x2 - 0.05, g.x2 - 0.18, 0.51, 3.69, g.z2 - 0.02, g.z2], noShadow),
  ...[-4.2, 0.6, 3.0, 6.42].map((x, i) =>
    box(`ground-mullion-front-${i + 1}`, `Front Mullion ${i + 1}`, 'Ground Floor', 'alu', [x - 0.025, x + 0.025, 0.45, 3.75, g.z2 - 0.08, g.z2 + 0.02]),
  ),
  box('ground-sill-front-west', 'Front Sill · West', 'Ground Floor', 'alu', [PORTAL.x2, PIER.x1 + 0.02, 0.45, 0.51, g.z2 - 0.08, g.z2 + 0.02]),
  box('ground-sill-front-east', 'Front Sill · East', 'Ground Floor', 'alu', [PIER.x2 - 0.02, g.x2 - 0.18, 0.45, 0.51, g.z2 - 0.08, g.z2 + 0.02]),
  box('ground-transom-front-west', 'Front Transom · West', 'Ground Floor', 'alu', [PORTAL.x2, PIER.x1 + 0.02, 3.69, 3.75, g.z2 - 0.08, g.z2 + 0.02]),
  box('ground-transom-front-east', 'Front Transom · East', 'Ground Floor', 'alu', [PIER.x2 - 0.02, g.x2 - 0.18, 3.69, 3.75, g.z2 - 0.08, g.z2 + 0.02]),
  box('ground-glass-west', 'Ground Glazing · West', 'Ground Floor', 'glass', [g.x1, g.x1 + 0.02, 0.51, 3.69, g.z1, 0.58], noShadow),
  ...[-5.7, -3.3, -0.9].map((z, i) =>
    box(`ground-mullion-west-${i + 1}`, `West Mullion ${i + 1}`, 'Ground Floor', 'alu', [g.x1 - 0.02, g.x1 + 0.08, 0.45, 3.75, z - 0.025, z + 0.025]),
  ),
  box('ground-transom-west', 'West Transom', 'Ground Floor', 'alu', [g.x1 - 0.02, g.x1 + 0.08, 3.69, 3.75, g.z1, 0.58]),
  box('ground-glass-rear', 'Ground Glazing · Rear', 'Ground Floor', 'glass', [-8.1, 5.1, 0.51, 3.69, g.z1, g.z1 + 0.02], noShadow),
  ...[-4.8, -1.5, 1.8].map((x, i) =>
    box(`ground-mullion-rear-${i + 1}`, `Rear Mullion ${i + 1}`, 'Ground Floor', 'alu', [x - 0.025, x + 0.025, 0.45, 3.75, g.z1 - 0.02, g.z1 + 0.08]),
  ),
  box('ground-sill-rear', 'Rear Sill', 'Ground Floor', 'alu', [-8.1, 5.1, 0.45, 0.51, g.z1 - 0.02, g.z1 + 0.08]),
  box('ground-transom-rear', 'Rear Transom', 'Ground Floor', 'alu', [-8.1, 5.1, 3.69, 3.75, g.z1 - 0.02, g.z1 + 0.08]),

  // ————— Entry —————
  box('entry-portal', 'Entry Portal Recess', 'Entry', 'darkWood', [PORTAL.x1, PORTAL.x2, 0.45, 3.75, 0.42, 0.62]),
  box('entry-door', 'Pivot Door', 'Entry', 'darkWood', [-6.06, -4.62, 0.45, 3.51, 0.62, 0.68], { metadata: { leaf: 'pivot' } }),
  box('entry-pull', 'Door Pull', 'Entry', 'bronze', [-5.94, -5.88, 1.35, 2.55, 0.68, 0.71]),

  // ————— Balcony & plate —————
  box('floor-plate', 'Floor Plate', 'Balcony', 'soffit', [PLATE.x1, PLATE.x2, PLATE.y1, PLATE.y2, PLATE.z1, PLATE.z2]),
  box('fascia-south', 'Blade Fascia · South', 'Balcony', 'concrete', [PLATE.x1 - 0.02, PLATE.x2 + 0.02, PLATE.y1, PLATE.y2, PLATE.z2, PLATE.z2 + 0.04]),
  box('fascia-north', 'Blade Fascia · North', 'Balcony', 'concrete', [PLATE.x1 - 0.02, PLATE.x2 + 0.02, PLATE.y1, PLATE.y2, PLATE.z1 - 0.04, PLATE.z1]),
  box('fascia-east', 'Blade Fascia · East', 'Balcony', 'concrete', [PLATE.x2, PLATE.x2 + 0.04, PLATE.y1, PLATE.y2, PLATE.z1, PLATE.z2]),
  box('fascia-west', 'Blade Fascia · West', 'Balcony', 'concrete', [PLATE.x1 - 0.04, PLATE.x1, PLATE.y1, PLATE.y2, PLATE.z1, PLATE.z2]),
  box('balcony-pavers', 'Balcony Pavers', 'Balcony', 'travertine', [PLATE.x1 + 0.05, PLATE.x2 - 0.05, PLATE.y2, PLATE.y2 + 0.05, PLATE.z1 + 0.05, BAR.z1 - 0.05], { cast: false }),
  box('balustrade-shoe-north', 'Balustrade Shoe · North', 'Balcony', 'alu', [PLATE.x1, PLATE.x2, PLATE.y2 + 0.05, PLATE.y2 + 0.13, PLATE.z1 + 0.02, PLATE.z1 + 0.1], { cast: false }),
  box('balustrade-shoe-west', 'Balustrade Shoe · West', 'Balcony', 'alu', [PLATE.x1, PLATE.x1 + 0.08, PLATE.y2 + 0.05, PLATE.y2 + 0.13, PLATE.z1 + 0.1, BAR.z1], { cast: false }),
  box('balustrade-shoe-east', 'Balustrade Shoe · East', 'Balcony', 'alu', [PLATE.x2 - 0.08, PLATE.x2, PLATE.y2 + 0.05, PLATE.y2 + 0.13, PLATE.z1 + 0.1, BAR.z1], { cast: false }),
  box('balustrade-glass-north', 'Balustrade Glass · North', 'Balcony', 'glass', [PLATE.x1, PLATE.x2, PLATE.y2 + 0.13, PLATE.y2 + 1.16, PLATE.z1 + 0.035, PLATE.z1 + 0.065], noShadow),
  box('balustrade-glass-west', 'Balustrade Glass · West', 'Balcony', 'glass', [PLATE.x1 + 0.025, PLATE.x1 + 0.055, PLATE.y2 + 0.13, PLATE.y2 + 1.16, PLATE.z1 + 0.065, BAR.z1], noShadow),
  box('balustrade-glass-east', 'Balustrade Glass · East', 'Balcony', 'glass', [PLATE.x2 - 0.055, PLATE.x2 - 0.025, PLATE.y2 + 0.13, PLATE.y2 + 1.16, PLATE.z1 + 0.065, BAR.z1], noShadow),

  // ————— Upper level —————
  box('upper-floor-main', 'Upper Floor · Main', 'Upper Level', 'travertine', [BAR.x1 + 0.2, LOGGIA.x1, PLATE.y2, PLATE.y2 + 0.05, BAR.z1 + 0.15, BAR.z2 - 0.12], { cast: false }),
  box('upper-floor-east', 'Upper Floor · East', 'Upper Level', 'travertine', [LOGGIA.x1, BAR.x2 - 0.2, PLATE.y2, PLATE.y2 + 0.05, BAR.z1 + 0.15, LOGGIA.glassZ - 0.05], { cast: false }),
  box('partition-west', 'Partition · West', 'Upper Level', 'concrete', [-7.8, -7.65, 3.98, UPPER_TOP, -5.8, 1.2], { cast: false }),
  box('partition-centre', 'Partition · Centre', 'Upper Level', 'concrete', [2.25, 2.4, 3.98, UPPER_TOP, -5.8, 1.2], { cast: false }),
  box('partition-east', 'Partition · East', 'Upper Level', 'concrete', [8.4, 8.55, 3.98, UPPER_TOP, -5.8, LOGGIA.glassZ - 0.05], { cast: false }),
  box('window-front-upper-west', 'Upper Glazing · Front West', 'Upper Level', 'glass', [-10.6, PIER.x1 + 0.05, PLATE.y2, UPPER_TOP, BAR.z2 - 0.06, BAR.z2], {
    ...noShadow,
    metadata: { elevation: 'South', level: 'Upper', frame: 'Black Aluminium', panes: 3 },
  }),
  box('window-front-upper-east', 'Upper Glazing · Front East', 'Upper Level', 'glass', [PIER.x2 - 0.05, LOGGIA.x1, PLATE.y2, UPPER_TOP, BAR.z2 - 0.06, BAR.z2], noShadow),
  ...[-8.4, -6.0, 0.6, 3.0].map((x, i) =>
    box(`upper-mullion-front-${i + 1}`, `Upper Front Mullion ${i + 1}`, 'Upper Level', 'alu', [x - 0.025, x + 0.025, PLATE.y2, SOFFIT_Y, BAR.z2 - 0.08, BAR.z2 + 0.02]),
  ),
  box('upper-rail-base-west', 'Upper Rail Base · West', 'Upper Level', 'alu', [-10.6, PIER.x1 + 0.02, PLATE.y2, PLATE.y2 + 0.06, BAR.z2 - 0.08, BAR.z2 + 0.02]),
  box('upper-rail-base-east', 'Upper Rail Base · East', 'Upper Level', 'alu', [PIER.x2 - 0.02, LOGGIA.x1, PLATE.y2, PLATE.y2 + 0.06, BAR.z2 - 0.08, BAR.z2 + 0.02]),
  box('upper-rail-top-west', 'Upper Rail Top · West', 'Upper Level', 'alu', [-10.6, PIER.x1 + 0.02, SOFFIT_Y - 0.06, SOFFIT_Y, BAR.z2 - 0.08, BAR.z2 + 0.02]),
  box('upper-rail-top-east', 'Upper Rail Top · East', 'Upper Level', 'alu', [PIER.x2 - 0.02, LOGGIA.x1, SOFFIT_Y - 0.06, SOFFIT_Y, BAR.z2 - 0.08, BAR.z2 + 0.02]),
  box('guard-shoe-west', 'Guard Shoe · West', 'Upper Level', 'alu', [BAR.x1, PIER.x1 - 0.02, 3.98, 4.06, 2.145, 2.185], { cast: false }),
  box('guard-shoe-east', 'Guard Shoe · East', 'Upper Level', 'alu', [PIER.x2 + 0.02, BAR.x2, 3.98, 4.06, 2.145, 2.185], { cast: false }),
  box('guard-glass-west', 'Guard Glass · West', 'Upper Level', 'glass', [BAR.x1, PIER.x1 - 0.02, 4.06, 5.0, 2.15, 2.18], noShadow),
  box('guard-glass-east', 'Guard Glass · East', 'Upper Level', 'glass', [PIER.x2 + 0.02, BAR.x2, 4.06, 5.0, 2.15, 2.18], noShadow),
  box('upper-east-glass', 'Upper Glazing · East Face', 'Upper Level', 'glass', [BAR.x2 - 0.06, BAR.x2, PLATE.y2, UPPER_TOP, BAR.z1, LOGGIA.glassZ + 0.06], noShadow),
  box('upper-west-end', 'West End Block', 'Upper Level', 'concrete', [BAR.x1 - 0.06, BAR.x1 + 0.24, PLATE.y2, UPPER_TOP, BAR.z1, BAR.z2 - 0.12]),
  box('rear-upper-glass-west', 'Upper Glazing · Rear West', 'Upper Level', 'glass', [BAR.x1, CORE.x1, PLATE.y2, UPPER_TOP, BAR.z1, BAR.z1 + 0.06], noShadow),
  box('rear-upper-glass-east', 'Upper Glazing · Rear East', 'Upper Level', 'glass', [CORE.x2, BAR.x2, PLATE.y2, UPPER_TOP, BAR.z1, BAR.z1 + 0.06], noShadow),
  ...[1.2, 4.2].map((x, i) =>
    box(`upper-mullion-rear-${i + 1}`, `Upper Rear Mullion ${i + 1}`, 'Upper Level', 'alu', [x - 0.025, x + 0.025, PLATE.y2, SOFFIT_Y, BAR.z1 - 0.02, BAR.z1 + 0.08]),
  ),
  box('rear-rail-base-west', 'Rear Rail Base · West', 'Upper Level', 'alu', [BAR.x1, CORE.x1, PLATE.y2, PLATE.y2 + 0.06, BAR.z1 - 0.02, BAR.z1 + 0.08]),
  box('rear-rail-base-east', 'Rear Rail Base · East', 'Upper Level', 'alu', [CORE.x2, BAR.x2, PLATE.y2, PLATE.y2 + 0.06, BAR.z1 - 0.02, BAR.z1 + 0.08]),
  box('rear-rail-top-west', 'Rear Rail Top · West', 'Upper Level', 'alu', [BAR.x1, CORE.x1, SOFFIT_Y - 0.06, SOFFIT_Y, BAR.z1 - 0.02, BAR.z1 + 0.08]),
  box('rear-rail-top-east', 'Rear Rail Top · East', 'Upper Level', 'alu', [CORE.x2, BAR.x2, SOFFIT_Y - 0.06, SOFFIT_Y, BAR.z1 - 0.02, BAR.z1 + 0.08]),

  // ————— Loggia —————
  box('loggia-reveal-west', 'Loggia Reveal · West', 'Loggia', 'concrete', [LOGGIA.x1, LOGGIA.x1 + 0.15, PLATE.y2, UPPER_TOP, LOGGIA.glassZ, BAR.z2]),
  box('loggia-end-wall', 'Loggia End Wall', 'Loggia', 'concrete', [LOGGIA.x2 - LOGGIA.wallT, LOGGIA.x2, PLATE.y2, UPPER_TOP, LOGGIA.glassZ, BAR.z2]),
  box('loggia-glass', 'Loggia Glazing', 'Loggia', 'glass', [LOGGIA.x1 + 0.15, LOGGIA.x2 - LOGGIA.wallT, PLATE.y2, UPPER_TOP, LOGGIA.glassZ, LOGGIA.glassZ + 0.06], noShadow),
  ...[7.8, 9.75].map((x, i) =>
    box(`loggia-mullion-${i + 1}`, `Loggia Mullion ${i + 1}`, 'Loggia', 'alu', [x - 0.025, x + 0.025, PLATE.y2, SOFFIT_Y, LOGGIA.glassZ - 0.02, LOGGIA.glassZ + 0.08]),
  ),
  box('loggia-rail-base', 'Loggia Rail · Base', 'Loggia', 'alu', [LOGGIA.x1 + 0.15, LOGGIA.x2 - LOGGIA.wallT, PLATE.y2, PLATE.y2 + 0.06, LOGGIA.glassZ - 0.02, LOGGIA.glassZ + 0.08]),
  box('loggia-rail-top', 'Loggia Rail · Top', 'Loggia', 'alu', [LOGGIA.x1 + 0.15, LOGGIA.x2 - LOGGIA.wallT, SOFFIT_Y - 0.06, SOFFIT_Y, LOGGIA.glassZ - 0.02, LOGGIA.glassZ + 0.08]),
  box('loggia-deck', 'Loggia Deck', 'Loggia', 'travertine', [LOGGIA.x1 + 0.15, LOGGIA.x2 - LOGGIA.wallT, PLATE.y2, PLATE.y2 + 0.05, LOGGIA.glassZ + 0.06, BAR.z2 - 0.02], { cast: false }),

  // ————— Structure & roof —————
  box('roof-soffit', 'Roof Soffit', 'Structure & Roof', 'soffit', [ROOF.x1 + 0.03, ROOF.x2 - 0.03, SOFFIT_Y, ROOF.y1, ROOF.z1 + 0.03, ROOF.z2 - 0.03]),
  box('roof-blade', 'Roof Blade', 'Structure & Roof', 'roof', [ROOF.x1, ROOF.x2, ROOF.y1, ROOF.y2, ROOF.z1, ROOF.z2]),
  box('spine-wall-tall', 'Spine Wall · Tall', 'Structure & Roof', 'travertine', [SPINE.x1, BAR.x1 - 0.1, SPINE.y1, SPINE.y2, SPINE.z1, SPINE.z2]),
  box('spine-wall-low', 'Spine Wall · Low', 'Structure & Roof', 'travertine', [BAR.x1 - 0.1, SPINE.x2, SPINE.y1, PLATE.y1 - 0.01, SPINE.z1 + 0.02, SPINE.z2]),
  box('core-chimney', 'Rear Core & Chimney', 'Structure & Roof', 'travertine', [CORE.x1, CORE.x2, CORE.y1, CORE.y2, CORE.z1, CORE.z2]),
  box('front-pier', 'Front Pier & Chimney', 'Structure & Roof', 'travertine', [PIER.x1, PIER.x2, PIER.y1, PIER.y2, PIER.z1, PIER.z2]),
]

// Install as the built-in document (idempotent; pristine copy kept for
// revert). Importing this module anywhere guarantees the document exists.
sceneDocument.init('Flagship Residence', HOUSE_NODES)
