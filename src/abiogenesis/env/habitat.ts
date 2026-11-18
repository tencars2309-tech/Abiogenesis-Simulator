// Habitat structure (WP-31): pores, sediment, microbial mats.
//
//   Pores      chimney micropores (classicGeometry.generatePoreSites) are refuges:
//              a cell inside one is mostly shielded from the current, and
//              predators bigger than the opening cannot reach it.
//   Sediment   floor food deposits slowly decay into dissolved organic carbon;
//              where the water is anoxic they also release reductant (as real
//              anoxic sediments release sulfide/methane).
//   Mats       surface-anchored cells trap sediment and accrete a persistent
//              heightmap along the floor: stromatolites, built by life over hours
//              of wall time. Mats raise the floor for cells only (flow is frozen).
// No randomness; habitat never draws from the sim's random stream.

import type { HabitatState } from "../state";
import { buildCircleBuckets, circleBucketIndex, type CircleBuckets } from "../flowCache";
import type { PoreSite } from "../../world/classicGeometry";

export const MAT_BIN_WIDTH = 8;
export const MAT_MAX_HEIGHT = 60;
const MAT_ACCRETION_PER_CELL = 0.00005; // px per tick per anchored cell (capped crowding per bin)
const MAT_MAX_CELLS_PER_BIN = 6;
const MAT_EROSION = 0.000002; // px per tick when a bin has no living mat
export const SEDIMENT_DECAY = 0.00008; // fraction of a deposit per tick
export const SEDIMENT_CARBON = 0.004; // C mass per unit of decayed deposit
export const SEDIMENT_REDUCTANT = 0.002; // R mass per unit of decayed deposit in anoxic water

export function createHabitatState(worldWidth: number): HabitatState {
  return { matHeight: new Array<number>(Math.ceil(worldWidth / MAT_BIN_WIDTH) + 1).fill(0) };
}

export function matBinCount(worldWidth: number): number {
  return Math.ceil(worldWidth / MAT_BIN_WIDTH) + 1;
}

/** Mat height (px) under world x, linearly interpolated between bins. */
export function matHeightAt(habitat: HabitatState | undefined, x: number): number {
  const bins = habitat?.matHeight;
  if (!bins || bins.length === 0) return 0;
  const position = Math.max(0, Math.min(bins.length - 1, x / MAT_BIN_WIDTH));
  const left = Math.floor(position);
  const right = Math.min(bins.length - 1, left + 1);
  const t = position - left;
  return bins[left] * (1 - t) + bins[right] * t;
}

/** Accrete or erode mats from this tick's anchored-cell counts per bin. */
export function updateMats(habitat: HabitatState, anchoredPerBin: Uint16Array, dt: number): void {
  const bins = habitat.matHeight;
  for (let bin = 0; bin < bins.length; bin += 1) {
    const anchored = Math.min(MAT_MAX_CELLS_PER_BIN, anchoredPerBin[bin] ?? 0);
    if (anchored > 0) bins[bin] = Math.min(MAT_MAX_HEIGHT, bins[bin] + anchored * MAT_ACCRETION_PER_CELL * dt);
    else if (bins[bin] > 0) bins[bin] = Math.max(0, bins[bin] - MAT_EROSION * dt);
  }
}

export type PoreIndex = {
  sites: PoreSite[];
  buckets: CircleBuckets;
  /** Cells currently inside each pore (refreshed each tick). */
  occupancy: Uint16Array;
};

export function buildPoreIndex(sites: PoreSite[], worldWidth: number, worldHeight: number, key: string): PoreIndex {
  return {
    sites,
    buckets: buildCircleBuckets(
      key,
      sites.map((site) => ({ cx: site.x, cy: site.y, radius: site.radius * 1.6 })),
      worldWidth,
      worldHeight
    ),
    occupancy: new Uint16Array(sites.length)
  };
}

/** Index of the pore whose refuge contains (x, y), or -1. */
export function poreAt(index: PoreIndex, x: number, y: number): number {
  const bucket = circleBucketIndex(index.buckets, x, y);
  if (bucket < 0) return -1;
  for (let candidate = index.buckets.start[bucket]; candidate < index.buckets.start[bucket + 1]; candidate += 1) {
    const poreIndex = index.buckets.items[candidate];
    const site = index.sites[poreIndex];
    const reach = site.radius * 1.6;
    const dx = x - site.x;
    const dy = y - site.y;
    if (dx * dx + dy * dy <= reach * reach) return poreIndex;
  }
  return -1;
}
