// Environment fields (WP-30): the chemistry of the water column.
//
// "A Winogradsky column inside a black smoker" (docs/UPSCALE_PLAN.md 4.1).
// Reductant wells up from vents and seeps, oxidant and light come down from
// above, and where they meet is the productive band.
//
// Grids
//   T temperature, R reductant (H2S/H2/CH4 bundle), O oxidant (O2/sulfate
//   proxy), C dissolved organic carbon. Float32Array, row-major, at the flow
//   field's resolution (classic 120 x 70). Node (i, j) sits at world
//   (i * W / (w - 1), j * H / (h - 1)): the same mapping sim.ts uses to sample
//   flow, so field node i and flow node i are the same point.
//   Values are concentrations, normalised so 1 = undiluted vent fluid (sources
//   saturate toward 1; convergent flow can still pile solute a little above 1,
//   about 2 at the feet of floor seeps in a 1,000-tick classic run).
//   "Mass" means concentration x grid cells (one cell ~ 10.8 x 10.4 px in the
//   classic 1280 x 720 world); deposit/uptake amounts use that unit.
//   Light L is analytic: surfaceLight * dayFactor * exp(-k * y / H). Worlds with
//   solid terrain shade it under rock and add a faint thermal glow at smoker mouths.
//
// Cadence: sim.ts calls step() every tick right after the flow field step; the
// fields update every `updateInterval` ticks (default 2) with the accumulated
// dt. A full update costs ~0.8 ms at 120 x 70, so the average is ~0.4 ms per
// tick. Between updates the arrays hold still; renderers may interpolate.
// Update order: diffuse, advect, sources, reactions + ocean exchange.
//
// Transport
//   Advection is forward (scatter) semi-Lagrangian: every node's content moves
//   along the node's own flow velocity (flow x advectionScale px/tick; default 8,
//   floaty food tracers measure ~10) and is split bilinearly onto the 4 nodes around where it
//   lands. Unlike backward sampling this conserves mass and stays positive,
//   which the mass-balance acceptance check needs; the frozen flow field is not
//   divergence-free, so backward sampling would create and destroy solute.
//   Content that would land in rock stays where it is. Content carried past the
//   sides or the top leaves the tank (booked as boundaryOut): the tank is a
//   window into a larger ocean. Closed walls were tried first and piled solute
//   up 10-15x wherever the (compressible) flow pushes into a wall. Diffusion is
//   explicit flux exchange between neighbouring water nodes (zero flux into
//   rock and through the outer edge), so it also conserves mass.
//
// Boundaries and sources
//   Rock: nodes more than half a cell below the classic seabed (classicFloorY)
//   are solid and hold nothing. Chimneys are not masked (WP-31 owns structure).
//   Ocean exchange: the top `topExchangeRows` rows and the outer
//   `sideExchangeColumns` columns trade water with the surrounding ocean: R and
//   C leak out, T relaxes to ambient, O relaxes to the ocean profile
//   topOxygenSupply * exp(-depth / oceanOxygenDepthScale) (depth 0..1 of the
//   world height). This refills lateral inflow and is the only O source.
//   Vent mouths: T and R, proportional to effective vent activity (same formula
//   as sim.ts) and settings.ventOutput, saturating toward 1.
//   Bottom seeps: R and a little T, proportional to seep output and activity.
//   R + O -> nothing (slow, k R O), R and C decay slowly, T relaxes to ambient.
//   C has no built-in source yet; biology adds it with `deposit`.
//
// Invariants
//   Fields only READ the flow field, vents, seeps and settings. They never
//   write sim state and never draw random numbers, so the classic flow golden
//   and the main random stream are untouched. Pure float math: the same seed and
//   ticks give bit-identical fields.

import { classicFloorY } from "../../world/classicGeometry";
import {
  geometryTerrain,
  geometryVentChemistry,
  geometryVentMouthY,
  geometryVentSpecs,
  isTerrarium,
  type Terrain
} from "../../world/worldGeometry";
import type { AbiogenesisSettings, AbiogenesisState, BottomSeepEmitter, FlowField, Vent } from "../state";
import type {
  EnvFieldBudget,
  EnvFieldId,
  EnvironmentFieldParams,
  EnvironmentFieldsState,
  EnvironmentFieldsView
} from "./types";

export type { EnvFieldBudget, EnvFieldId, EnvironmentFieldParams, EnvironmentFieldsState, EnvironmentFieldsView } from "./types";

export const ENV_T: EnvFieldId = 0;
export const ENV_R: EnvFieldId = 1;
export const ENV_O: EnvFieldId = 2;
export const ENV_C: EnvFieldId = 3;
export const ENV_FIELD_KEYS = ["T", "R", "O", "C"] as const;
/** Light at a fully active smoker mouth, in surface-light units (enough to live on, slowly). */
const VENT_GLOW_LIGHT = 0.08;
const FIELD_COUNT = 4;

export const DEFAULT_ENVIRONMENT_FIELD_PARAMS: Readonly<EnvironmentFieldParams> = Object.freeze({
  updateInterval: 2,
  advectionScale: 8,
  diffusionT: 0.06,
  diffusionR: 0.03,
  diffusionO: 0.03,
  diffusionC: 0.02,
  ambientTemperature: 0.1,
  temperatureRelaxRate: 0.004,
  ventHeatRate: 0.6,
  seepHeatRate: 0.4,
  ventReductantRate: 0.35,
  seepReductantRate: 1.2,
  reductantDecayRate: 0.0004,
  redoxRate: 0.02,
  topOxygenSupply: 0.05,
  topExchangeRate: 0.04,
  topExchangeRows: 3,
  sideExchangeRate: 0.03,
  sideExchangeColumns: 2,
  oceanOxygenDepthScale: 0.35,
  organicDecayRate: 0.0002,
  lightAttenuation: 4.5,
  surfaceLight: 1,
  dayFactor: 1
});

