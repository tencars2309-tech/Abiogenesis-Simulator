// How a cell sits in the terrain, for drawing: free in the water, buried in
// sediment (the burrow gene), or attached to rock by a holdfast (the adhesion
// gene). Derived from position, size and genes only: it reads no sim state, so
// computing it for the renderer cannot change a run.

import { BURROW_MIN, HOLDFAST_GRIP } from "../abiogenesis/bio/traitThresholds";
import type { Terrain, TerrainProbe } from "./terrariumGeometry";

export const POSE_FREE = 0;
export const POSE_BURIED = 1;
export const POSE_ATTACHED = 2;

/**
 * Pose of one cell; for POSE_ATTACHED, `probe` holds the outward rock normal
 * and the distance to the rock surface. `size` is the sim radius.
 */
export function cellPose(terrain: Terrain, x: number, y: number, size: number, burrow: number, grip: number, probe: TerrainProbe): number {
  // Same test the sim uses for "buried" (crowding and feeding in the mud).
  if (burrow >= BURROW_MIN && y > terrain.floorY(x) + 2 && terrain.sedimentDepth(x) > 0) return POSE_BURIED;
  if (grip >= HOLDFAST_GRIP) {
    terrain.probe(x, y, probe);
    // Resting against rock: the sim keeps a cell's centre about 1.25 radii from the surface.
    if (probe.d > 0 && probe.d < size * 1.25 + 2.5) return POSE_ATTACHED;
  }
  return POSE_FREE;
}
