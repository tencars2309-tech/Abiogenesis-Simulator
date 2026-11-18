// Shared types for the environment fields (WP-30). Logic lives in ./fields.ts.
// state.ts refers to these through inline `import("./env/types")` types so the
// fields add no top-level lines to the hot, shared state module.

/** Field ids: temperature, reductant, oxidant, dissolved organic carbon. */
export type EnvFieldId = 0 | 1 | 2 | 3;

/**
 * Mass bookkeeping for one field, in field units (concentration x grid cells).
 * For every field: stock(t1) - stock(t0) =
 *   emitted + deposited + boundaryIn - consumed - reacted - decayed - boundaryOut
 * up to float32 rounding. For temperature, `decayed` is the net heat lost by
 * relaxing toward ambient (negative when water is warmed toward ambient).
 */
export interface EnvFieldBudget {
  /** Added by built-in sources (vents, seeps). */
  emitted: number;
  /** Added through the public `deposit` API (biology). */
  deposited: number;
  /** Removed through the public `uptake` API (biology). */
  consumed: number;
  /** Removed by the abiotic R + O reaction. */
  reacted: number;
  /** Removed by first-order decay (or relaxation to ambient for T). */
  decayed: number;
  /** Added by exchange with the surrounding ocean (top rows, side columns). */
  boundaryIn: number;
  /** Removed by ocean exchange, plus solute carried out through the sides or top by the flow. */
  boundaryOut: number;
}

/** Tunable chemistry. Saved with the world so slow forcing (WP-32) persists. */
export interface EnvironmentFieldParams {
  /** Ticks between field updates (each update uses the accumulated dt). */
  updateInterval: number;
  /** World px per tick that one unit of flow-field velocity carries a solute (matches food tracers, ~10). */
  advectionScale: number;
  /** Per-tick exchange fraction between neighbouring grid nodes (stable while <= 0.25). */
  diffusionT: number;
  diffusionR: number;
  diffusionO: number;
  diffusionC: number;
  /** Ambient (deep-water) temperature, 0..1. */
  ambientTemperature: number;
  /** Fraction of the excess over ambient that T loses per tick. */
  temperatureRelaxRate: number;
  /** Heat added per tick at a vent mouth per unit of effective vent activity (saturating toward 1). */
  ventHeatRate: number;
  /** Heat added per tick per seep per unit of seep output x activity. */
  seepHeatRate: number;
  /** Reductant added per tick at a vent mouth per unit of effective vent activity (saturating toward 1). */
  ventReductantRate: number;
  /** Reductant added per tick per seep per unit of seep output x activity. */
  seepReductantRate: number;
  /** First-order R decay per tick. */
  reductantDecayRate: number;
  /** Abiotic R + O -> nothing, rate constant per tick (amount = k * R * O * dt). */
  redoxRate: number;
  /** Oxidant concentration of the ocean above the top boundary ("Archean" low by default). */
  topOxygenSupply: number;
  /** Per-tick exchange fraction with the ocean above, in the top row (tapers to 0 over `topExchangeRows`). */
  topExchangeRate: number;
  topExchangeRows: number;
  /** Per-tick exchange fraction with the ocean beside the tank, in the outermost columns (tapers inward). */
  sideExchangeRate: number;
  sideExchangeColumns: number;
  /** Ocean oxidant profile: topOxygenSupply * exp(-depth / scale), depth as a fraction of world height. */
  oceanOxygenDepthScale: number;
  /** First-order C decay per tick. */
  organicDecayRate: number;
  /** Light extinction over the full world height: L = surfaceLight * dayFactor * exp(-k * y / worldHeight). */
  lightAttenuation: number;
  surfaceLight: number;
  /** Day/night multiplier on light, 0..1 (WP-32 drives it). */
  dayFactor: number;
}

/** Persisted form of the fields (`AbiogenesisState.env`). */
export interface EnvironmentFieldsState {
  version: 1;
  width: number;
  height: number;
  /** "f32": exact little-endian float32 (default, resumes bit-exactly). "u16": per-field max-scaled, lossy. */
  encoding: "f32" | "u16";
  updates: number;
  pendingTicks: number;
  params: EnvironmentFieldParams;
  budgets: { T: EnvFieldBudget; R: EnvFieldBudget; O: EnvFieldBudget; C: EnvFieldBudget };
  /** Base64 grids, row-major at flow-field resolution. */
  fields: { T: string; R: string; O: string; C: string };
  /** Per-field scale for the "u16" encoding. */
  scales?: { T: number; R: number; O: number; C: number };
}

/** Read-only live view handed to renderers via the render snapshot. Arrays are reused, never reallocated per tick. */
export interface EnvironmentFieldsView {
  readonly width: number;
  readonly height: number;
  readonly worldWidth: number;
  readonly worldHeight: number;
  readonly temperature: Float32Array;
  readonly reductant: Float32Array;
  readonly oxidant: Float32Array;
  readonly organic: Float32Array;
  /** 1 where the grid node is inside the seabed (no solute lives there). */
  readonly solid: Uint8Array;
  /** Increments on every field update; renderers re-upload textures when it changes. */
  readonly revision: number;
  light(x: number, y: number): number;
}
