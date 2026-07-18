/**
 * Site plan, in metres, Y-up, origin at the centre of the plot. +Z is
 * "south" (toward the default hero camera), +X is "east". The sun stands in
 * the south-west by default (see configurator/daylight.ts).
 *
 * Stage 2: the flagship residence. The house is composed on a 0.3 m module
 * (see scene/house/) and its overall envelope is recorded here for the
 * camera rig and diagnostics.
 */

/** Half-size of the ground plane (lawn continues to the fogged horizon). */
export const GROUND_EXTENT = 320

/** Overall envelope of the flagship house (podium included; the podium now
 *  extends north for the rear terrace). */
export const HOUSE = {
  minX: -15,
  maxX: 15,
  minZ: -12.0,
  maxZ: 7.2,
  minY: 0,
  /** Top of the stone core, the tallest element. */
  maxY: 8.55,
}

export const HOUSE_CENTER = {
  x: (HOUSE.minX + HOUSE.maxX) / 2,
  y: 3.2,
  z: (HOUSE.minZ + HOUSE.maxZ) / 2,
}