export interface EnvVector {
  x: number;
  y: number;
}

function emptyBudget(): EnvFieldBudget {
  return { emitted: 0, deposited: 0, consumed: 0, reacted: 0, decayed: 0, boundaryIn: 0, boundaryOut: 0 };
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Same formula as `effectiveActivity` in sim.ts (kept private there). Keep in sync. */
export function effectiveVentActivity(vent: Vent): number {
  const drift = vent.drift ?? 1;
  if (vent.pulseTimer <= 0) return clamp(vent.activity * drift, 0.18, 2.85);
  const pulseProgress = 1 - vent.pulseTimer / 120;
  const pulse = Math.sin(clamp(pulseProgress, 0, 1) * Math.PI) * vent.pulseStrength;
  return clamp((vent.activity + pulse) * drift, 0.18, 2.85);
}

/** Seep activity: sim.ts's slow pulse, without the micro-seep flicker. */
function seepActivity(seep: BottomSeepEmitter, ticks: number): number {
  const slowPulse = 0.86 + Math.sin(ticks * 0.006 + seep.pulsePhase) * 0.14;
  return clamp(seep.activity * slowPulse, 0.08, 1.45);
}

export class EnvironmentFields implements EnvironmentFieldsView {
  width = 0;
  height = 0;
  worldWidth = 1;
  worldHeight = 1;
  revision = 0;
  /** Field updates applied since the world began (saved). */
  updates = 0;
  /** Ticks accumulated toward the next update (saved, so resumes stay exact). */
  pendingTicks = 0;
  params: EnvironmentFieldParams = { ...DEFAULT_ENVIRONMENT_FIELD_PARAMS };
  temperature = new Float32Array(0);
  reductant = new Float32Array(0);
  oxidant = new Float32Array(0);
  organic = new Float32Array(0);
  solid = new Uint8Array(0);
  /** Indexed by EnvFieldId. Same arrays as temperature/reductant/oxidant/organic. */
  grids: Float32Array[] = [];
  budgets: EnvFieldBudget[] = [emptyBudget(), emptyBudget(), emptyBudget(), emptyBudget()];

  private variant = "";
  /** Solid terrain (terrarium), or null: the rock mask, shade and vent glow come from it. */
  private terrain: Terrain | null = null;
  /** Thermal glow sources: x, y, power per glowing vent (static geometry, so resumes stay exact). */
  private glow = new Float64Array(0);
  private glowRadiusSq = 1;
  /** Post-diffusion copy of each field, the advection source. */
  private scratches: Float32Array[] = [];
  /** Advection targets per field (float64, one extra slot = outflow sink). */
  private accumulators: Float64Array[] = [];
  /** Per node: bit 1 = diffusion link to the right neighbour, bit 2 = to the node below (both water). */
  private links = new Uint8Array(0);
  /** Water node index to deposit into for each node: itself if water, else the first water node above. -1 if none. */
  private lift = new Int32Array(0);
  /** Per node: 4 splat targets and weights for the current tick. */
  private splatTarget = new Int32Array(0);
  private splatWeight = new Float64Array(0);
  private readonly cornerIndex = new Int32Array(4);
  private readonly cornerWeight = new Float64Array(4);
  private cellWidth = 1;
  private cellHeight = 1;

  constructor(settings: AbiogenesisSettings, flowField: FlowField) {
    this.syncLayout(settings, flowField);
  }

  // ---- Layout ---------------------------------------------------------------

  /**
   * Matches the grid to the flow field and the rock mask to the world. Keeps
   * contents when only the world size or variant changed (the grid stretches
   * with the world, like the flow field); resets when grid dimensions change.
   */
  syncLayout(settings: AbiogenesisSettings, flowField: FlowField): void {
    const width = Math.max(2, flowField.width | 0);
    const height = Math.max(2, flowField.height | 0);
    const worldWidth = Math.max(1, settings.worldWidth);
    const worldHeight = Math.max(1, settings.worldHeight);
    const variant = settings.environmentVariant;
    const resized = width !== this.width || height !== this.height;
    if (!resized && worldWidth === this.worldWidth && worldHeight === this.worldHeight && variant === this.variant) return;

    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;
    this.variant = variant;
    this.cellWidth = worldWidth / (width - 1);
    this.cellHeight = worldHeight / (height - 1);
    if (resized) {
      this.width = width;
      this.height = height;
      const count = width * height;
      this.temperature = new Float32Array(count);
      this.reductant = new Float32Array(count);
      this.oxidant = new Float32Array(count);
      this.organic = new Float32Array(count);
      this.grids = [this.temperature, this.reductant, this.oxidant, this.organic];
      this.solid = new Uint8Array(count);
      this.scratches = [0, 1, 2, 3].map(() => new Float32Array(count));
      this.accumulators = [0, 1, 2, 3].map(() => new Float64Array(count + 1));
      this.links = new Uint8Array(count);
      this.lift = new Int32Array(count);
      this.splatTarget = new Int32Array(count * 4);
      this.splatWeight = new Float64Array(count * 4);
    }
    this.buildRockMask();
    if (resized) this.fillInitial();
    else this.clearRock();
  }

  private buildRockMask(): void {
    const { width, height, solid, lift } = this;
    const classic = this.variant === "classic";
    const terrain = geometryTerrain(this.variant, this.worldWidth, this.worldHeight);
    this.terrain = terrain;
    this.buildGlow();
    for (let i = 0; i < width; i += 1) {
      const floorY = classic ? classicFloorY(i * this.cellWidth, this.worldWidth, this.worldHeight) : Number.POSITIVE_INFINITY;
      for (let j = 0; j < height; j += 1) {
        // The top row is always water so the column can exchange with the ocean.
        // Sediment is porous: its nodes hold porewater (no current reaches them, so solute only diffuses).
        if (terrain) {
          const x = i * this.cellWidth;
          const y = j * this.cellHeight;
          solid[j * width + i] = j > 0 && terrain.distance(x, y) < 0 && !terrain.inSediment(x, y) ? 1 : 0;
        }
        else solid[j * width + i] = j > 0 && j * this.cellHeight - floorY > this.cellHeight * 0.5 ? 1 : 0;
      }
      let lastWater = -1;
      for (let j = 0; j < height; j += 1) {
        const index = j * width + i;
        if (!solid[index]) lastWater = index;
        lift[index] = solid[index] ? lastWater : index;
      }
    }
    const links = this.links;
    for (let j = 0; j < height; j += 1) {
      for (let i = 0; i < width; i += 1) {
        const index = j * width + i;
        let link = 0;
        if (!solid[index]) {
          if (i + 1 < width && !solid[index + 1]) link |= 1;
          if (j + 1 < height && !solid[index + width]) link |= 2;
        }
        links[index] = link;
      }
    }
  }

  /** Smoker mouths glow faintly (thermal radiation): a second, tiny light source in the dark. */
  private buildGlow(): void {
    const sources: number[] = [];
    if (this.terrain) {
      geometryVentSpecs(this.variant).forEach((spec, index) => {
        const power = geometryVentChemistry(this.variant, index).glow * spec.activity * VENT_GLOW_LIGHT;
        if (!(power > 0)) return;
        sources.push((spec.x + spec.lean) * this.worldWidth, geometryVentMouthY(this.variant, spec, this.worldWidth, this.worldHeight), power);
      });
    }
    this.glow = Float64Array.from(sources);
    const radius = 0.035 * this.worldWidth;
    this.glowRadiusSq = Math.max(1, 2 * radius * radius);
  }

  /** Moves anything left in newly solid nodes out through the boundary budget. */
  private clearRock(): void {
    for (let f = 0; f < FIELD_COUNT; f += 1) {
      const grid = this.grids[f];
      for (let index = 0; index < grid.length; index += 1) {
        if (this.solid[index] && grid[index] !== 0) {
          this.budgets[f].boundaryOut += grid[index];
          grid[index] = 0;
        }
      }
    }
  }

  private fillInitial(): void {
    const { solid } = this;
    const ambient = this.params.ambientTemperature;
    for (let index = 0; index < solid.length; index += 1) {
      const water = solid[index] ? 0 : 1;
      this.temperature[index] = ambient * water;
      this.reductant[index] = 0;
      this.oxidant[index] = this.oceanOxygen((index / this.width) | 0) * water;
      this.organic[index] = 0;
    }
  }

  /** Fresh fields (new or cleared world): default params, zeroed budgets. */
  reset(settings?: AbiogenesisSettings, flowField?: FlowField): void {
    this.params = { ...DEFAULT_ENVIRONMENT_FIELD_PARAMS };
    if (settings && flowField) this.syncLayout(settings, flowField);
    this.fillInitial();
    this.budgets = [emptyBudget(), emptyBudget(), emptyBudget(), emptyBudget()];
    this.updates = 0;
    this.pendingTicks = 0;
    this.revision += 1;
  }

  // ---- Update ---------------------------------------------------------------

  /**
   * Called every sim tick. Accumulates time and runs one field update every
   * `updateInterval` ticks with the accumulated dt. Reads state; never writes it.
   */
  step(state: AbiogenesisState, settings: AbiogenesisSettings, dt: number): void {
    if (settings.environmentFieldsEnabled === false || !(dt > 0)) return;
    this.pendingTicks += dt;
    if (this.pendingTicks < Math.max(1, this.params.updateInterval)) return;
    const elapsed = this.pendingTicks;
    this.pendingTicks = 0;
    this.update(state, settings, elapsed);
  }

  /** One field update covering `dt` ticks. */
  update(state: AbiogenesisState, settings: AbiogenesisSettings, dt: number): void {
    this.syncLayout(settings, state.flowField);
    const p = this.params;
    this.buildSplat(state.flowField, dt);
    this.diffuse(ENV_T, p.diffusionT * dt);
    this.diffuse(ENV_R, p.diffusionR * dt);
    this.diffuse(ENV_O, p.diffusionO * dt);
    this.diffuse(ENV_C, p.diffusionC * dt);
    this.advectAll();
    this.applySources(state, settings, dt);
    this.applyReactions(dt);
    this.updates += 1;
    this.revision += 1;
  }

  /** Precomputes where each water node's content lands this tick (shared by all fields). */
  private buildSplat(flow: FlowField, dt: number): void {
    const { width, height, solid, splatTarget, splatWeight } = this;
    const scaleX = (this.params.advectionScale * dt) / this.cellWidth;
    const scaleY = (this.params.advectionScale * dt) / this.cellHeight;
    const maxX = width - 1;
    const maxY = height - 1;
    const vx = flow.vx;
    const vy = flow.vy;
    for (let j = 0; j < height; j += 1) {
      for (let i = 0; i < width; i += 1) {
        const index = j * width + i;
        const base = index * 4;
        if (solid[index]) {
          splatTarget[base] = index;
          splatWeight[base] = 0;
          continue;
        }
        // Landing point in grid units. Past the sides or the top = outflow to the
        // open ocean (target -1); below the grid = the floor (clamped).
        const px = clamp(i + (vx[index] || 0) * scaleX, -1, width);
        const py = clamp(j + (vy[index] || 0) * scaleY, -1, maxY);
        const x0 = Math.min(maxX, Math.floor(px));
        const y0 = Math.min(maxY - 1, Math.floor(py));
        const tx = px - x0;
        const ty = py - y0;
        const w00 = (1 - tx) * (1 - ty);
        const w10 = tx * (1 - ty);
        const w01 = (1 - tx) * ty;
        splatTarget[base] = this.landingNode(x0, y0, index);
        splatTarget[base + 1] = this.landingNode(x0 + 1, y0, index);
        splatTarget[base + 2] = this.landingNode(x0, y0 + 1, index);
        splatTarget[base + 3] = this.landingNode(x0 + 1, y0 + 1, index);
        splatWeight[base] = w00;
        splatWeight[base + 1] = w10;
        splatWeight[base + 2] = w01;
        splatWeight[base + 3] = 1 - w00 - w10 - w01;
      }
    }
  }

  /** Node that receives content landing at grid (i, j): the outflow sink (index count) if it left the domain, the source if (i, j) is rock. */
  private landingNode(i: number, j: number, source: number): number {
    if (i < 0 || i >= this.width || j < 0) return this.width * this.height;
    const index = j * this.width + i;
    return this.solid[index] ? source : index;
  }

  /** Explicit diffusion of one field into its scratch buffer: flux between linked water neighbours only. */
  private diffuse(field: EnvFieldId, exchange: number): void {
    const grid = this.grids[field];
    const out = this.scratches[field];
    const { width, links } = this;
    const k = clamp(exchange, 0, 0.24);
    out.set(grid);
    if (k <= 0) return;
    const count = grid.length;
    for (let index = 0; index < count; index += 1) {
      const link = links[index];
      if (link === 0) continue;
      const value = grid[index];
      if (link & 1) {
        const flux = k * (value - grid[index + 1]);
        out[index] -= flux;
        out[index + 1] += flux;
      }
      if (link & 2) {
        const flux = k * (value - grid[index + width]);
        out[index] -= flux;
        out[index + width] += flux;
      }
    }
  }

  /**
   * Forward advection of all four fields at once (scratch -> float64 accumulators
   * -> grids), sharing the precomputed landing targets. Target `count` is the
   * outflow sink; what lands there is booked as boundaryOut.
   */
  private advectAll(): void {
    const { splatTarget, splatWeight, solid } = this;
    const [sT, sR, sO, sC] = this.scratches;
    const [aT, aR, aO, aC] = this.accumulators;
    const count = sT.length;
    aT.fill(0);
    aR.fill(0);
    aO.fill(0);
    aC.fill(0);
    for (let index = 0; index < count; index += 1) {
      if (solid[index]) continue;
      const base = index * 4;
      const t0 = splatTarget[base];
      const t1 = splatTarget[base + 1];
      const t2 = splatTarget[base + 2];
      const t3 = splatTarget[base + 3];
      const w0 = splatWeight[base];
      const w1 = splatWeight[base + 1];
      const w2 = splatWeight[base + 2];
      const w3 = splatWeight[base + 3];
      let v = sT[index];
      aT[t0] += v * w0;
      aT[t1] += v * w1;
      aT[t2] += v * w2;
      aT[t3] += v * w3;
      v = sR[index];
      aR[t0] += v * w0;
      aR[t1] += v * w1;
      aR[t2] += v * w2;
      aR[t3] += v * w3;
      v = sO[index];
      aO[t0] += v * w0;
      aO[t1] += v * w1;
      aO[t2] += v * w2;
      aO[t3] += v * w3;
      v = sC[index];
      aC[t0] += v * w0;
      aC[t1] += v * w1;
      aC[t2] += v * w2;
      aC[t3] += v * w3;
    }
    for (let f = 0; f < FIELD_COUNT; f += 1) {
      const grid = this.grids[f];
      const accumulator = this.accumulators[f];
      for (let index = 0; index < count; index += 1) grid[index] = accumulator[index];
      this.budgets[f].boundaryOut += accumulator[count];
    }
  }
  private applySources(state: AbiogenesisState, settings: AbiogenesisSettings, dt: number): void {
    const p = this.params;
    const variant = settings.environmentVariant;
    const fromGeometry = variant === "classic" || isTerrarium(variant);
    const specs = geometryVentSpecs(variant);
    const ventOutput = Math.max(0, settings.ventOutput);
    for (const vent of state.vents) {
      const activity = effectiveVentActivity(vent) * ventOutput;
      if (!(activity > 0)) continue;
      const lean = fromGeometry ? (specs[vent.id - 1]?.lean ?? 0) : 0;
      const x = vent.x + lean * this.worldWidth;
      // Emit just above the mouth so the jet carries it away instead of the chimney top.
      const y = vent.y - this.cellHeight * 0.5;
      // Black smokers are hot; alkaline towers are warm and hydrogen-rich.
      const chemistry = geometryVentChemistry(variant, vent.id - 1);
      this.emit(ENV_T, x, y, p.ventHeatRate * chemistry.heat * activity * dt);
      this.emit(ENV_R, x, y, p.ventReductantRate * chemistry.reductant * activity * dt);
    }
    if (settings.bottomSeepsEnabled && settings.bottomSeepOutput > 0) {
      const ticks = state.elapsedTicks;
      const outputScale = settings.bottomSeepOutput;
      for (const seep of state.bottomSeeps) {
        const strength = seep.output * seepActivity(seep, ticks) * outputScale * dt;
        if (!(strength > 0)) continue;
        // Cold seeps (methane) leak reductant without heat.
        const heat = seep.id.startsWith("cold") ? 0 : p.seepHeatRate * strength;
        const reductant = p.seepReductantRate * strength;
        // Seeps rise through the sediment: they feed its porewater first, and the water above by diffusion.
        const terrain = this.terrain;
        if (seep.x2 === undefined || seep.y2 === undefined) {
          const y = seep.y + (terrain ? terrain.sedimentDepth(seep.x) * 0.6 : 0);
          this.emit(ENV_T, seep.x, y, heat);
          this.emit(ENV_R, seep.x, y, reductant);
        } else {
          // Crack and band seeps leak along their whole segment.
          for (let s = 0; s < 3; s += 1) {
            const t = (s + 0.5) / 3;
            const x = seep.x + (seep.x2 - seep.x) * t;
            const y = seep.y + (seep.y2 - seep.y) * t + (terrain ? terrain.sedimentDepth(x) * 0.6 : 0);
            this.emit(ENV_T, x, y, heat / 3);
            this.emit(ENV_R, x, y, reductant / 3);
          }
        }
      }
    }
  }

  /** Saturating source: each receiving node gains weight * amount * (1 - c), so values approach 1. */
  private emit(field: EnvFieldId, x: number, y: number, amount: number): void {
    if (!(amount > 0)) return;
    const grid = this.grids[field];
    const budget = this.budgets[field];
    this.locateCorners(x, y);
    for (let k = 0; k < 4; k += 1) {
      const target = this.lift[this.cornerIndex[k]];
      if (target < 0) continue;
      const before = grid[target];
      const room = 1 - before;
      if (room <= 0) continue;
      grid[target] = before + this.cornerWeight[k] * amount * room;
      budget.emitted += grid[target] - before;
    }
  }

  private applyReactions(dt: number): void {
    const p = this.params;
    const { width, solid } = this;
    const T = this.temperature;
    const R = this.reductant;
    const O = this.oxidant;
    const C = this.organic;
    const bT = this.budgets[ENV_T];
    const bR = this.budgets[ENV_R];
    const bO = this.budgets[ENV_O];
    const bC = this.budgets[ENV_C];
    const ambient = p.ambientTemperature;
    const relax = clamp(p.temperatureRelaxRate * dt, 0, 1);
    const redox = Math.max(0, p.redoxRate * dt);
    const rDecay = clamp(p.reductantDecayRate * dt, 0, 1);
    const cDecay = clamp(p.organicDecayRate * dt, 0, 1);
    const exchangeRows = Math.max(0, Math.min(this.height, Math.round(p.topExchangeRows)));
    const sideColumns = Math.max(0, Math.min(width >> 1, Math.round(p.sideExchangeColumns)));
    let tDecayed = 0;
    let reacted = 0;
    let rDecayed = 0;
    let cDecayed = 0;
    for (let index = 0; index < T.length; index += 1) {
      if (solid[index]) continue;
      // Temperature relaxes toward ambient (signed: cold water warms).
      const t = T[index];
      const tNext = Math.fround(t - (t - ambient) * relax);
      tDecayed += t - tNext;
      T[index] = tNext;

      let r = R[index];
      let o = O[index];
      if (r > 0 && o > 0) {
        const amount = Math.min(redox * r * o, r, o);
        const rNext = Math.fround(r - amount);
        const oNext = Math.fround(o - amount);
        reacted += r - rNext;
        bO.reacted += o - oNext;
        r = rNext;
        o = oNext;
        R[index] = r;
        O[index] = o;
      }
      if (r > 0) {
        const rNext = Math.fround(r - r * rDecay);
        rDecayed += r - rNext;
        R[index] = rNext;
      }
      const c = C[index];
      if (c > 0) {
        const cNext = Math.fround(c - c * cDecay);
        cDecayed += c - cNext;
        C[index] = cNext;
      }

      const row = (index / width) | 0;
      const column = index - row * width;
      if (row < exchangeRows || column < sideColumns || column >= width - sideColumns) {
        this.exchangeWithOcean(index, row, column, exchangeRows, sideColumns, dt);
      }
    }
    bT.decayed += tDecayed;
    bR.reacted += reacted;
    bR.decayed += rDecayed;
    bC.decayed += cDecayed;
  }

  /**
   * The tank is a window into a larger ocean. The top rows and the side columns
   * trade water with it: R and C leave, T relaxes toward ambient and O toward
   * the ocean profile (topOxygenSupply at the surface, fading with depth).
   */
  private exchangeWithOcean(index: number, row: number, column: number, rows: number, columns: number, dt: number): void {
    const p = this.params;
    const top = rows > 0 && row < rows ? p.topExchangeRate * (1 - row / rows) : 0;
    const edge = Math.min(column, this.width - 1 - column);
    const side = columns > 0 && edge < columns ? p.sideExchangeRate * (1 - edge / columns) : 0;
    const rate = clamp(Math.max(top, side) * dt, 0, 1);
    if (rate <= 0) return;
    this.relaxToward(ENV_T, index, p.ambientTemperature, rate);
    this.relaxToward(ENV_R, index, 0, rate);
    this.relaxToward(ENV_O, index, this.oceanOxygen(row), rate);
    this.relaxToward(ENV_C, index, 0, rate);
  }

  /** Oxidant of the surrounding ocean at grid row `row`. */
  private oceanOxygen(row: number): number {
    const p = this.params;
    const depth = row / Math.max(1, this.height - 1);
    return p.topOxygenSupply * Math.exp(-depth / Math.max(0.01, p.oceanOxygenDepthScale));
  }

  private relaxToward(field: EnvFieldId, index: number, target: number, rate: number): void {
    const grid = this.grids[field];
    const before = grid[index];
    const after = Math.fround(before + (target - before) * rate);
    grid[index] = after;
    const delta = after - before;
    if (delta > 0) this.budgets[field].boundaryIn += delta;
    else this.budgets[field].boundaryOut -= delta;
  }

  // ---- Public API for biology (world coordinates, bilinear, non-allocating) --

  /** Bilinear concentration at world (x, y). */
  sample(field: EnvFieldId, x: number, y: number): number {
    const grid = this.grids[field];
    const { width } = this;
    const gx = clamp((x / this.worldWidth) * (width - 1), 0, width - 1);
    const gy = clamp((y / this.worldHeight) * (this.height - 1), 0, this.height - 1);
    const x0 = Math.min(width - 2, Math.floor(gx));
    const y0 = Math.min(this.height - 2, Math.floor(gy));
    const tx = gx - x0;
    const ty = gy - y0;
    const i00 = y0 * width + x0;
    const top = grid[i00] + (grid[i00 + 1] - grid[i00]) * tx;
    const bottom = grid[i00 + width] + (grid[i00 + width + 1] - grid[i00 + width]) * tx;
    return top + (bottom - top) * ty;
  }

  /** Spatial gradient at world (x, y) in concentration per world px. Writes into `out` and returns it. */
  gradient(field: EnvFieldId, x: number, y: number, out: EnvVector): EnvVector {
    const grid = this.grids[field];
    const { width } = this;
    const gx = clamp((x / this.worldWidth) * (width - 1), 0, width - 1);
    const gy = clamp((y / this.worldHeight) * (this.height - 1), 0, this.height - 1);
    const x0 = Math.min(width - 2, Math.floor(gx));
    const y0 = Math.min(this.height - 2, Math.floor(gy));
    const tx = gx - x0;
    const ty = gy - y0;
    const i00 = y0 * width + x0;
    const v00 = grid[i00];
    const v10 = grid[i00 + 1];
    const v01 = grid[i00 + width];
    const v11 = grid[i00 + width + 1];
    out.x = ((v10 - v00) * (1 - ty) + (v11 - v01) * ty) / this.cellWidth;
    out.y = ((v01 - v00) * (1 - tx) + (v11 - v10) * tx) / this.cellHeight;
    return out;
  }

  /** Adds `amount` (mass units) at world (x, y), spread bilinearly. Rock nodes pass it to the water above. */
  deposit(field: EnvFieldId, x: number, y: number, amount: number): void {
    if (!(amount > 0)) return;
    const grid = this.grids[field];
    const budget = this.budgets[field];
    this.locateCorners(x, y);
    for (let k = 0; k < 4; k += 1) {
      const target = this.lift[this.cornerIndex[k]];
      const weight = this.cornerWeight[k];
      if (target < 0 || weight <= 0) continue;
      const before = grid[target];
      grid[target] = before + weight * amount;
      budget.deposited += grid[target] - before;
    }
  }

  /** Removes up to `amount` (mass units) around world (x, y). Returns what was actually taken. */
  uptake(field: EnvFieldId, x: number, y: number, amount: number): number {
    if (!(amount > 0)) return 0;
    const grid = this.grids[field];
    let taken = 0;
    this.locateCorners(x, y);
    for (let k = 0; k < 4; k += 1) {
      const index = this.cornerIndex[k];
      const weight = this.cornerWeight[k];
      const before = grid[index];
      if (weight <= 0 || before <= 0) continue;
      const after = Math.fround(Math.max(0, before - weight * amount));
      grid[index] = after;
      taken += before - after;
    }
    this.budgets[field].consumed += taken;
    return taken;
  }

  /**
   * Concentration in the water at world (x, y): like `sample`, but rock nodes (which hold nothing)
   * are left out and the water nodes' weights rescaled. A cell resting against rock reads the water
   * it touches, not an average with the rock. (Food web overhaul: used in producer-first worlds.)
   */
  sampleWater(field: EnvFieldId, x: number, y: number): number {
    const grid = this.grids[field];
    const solid = this.solid;
    this.locateCorners(x, y);
    let sum = 0;
    let total = 0;
    for (let k = 0; k < 4; k += 1) {
      const index = this.cornerIndex[k];
      if (solid[index]) continue;
      sum += grid[index] * this.cornerWeight[k];
      total += this.cornerWeight[k];
    }
    return total > 0 ? sum / total : 0;
  }

  /** Like `uptake`, but the request is shared among the water nodes only (see `sampleWater`). */
  uptakeWater(field: EnvFieldId, x: number, y: number, amount: number): number {
    if (!(amount > 0)) return 0;
    const grid = this.grids[field];
    const solid = this.solid;
    this.locateCorners(x, y);
    let total = 0;
    for (let k = 0; k < 4; k += 1) if (!solid[this.cornerIndex[k]]) total += this.cornerWeight[k];
    if (!(total > 0)) return 0;
    let taken = 0;
    for (let k = 0; k < 4; k += 1) {
      const index = this.cornerIndex[k];
      const before = grid[index];
      if (solid[index] || this.cornerWeight[k] <= 0 || before <= 0) continue;
      const after = Math.fround(Math.max(0, before - (this.cornerWeight[k] / total) * amount));
      grid[index] = after;
      taken += before - after;
    }
    this.budgets[field].consumed += taken;
    return taken;
  }

  /** Light at world (x, y), 0..1. */
  light(x: number, y: number): number {
    const p = this.params;
    const depth = clamp(y / this.worldHeight, 0, 1);
    const sun = p.surfaceLight * p.dayFactor * Math.exp(-p.lightAttenuation * depth);
    const terrain = this.terrain;
    if (!terrain) return sun;
    // Rock shades the water under it; smoker mouths add a dim glow that never sets.
    let light = sun * terrain.sky(x, y);
    const glow = this.glow;
    for (let o = 0; o < glow.length; o += 3) {
      const dx = x - glow[o];
      const dy = y - glow[o + 1];
      light += glow[o + 2] * Math.exp(-(dx * dx + dy * dy) / this.glowRadiusSq);
    }
    return light;
  }

  /** Total stock (mass units) of a field over all water nodes. */
  total(field: EnvFieldId): number {
    const grid = this.grids[field];
    let sum = 0;
    for (let index = 0; index < grid.length; index += 1) sum += grid[index];
    return sum;
  }

  /** Mean concentration over the water nodes in a world-space rectangle (diagnostics/metrics). */
  meanIn(field: EnvFieldId, x0: number, y0: number, x1: number, y1: number): number {
    const grid = this.grids[field];
    const i0 = Math.max(0, Math.ceil((x0 / this.worldWidth) * (this.width - 1)));
    const i1 = Math.min(this.width - 1, Math.floor((x1 / this.worldWidth) * (this.width - 1)));
    const j0 = Math.max(0, Math.ceil((y0 / this.worldHeight) * (this.height - 1)));
    const j1 = Math.min(this.height - 1, Math.floor((y1 / this.worldHeight) * (this.height - 1)));
    let sum = 0;
    let count = 0;
    for (let j = j0; j <= j1; j += 1) {
      for (let i = i0; i <= i1; i += 1) {
        const index = j * this.width + i;
        if (this.solid[index]) continue;
        sum += grid[index];
        count += 1;
      }
    }
    return count > 0 ? sum / count : 0;
  }

  /** Writes a field into a byte texture: q = round(clamp(v / scale, 0, 1) * 255). For the snapshot codec. */
  quantizeToBytes(field: EnvFieldId, out: Uint8Array, scale = 1): Uint8Array {
    const grid = this.grids[field];
    const inverse = scale > 0 ? 255 / scale : 0;
    const count = Math.min(out.length, grid.length);
    for (let index = 0; index < count; index += 1) {
      const value = grid[index] * inverse;
      out[index] = value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
    }
    return out;
  }

  /** Fills cornerIndex/cornerWeight with the 4 bilinear nodes around world (x, y). */
  private locateCorners(x: number, y: number): void {
    const { width } = this;
    const gx = clamp((x / this.worldWidth) * (width - 1), 0, width - 1);
    const gy = clamp((y / this.worldHeight) * (this.height - 1), 0, this.height - 1);
    const x0 = Math.min(width - 2, Math.floor(gx));
    const y0 = Math.min(this.height - 2, Math.floor(gy));
    const tx = gx - x0;
    const ty = gy - y0;
    const i00 = y0 * width + x0;
    const index = this.cornerIndex;
    const weight = this.cornerWeight;
    index[0] = i00;
    index[1] = i00 + 1;
    index[2] = i00 + width;
    index[3] = i00 + width + 1;
    weight[0] = (1 - tx) * (1 - ty);
    weight[1] = tx * (1 - ty);
    weight[2] = (1 - tx) * ty;
    weight[3] = tx * ty;
  }

  // ---- Persistence ----------------------------------------------------------

  /**
   * The live object rides on the render snapshot, and legacy servers
   * (server/cloud-runner.ts, live-control-bridge.ts) JSON.stringify spread
   * snapshots. Omit it there instead of dumping every internal buffer; the
   * persisted form is `serialize()`, written to `state.env` by getStateSnapshot().
   */
  toJSON(): undefined {
    return undefined;
  }

  /** Persisted form. "f32" (default) is exact, so a resumed world continues bit-identically. */
  serialize(encoding: "f32" | "u16" = "f32"): EnvironmentFieldsState {
    const scales = { T: 0, R: 0, O: 0, C: 0 };
    const fields = { T: "", R: "", O: "", C: "" };
    for (let f = 0; f < FIELD_COUNT; f += 1) {
      const key = ENV_FIELD_KEYS[f];
      const grid = this.grids[f];
      if (encoding === "u16") {
        let max = 0;
        for (let index = 0; index < grid.length; index += 1) if (grid[index] > max) max = grid[index];
        scales[key] = max;
        const bytes = new Uint8Array(grid.length * 2);
        const view = new DataView(bytes.buffer);
        const inverse = max > 0 ? 65535 / max : 0;
        for (let index = 0; index < grid.length; index += 1) {
          view.setUint16(index * 2, Math.round(clamp(grid[index] * inverse, 0, 65535)), true);
        }
        fields[key] = encodeBase64(bytes);
      } else {
        const bytes = new Uint8Array(grid.length * 4);
        const view = new DataView(bytes.buffer);
        for (let index = 0; index < grid.length; index += 1) view.setFloat32(index * 4, grid[index], true);
        fields[key] = encodeBase64(bytes);
      }
    }
    return {
      version: 1,
      width: this.width,
      height: this.height,
      encoding,
      updates: this.updates,
      pendingTicks: this.pendingTicks,
      params: { ...this.params },
      budgets: {
        T: { ...this.budgets[ENV_T] },
        R: { ...this.budgets[ENV_R] },
        O: { ...this.budgets[ENV_O] },
        C: { ...this.budgets[ENV_C] }
      },
      fields,
      ...(encoding === "u16" ? { scales } : {})
    };
  }

  /**
   * Restores saved fields. Missing, malformed or differently sized data (old
   * saves) gives fresh fields instead of failing the load.
   */
  restore(saved: unknown, settings: AbiogenesisSettings, flowField: FlowField): void {
    this.syncLayout(settings, flowField);
    this.reset();
    if (!saved || typeof saved !== "object") return;
    const raw = saved as Partial<EnvironmentFieldsState>;
    if (raw.version !== 1 || raw.width !== this.width || raw.height !== this.height) return;
    const encoding = raw.encoding === "u16" ? "u16" : "f32";
    const fields = raw.fields;
    if (!fields || typeof fields !== "object") return;
    const decoded: Float32Array[] = [];
    for (let f = 0; f < FIELD_COUNT; f += 1) {
      const key = ENV_FIELD_KEYS[f];
      const text = (fields as Record<string, unknown>)[key];
      if (typeof text !== "string") return;
      let bytes: Uint8Array;
      try {
        bytes = decodeBase64(text);
      } catch {
        return;
      }
      const count = this.width * this.height;
      const grid = new Float32Array(count);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (encoding === "u16") {
        if (bytes.length !== count * 2) return;
        const scale = finite((raw.scales as Record<string, unknown> | undefined)?.[key], 0);
        for (let index = 0; index < count; index += 1) grid[index] = (view.getUint16(index * 2, true) / 65535) * scale;
      } else {
        if (bytes.length !== count * 4) return;
        for (let index = 0; index < count; index += 1) {
          const value = view.getFloat32(index * 4, true);
          grid[index] = Number.isFinite(value) && value > 0 ? value : 0;
        }
      }
      decoded.push(grid);
    }
    for (let f = 0; f < FIELD_COUNT; f += 1) this.grids[f].set(decoded[f]);
    this.clearRock();
    const params = raw.params as Record<string, unknown> | undefined;
    for (const key of Object.keys(DEFAULT_ENVIRONMENT_FIELD_PARAMS) as (keyof EnvironmentFieldParams)[]) {
      this.params[key] = finite(params?.[key], DEFAULT_ENVIRONMENT_FIELD_PARAMS[key]);
    }
    const budgets = raw.budgets as Record<string, unknown> | undefined;
    for (let f = 0; f < FIELD_COUNT; f += 1) {
      const source = budgets?.[ENV_FIELD_KEYS[f]] as Record<string, unknown> | undefined;
      const budget = this.budgets[f];
      for (const key of Object.keys(budget) as (keyof EnvFieldBudget)[]) budget[key] = finite(source?.[key], 0);
    }
    this.updates = Math.max(0, Math.floor(finite(raw.updates, 0)));
    this.pendingTicks = Math.max(0, finite(raw.pendingTicks, 0));
    this.revision += 1;
  }
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

// ---- Base64 (no dependencies; identical in browsers, workers and Node) ------

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let index = 0; index < BASE64_ALPHABET.length; index += 1) table[BASE64_ALPHABET.charCodeAt(index)] = index;
  return table;
})();

