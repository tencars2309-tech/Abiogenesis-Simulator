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

import type { HabitatState, MatBand } from "../state";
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

/**
 * Accrete or erode mats from this tick's anchored-cell counts per bin. With `builders` (banded
 * stromatolites), each bin's growth is also written into its layer record: `builders[bin]` is the
 * species of an anchored cell there this tick, and `colourOf` gives a species' colour when it
 * starts a new layer. `growth` multiplies the accretion rate (the lab's "Mat growth").
 */
export function updateMats(
  habitat: HabitatState,
  anchoredPerBin: Uint16Array,
  dt: number,
  builders?: (string | undefined)[],
  colourOf?: (species: string) => number,
  growth = 1
): void {
  const bins = habitat.matHeight;
  const banded = builders !== undefined && colourOf !== undefined;
  if (banded) ensureBands(habitat);
  for (let bin = 0; bin < bins.length; bin += 1) {
    const anchored = Math.min(MAT_MAX_CELLS_PER_BIN, anchoredPerBin[bin] ?? 0);
    const before = bins[bin];
    if (anchored > 0) bins[bin] = Math.min(MAT_MAX_HEIGHT, before + anchored * MAT_ACCRETION_PER_CELL * growth * dt);
    else if (before > 0) bins[bin] = Math.max(0, before - MAT_EROSION * dt);
    if (!banded || bins[bin] === before) continue;
    if (bins[bin] > before) layDown(habitat, bin, builders[bin], bins[bin] - before, colourOf);
    else erode(habitat, bin, before - bins[bin]);
  }
}

/** Banded stromatolites: a new builder's growth becomes its own layer once it is this thick (px). */
export const MAT_BAND_MIN = 0.5;
/** At most this many layers per bin; past it the two oldest merge (the deepest record blurs). */
export const MAT_MAX_BANDS = 16;
const UNRECORDED = "";

/** Make the band record match the heights (a mat grown before bands were on is one unrecorded layer). */
export function ensureBands(habitat: HabitatState): void {
  const bins = habitat.matHeight.length;
  if (habitat.bands?.length === bins && habitat.pending?.length === bins) return;
  habitat.bands = habitat.matHeight.map((height) => (height > 0 ? [{ species: UNRECORDED, rgb: -1, thickness: height }] : []));
  habitat.pending = new Array<MatBand | null>(bins).fill(null);
}

function layDown(habitat: HabitatState, bin: number, builder: string | undefined, growth: number, colourOf: (species: string) => number): void {
  const layers = habitat.bands![bin];
  const pending = habitat.pending!;
  const top = layers[layers.length - 1];
  if (builder === undefined || (top && top.species === builder)) {
    // The established builder (or growth with no builder recorded) thickens the top layer; a
    // newcomer's unfinished layer is interrupted and joins it.
    const waiting = pending[bin];
    if (waiting && top) {
      top.thickness += waiting.thickness;
      pending[bin] = null;
    }
    if (top) top.thickness += growth;
    else layers.push({ species: builder ?? UNRECORDED, rgb: builder === undefined ? -1 : colourOf(builder), thickness: growth });
    return;
  }
  if (layers.length === 0) {
    layers.push({ species: builder, rgb: colourOf(builder), thickness: growth });
    pending[bin] = null;
    return;
  }
  let waiting = pending[bin];
  if (waiting && waiting.species === builder) waiting.thickness += growth;
  else {
    // A different newcomer: what the last one laid down was too thin to count, so it joins the top layer.
    if (waiting) top.thickness += waiting.thickness;
    waiting = pending[bin] = { species: builder, rgb: colourOf(builder), thickness: growth };
  }
  if (waiting.thickness < MAT_BAND_MIN) return;
  layers.push(waiting);
  pending[bin] = null;
  if (layers.length > MAT_MAX_BANDS) {
    const [a, b] = layers;
    const keep = a.thickness >= b.thickness ? a : b;
    layers.splice(0, 2, { species: keep.species, rgb: keep.rgb, thickness: a.thickness + b.thickness });
  }
}

function erode(habitat: HabitatState, bin: number, loss: number): void {
  const pending = habitat.pending!;
  const waiting = pending[bin];
  if (waiting) {
    const take = Math.min(waiting.thickness, loss);
    waiting.thickness -= take;
    loss -= take;
    if (waiting.thickness <= 1e-9) pending[bin] = null;
  }
  const layers = habitat.bands![bin];
  while (loss > 0 && layers.length > 0) {
    const top = layers[layers.length - 1];
    const take = Math.min(top.thickness, loss);
    top.thickness -= take;
    loss -= take;
    if (top.thickness <= 1e-9) layers.pop();
  }
}

/** Load saved bands, dropping anything malformed (they are a record, never a cause). */
export function normalizeMatBands(raw: unknown, bins: number): Pick<HabitatState, "bands" | "pending"> {
  if (!isRecord(raw) || !Array.isArray(raw.bands) || raw.bands.length !== bins) return {};
  const band = (value: unknown): MatBand | null => {
    if (!isRecord(value)) return null;
    const thickness = typeof value.thickness === "number" && Number.isFinite(value.thickness) ? Math.max(0, Math.min(MAT_MAX_HEIGHT, value.thickness)) : 0;
    if (!(thickness > 0)) return null;
    const rgb = typeof value.rgb === "number" && Number.isFinite(value.rgb) ? Math.max(-1, Math.min(0xffffff, Math.floor(value.rgb))) : -1;
    return { species: typeof value.species === "string" ? value.species : UNRECORDED, rgb, thickness };
  };
  const bands = raw.bands.map((layers) => (Array.isArray(layers) ? layers.map(band).filter((b): b is MatBand => b !== null).slice(-MAT_MAX_BANDS) : []));
  const pending = Array.isArray(raw.pending) && raw.pending.length === bins ? raw.pending.map(band) : new Array<MatBand | null>(bins).fill(null);
  return { bands, pending };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parse a species colour ("#rrggbb") to 0xRRGGBB, or -1. */
export function parseHexColour(colour: string | undefined): number {
  if (typeof colour !== "string" || !/^#[0-9a-fA-F]{6}$/.test(colour)) return -1;
  return parseInt(colour.slice(1), 16);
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