export function encodeBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let chunk = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = index + 1 < bytes.length ? bytes[index + 1] : 0;
    const c = index + 2 < bytes.length ? bytes[index + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    chunk +=
      BASE64_ALPHABET[(triple >> 18) & 63] +
      BASE64_ALPHABET[(triple >> 12) & 63] +
      (index + 1 < bytes.length ? BASE64_ALPHABET[(triple >> 6) & 63] : "=") +
      (index + 2 < bytes.length ? BASE64_ALPHABET[triple & 63] : "=");
    if (chunk.length >= 4096) {
      parts.push(chunk);
      chunk = "";
    }
  }
  parts.push(chunk);
  return parts.join("");
}

export function decodeBase64(text: string): Uint8Array {
  if (text.length % 4 !== 0) throw new Error("invalid base64 length");
  const padding = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - padding);
  let out = 0;
  for (let index = 0; index < text.length; index += 4) {
    let triple = 0;
    for (let k = 0; k < 4; k += 1) {
      const code = text.charCodeAt(index + k);
      const value = code === 61 ? 0 : code < 128 ? BASE64_LOOKUP[code] : -1;
      if (value < 0) throw new Error("invalid base64 character");
      triple = (triple << 6) | value;
    }
    if (out < bytes.length) bytes[out++] = (triple >> 16) & 255;
    if (out < bytes.length) bytes[out++] = (triple >> 8) & 255;
    if (out < bytes.length) bytes[out++] = triple & 255;
  }
  return bytes;
}
