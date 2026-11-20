// Terrarium world geometry: a vent field with real relief.
//
// The classic tank is one gentle seabed. The terrarium is a cross-section through
// a hydrothermal field with distinct places to live, each with its own energy:
//
//   sunlit shelf      a high plateau on the left that reaches into lit water
//                     (light is the only income up there: the phototroph niche)
//   cliff cave        under the shelf's awning: shaded, sheltered from the
//                     current, with a small vent whose plume pools under the roof
//   smoker mound      tall black smokers: hot, reductant-rich, strong jets, and a
//                     faint thermal glow (real vents emit dim light)
//   trench            the deepest pocket, half roofed: marine snow collects, the
//                     water goes anoxic, and a cold seep leaks reductant without heat
//   alkaline terrace  pale carbonate towers under a rock flange ("Lost City"):
//                     warm, gentle, hydrogen-rich, porous. Life begins here.
//
// Rock is solid. The terrain is a signed distance field (px, > 0 in water) that
// the sim uses for collisions, flow deflection, the chemistry rock mask and
// shadows, and that the renderer draws, so physics and picture cannot drift
// apart. Everything is a pure function of the world size: no random stream.
//
// The classic geometry (classicGeometry.ts) is untouched; the golden flow test
// pins it.

import type {
  EnvironmentBottomSeepSpec,
  EnvironmentFoodEmitterSpec,
  EnvironmentVentSpec
} from "../variants/deepSeaVentVisuals/environment";
import type { HabitatZone } from "../abiogenesis/state";
import type { PoreSite } from "./classicGeometry";

export const TERRARIUM_VARIANT = "terrarium" as const;

export type TerrariumVentKind = "smoker" | "alkaline";

export type VentChemistry = {
  kind: TerrariumVentKind;
  /** Multiplier on heat released at the mouth. */
  heat: number;
  /** Multiplier on reductant released at the mouth. */
  reductant: number;
  /** Thermal glow (light for phototrophs right at the mouth), 0 = none. */
  glow: number;
};

// Smokers stand on the central mound (and one small one in the cave); alkaline
// towers stand on the right terrace. `baseY` is informative only: chimneys stand
// on the terrarium floor (terrariumVentBaseY).
export const TERRARIUM_VENTS: EnvironmentVentSpec[] = [
  { x: 0.455, baseY: 0.73, height: 0.3, radius: 0.032, activity: 1.16, direction: -0.06, spread: 0.78, jet: 1.24, openings: 5, lean: -0.014, pulseStrength: 0.68, pulseInterval: 250 },
  { x: 0.515, baseY: 0.75, height: 0.19, radius: 0.027, activity: 0.9, direction: 0.2, spread: 1.0, jet: 0.96, openings: 4, lean: 0.016, pulseStrength: 0.46, pulseInterval: 340 },
  { x: 0.395, baseY: 0.75, height: 0.15, radius: 0.024, activity: 0.72, direction: -0.3, spread: 0.9, jet: 0.82, openings: 3, lean: -0.012, pulseStrength: 0.54, pulseInterval: 420 },
  { x: 0.56, baseY: 0.78, height: 0.1, radius: 0.02, activity: 0.5, direction: 0.1, spread: 1.2, jet: 0.5, openings: 2, lean: 0.006, pulseStrength: 0.34, pulseInterval: 660 },
  { x: 0.272, baseY: 0.83, height: 0.075, radius: 0.019, activity: 0.5, direction: 0.12, spread: 1.3, jet: 0.45, openings: 2, lean: 0.004, pulseStrength: 0.4, pulseInterval: 560 },
  { x: 0.8, baseY: 0.66, height: 0.22, radius: 0.026, activity: 0.6, direction: -0.15, spread: 1.4, jet: 0.34, openings: 3, lean: -0.008, pulseStrength: 0.2, pulseInterval: 700 },
  { x: 0.865, baseY: 0.66, height: 0.13, radius: 0.022, activity: 0.55, direction: 0.05, spread: 1.5, jet: 0.28, openings: 2, lean: 0.006, pulseStrength: 0.18, pulseInterval: 820 },
  { x: 0.915, baseY: 0.66, height: 0.09, radius: 0.02, activity: 0.5, direction: 0.1, spread: 1.5, jet: 0.24, openings: 2, lean: 0.004, pulseStrength: 0.16, pulseInterval: 900 },
  { x: 0.757, baseY: 0.66, height: 0.08, radius: 0.018, activity: 0.45, direction: -0.2, spread: 1.4, jet: 0.24, openings: 2, lean: -0.004, pulseStrength: 0.16, pulseInterval: 780 }
];

export const TERRARIUM_VENT_CHEMISTRY: readonly VentChemistry[] = [
  { kind: "smoker", heat: 1, reductant: 1, glow: 1 },
  { kind: "smoker", heat: 1, reductant: 1, glow: 0.9 },
  { kind: "smoker", heat: 0.95, reductant: 1, glow: 0.8 },
  { kind: "smoker", heat: 0.85, reductant: 0.9, glow: 0.6 },
  { kind: "smoker", heat: 0.8, reductant: 1.1, glow: 0.6 },
  { kind: "alkaline", heat: 0.3, reductant: 1.25, glow: 0 },
  { kind: "alkaline", heat: 0.3, reductant: 1.25, glow: 0 },
  { kind: "alkaline", heat: 0.28, reductant: 1.2, glow: 0 },
  { kind: "alkaline", heat: 0.28, reductant: 1.2, glow: 0 }
];

const NEUTRAL_CHEMISTRY: VentChemistry = { kind: "smoker", heat: 1, reductant: 1, glow: 0 };

export function terrariumVentChemistry(index: number): VentChemistry {
  return TERRARIUM_VENT_CHEMISTRY[index] ?? NEUTRAL_CHEMISTRY;
}

/** Seeps whose id starts with "cold" release reductant but no heat (methane seeps). */
export const TERRARIUM_BOTTOM_SEEPS: EnvironmentBottomSeepSpec[] = [
  { id: "cold_trench_seep", kind: "crackSeep", x: 0.635, x2: 0.675, output: 0.2, spread: 30, flowStrength: 0.03, denseFraction: 0.62, floatyFraction: 0.08, hazeFraction: 0.3, activity: 0.8, pulsePhase: 2.1 },
  { id: "cave_floor_band", kind: "diffuseSeepBand", x: 0.225, x2: 0.31, output: 0.06, spread: 70, flowStrength: 0.02, denseFraction: 0.2, floatyFraction: 0.1, hazeFraction: 0.7, activity: 0.55, pulsePhase: 1.2 },
  { id: "mound_crack", kind: "crackSeep", x: 0.4, x2: 0.52, output: 0.17, spread: 40, flowStrength: 0.07, denseFraction: 0.66, floatyFraction: 0.1, hazeFraction: 0.24, activity: 0.78, pulsePhase: 0.4 },
  { id: "terrace_diffuse_band", kind: "diffuseSeepBand", x: 0.775, x2: 0.925, output: 0.055, spread: 90, flowStrength: 0.022, denseFraction: 0.18, floatyFraction: 0.12, hazeFraction: 0.7, activity: 0.55, pulsePhase: 3.3 },
  // Sediment-hosted vents: warm fluid percolating up through the mud (as in the Guaymas Basin).
  { id: "sediment_vent_cave", kind: "microSeep", x: 0.292, output: 0.11, spread: 18, flowStrength: 0.07, denseFraction: 0.3, floatyFraction: 0.3, hazeFraction: 0.4, activity: 0.7, pulsePhase: 1.9 },
  { id: "sediment_vent_terrace", kind: "microSeep", x: 0.838, output: 0.12, spread: 18, flowStrength: 0.07, denseFraction: 0.3, floatyFraction: 0.3, hazeFraction: 0.4, activity: 0.72, pulsePhase: 5.1 },
  { id: "mound_micro_1", kind: "microSeep", x: 0.43, output: 0.09, spread: 16, flowStrength: 0.06, denseFraction: 0.38, floatyFraction: 0.3, hazeFraction: 0.32, activity: 0.64, pulsePhase: 0.9 },
  { id: "mound_micro_2", kind: "microSeep", x: 0.49, output: 0.1, spread: 17, flowStrength: 0.065, denseFraction: 0.4, floatyFraction: 0.28, hazeFraction: 0.32, activity: 0.68, pulsePhase: 2.9 },
  { id: "cold_slope_micro", kind: "microSeep", x: 0.605, output: 0.06, spread: 13, flowStrength: 0.04, denseFraction: 0.34, floatyFraction: 0.3, hazeFraction: 0.36, activity: 0.54, pulsePhase: 4.7 }
];

export const TERRARIUM_EMITTERS: EnvironmentFoodEmitterSpec[] = [
  { id: "microstack_mound", kind: "microStack", x: 0.485, parentVentIndex: 2, output: 0.32, flowStrength: 0.42, direction: -Math.PI / 2 + 0.06, spread: 26, denseFraction: 0.3, activity: 0.76, pulseCoupling: 0.68 },
  { id: "cave_seep", kind: "diffuseSeep", x: 0.25, output: 0.05, flowStrength: 0.03, direction: -Math.PI / 2 + 0.1, spread: 40, denseFraction: 0.5, activity: 0.48, pulseCoupling: 0.1 },
  { id: "trench_seep", kind: "diffuseSeep", x: 0.655, output: 0.08, flowStrength: 0.04, direction: -Math.PI / 2, spread: 36, denseFraction: 0.64, activity: 0.56, pulseCoupling: 0.12 },
  { id: "terrace_seep", kind: "diffuseSeep", x: 0.84, output: 0.06, flowStrength: 0.035, direction: -Math.PI / 2 - 0.08, spread: 46, denseFraction: 0.5, activity: 0.5, pulseCoupling: 0.12 }
];

export const TERRARIUM_HABITAT_ZONES: HabitatZone[] = [
  { id: "smoker_core", kind: "ventCore", x: 0.46, y: 0.56, radius: 0.16, flowMultiplier: 1.08, foodRetention: -0.08, depositBias: 0.78, turbulence: 0.22 },
  { id: "smoker_plume_edge", kind: "plumeEdge", x: 0.5, y: 0.36, radius: 0.22, flowMultiplier: 0.96, foodRetention: 0.12, depositBias: 0.9, swirlStrength: 0.012, turbulence: 0.08 },
  { id: "cliff_cave", kind: "shelter", x: 0.265, y: 0.68, radius: 0.17, flowMultiplier: 0.42, foodRetention: 0.3, depositBias: 1.2 },
  { id: "trench_pocket", kind: "basin", x: 0.66, y: 0.86, radius: 0.12, flowMultiplier: 0.5, foodRetention: 0.38, depositBias: 1.9 },
  { id: "flange_pool", kind: "shelter", x: 0.9, y: 0.55, radius: 0.14, flowMultiplier: 0.5, foodRetention: 0.26, depositBias: 1.15 },
  { id: "sunlit_shelf", kind: "openWater", x: 0.08, y: 0.36, radius: 0.16, flowMultiplier: 0.9, foodRetention: 0.05, depositBias: 1.05 },
  { id: "mound_lee_eddy", kind: "eddy", x: 0.34, y: 0.5, radius: 0.13, flowMultiplier: 0.92, foodRetention: 0.24, depositBias: 1.16, swirlStrength: 0.03 },
  { id: "open_water_drift", kind: "openWater", x: 0.55, y: 0.18, radius: 0.36, flowMultiplier: 1.04, foodRetention: -0.12, depositBias: 0.82 }
];

// ---------------------------------------------------------------------------
// Floor (a height function) and rock bodies (ledges that can overhang).

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function bump(nx: number, centre: number, sigma: number): number {
  const d = nx - centre;
  return Math.exp(-(d * d) / (2 * sigma * sigma));
}

/** Height of the terrarium seabed at world x (smaller y = higher). */
export function terrariumFloorY(x: number, width: number, height: number): number {
  const nx = x / Math.max(1, width);
  let ny = 0.8;
  // Sunlit shelf and its cliff.
  ny -= 0.35 * (1 - smoothstep(0.155, 0.215, nx));
  // Cave floor dips a little behind the cliff.
  ny += 0.03 * bump(nx, 0.26, 0.03);
  // Smoker mound.
  ny -= 0.07 * bump(nx, 0.45, 0.085);
  // Trench.
  ny += 0.13 * bump(nx, 0.655, 0.028);
  // Alkaline terrace, then the right wall.
  ny -= 0.14 * smoothstep(0.7, 0.745, nx);
  ny -= 0.33 * smoothstep(0.935, 0.985, nx);
  ny += Math.sin(nx * 37) * 0.006 + Math.sin(nx * 91 + 1.3) * 0.003 + Math.sin(nx * 17 + 0.5) * 0.008;
  return clamp(ny, 0.28, 0.95) * height;
}

/**
 * Soft sediment on the seabed, px deep at world x (0 on bare rock and steep slopes).
 * Sediment is the top of what the height function calls ground: thick in the
 * trench, on the cave floor and between the alkaline towers, thin on the mound
 * and the shelf. Cells that have evolved to burrow can enter it; chemistry
 * seeps up through it (porewater), so it is a habitat of its own.
 */
export function terrariumSedimentDepth(x: number, width: number, height: number): number {
  const nx = x / Math.max(1, width);
  const span = (from: number, to: number): number => smoothstep(from - 0.02, from + 0.02, nx) * (1 - smoothstep(to - 0.02, to + 0.02, nx));
  const depth =
    0.055 * bump(nx, 0.655, 0.03) + 0.036 * span(0.235, 0.325) + 0.03 * span(0.765, 0.925) + 0.016 * span(0.37, 0.59) + 0.012 * span(0.02, 0.14);
  const slope = (terrariumFloorY(x + 3, width, height) - terrariumFloorY(x - 3, width, height)) / 6;
  return depth * height * (1 - smoothstep(0.45, 1.1, Math.abs(slope)));
}

/** Deepest a perfect burrower can dig, as a fraction of the world height. */
export const TERRARIUM_MAX_DIG = 0.06;

type RockBody = {
  /** Segment ends (fractions of width / height) and radii (fractions of height). */
  ax: number;
  ay: number;
  bx: number;
  by: number;
  ra: number;
  rb: number;
};

/** Ledges and stacks. A body thinner than ~0.03 of the height leaks chemistry (one grid node). */
export const TERRARIUM_ROCK_BODIES: readonly RockBody[] = [
  // Awning: the shelf's lip reaches out over the cave.
  { ax: 0.165, ay: 0.475, bx: 0.305, by: 0.505, ra: 0.04, rb: 0.022 },
  // A ledge halfway down the cliff, inside the cave.
  { ax: 0.2, ay: 0.655, bx: 0.262, by: 0.668, ra: 0.026, rb: 0.016 },
  // A dead chimney stack between the cave and the mound.
  { ax: 0.338, ay: 0.84, bx: 0.346, by: 0.6, ra: 0.034, rb: 0.016 },
  // The terrace edge reaches left over the trench, half roofing it.
  { ax: 0.765, ay: 0.68, bx: 0.652, by: 0.704, ra: 0.034, rb: 0.02 },
  // Flange: a roof jutting from the right wall over the alkaline towers.
  { ax: 0.998, ay: 0.4, bx: 0.865, by: 0.437, ra: 0.04, rb: 0.02 }
];

/** Where a terrarium chimney meets the floor (sunk a little so no seam shows). */
export function terrariumVentBaseY(vent: EnvironmentVentSpec, width: number, height: number): number {
  return terrariumFloorY(vent.x * width, width, height) + 3;
}

export function terrariumVentMouthY(vent: EnvironmentVentSpec, width: number, height: number): number {
  return terrariumVentBaseY(vent, width, height) - vent.height * height;
}

/** Same wall profile as the classic chimneys, standing on the terrarium floor. */
export function terrariumChimneySurfacePoint(
  vent: EnvironmentVentSpec,
  width: number,
  height: number,
  side: number,
  topToBase: number,
  inset = 0.82
): { x: number; y: number } {
  const u = clamp(topToBase, 0, 1);
  const baseX = vent.x * width;
  const baseY = terrariumVentBaseY(vent, width, height);
  const topX = baseX + vent.lean * width;
  const topY = baseY - vent.height * height;
  const half = vent.radius * width;
  const centerX = topX + (baseX - topX) * u;
  const y = topY + (baseY - topY) * u;
  const sideWidth = half * (0.42 + u * 0.48 + Math.sin(u * Math.PI) * 0.05) * inset;
  return { x: centerX + Math.sign(side || 1) * sideWidth, y };
}

/** Micropores along every terrarium chimney wall (own tiny PRNG, like the classic ones). */
export function generateTerrariumPoreSites(width: number, height: number, seed: number, poresPerChimneyHeight = 0.12): PoreSite[] {
  let state = (seed ^ 0x7e11a71a) >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
  const sites: PoreSite[] = [];
  TERRARIUM_VENTS.forEach((vent, ventIndex) => {
    const chimneyHeight = vent.height * height;
    // Carbonate towers are far more porous than sulfide smokers.
    const density = terrariumVentChemistry(ventIndex).kind === "alkaline" ? poresPerChimneyHeight * 1.8 : poresPerChimneyHeight;
    const count = Math.max(2, Math.round(chimneyHeight * density));
    for (let index = 0; index < count; index += 1) {
      const depth = 0.12 + next() * 0.8;
      const side = next() < 0.5 ? -1 : 1;
      const wall = terrariumChimneySurfacePoint(vent, width, height, side, depth, 0.9);
      const above = terrariumChimneySurfacePoint(vent, width, height, side, Math.max(0, depth - 0.02), 0.9);
      const tx = wall.x - above.x;
      const ty = wall.y - above.y;
      const length = Math.max(1e-6, Math.hypot(tx, ty));
      let nx = -ty / length;
      let ny = tx / length;
      if (Math.sign(nx || side) !== side) {
        nx = -nx;
        ny = -ny;
      }
      sites.push({ id: sites.length, ventIndex, x: wall.x, y: wall.y, nx, ny, radius: Math.max(2, vent.radius * width * (0.12 + next() * 0.14)), depth });
    }
  });
  return sites;
}

// ---------------------------------------------------------------------------
// Signed distance field.

function hash2(ix: number, iy: number): number {
  let h = (Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Smooth minimum (polynomial), blend width k px. */
function smin(a: number, b: number, k: number): number {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
}

function taperedSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number, ra: number, rb: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / Math.max(1e-6, abx * abx + aby * aby), 0, 1);
  const dx = px - (ax + abx * t);
  const dy = py - (ay + aby * t);
  return Math.sqrt(dx * dx + dy * dy) - (ra + (rb - ra) * t);
}

export type TerrainProbe = {
  /** Distance to the nearest rock surface, px (> 0 in water, < 0 inside rock). */
  d: number;
  /** Unit direction pointing away from the rock. */
  nx: number;
  ny: number;
};

export type FlowMask = {
  key: string;
  /** 0 inside rock, rising to 1 a boundary layer away. */
  scale: Float32Array;
  /** How strongly the into-wall part of the flow is removed (1 at the wall, 0 away). */
  wall: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
};

/** Boundary layer over rock, px at a 1280-wide world (scales with the world). */
const BOUNDARY_LAYER = 26;
const REFERENCE_WIDTH = 1280;

export class Terrain {
  readonly worldWidth: number;
  readonly worldHeight: number;
  /** World px per unit at reference width. */
  readonly scale: number;
  /** Grid spacing in world px. */
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  /** Row-major distances, node (i, j) at world (i * cell, j * cell). Everything solid, chimneys included (physics). */
  readonly sdf: Float32Array;
  /** The same without the chimneys: what the renderer draws as rock (chimneys have their own mesh). */
  readonly rockSdf: Float32Array;
  /** Sky transmission 0..1 (shade under rock), same grid as `sdf`. */
  readonly skyGrid: Float32Array;
  readonly boundary: number;
  private readonly floorTable: Float32Array;
  private readonly sedimentTable: Float32Array;
  /** Deepest a perfect burrower can dig, px. */
  readonly maxDig: number;
  /** Per grid column: tops and bottoms (px) of the rock ledges in that column, top to bottom. */
  private readonly spanStart: Int32Array;
  private readonly spans: Float32Array;
  private flowMask: FlowMask | null = null;
  private readonly bodiesPx: Float64Array;
  private readonly chimneysPx: Float64Array;

  constructor(worldWidth: number, worldHeight: number) {
    const width = Math.max(1, worldWidth);
    const height = Math.max(1, worldHeight);
    this.worldWidth = width;
    this.worldHeight = height;
    this.scale = width / REFERENCE_WIDTH;
    this.boundary = BOUNDARY_LAYER * this.scale;
    this.cell = Math.max(2, width / 480);
    this.cols = Math.ceil(width / this.cell) + 2;
    this.rows = Math.ceil(height / this.cell) + 2;

    const floorSamples = Math.ceil(width) + 3;
    this.floorTable = new Float32Array(floorSamples);
    this.sedimentTable = new Float32Array(floorSamples);
    for (let px = 0; px < floorSamples; px += 1) {
      this.floorTable[px] = terrariumFloorY(px, width, height);
      this.sedimentTable[px] = terrariumSedimentDepth(px, width, height);
    }
    this.maxDig = TERRARIUM_MAX_DIG * height;

    this.bodiesPx = new Float64Array(TERRARIUM_ROCK_BODIES.length * 6);
    TERRARIUM_ROCK_BODIES.forEach((body, index) => {
      this.bodiesPx.set([body.ax * width, body.ay * height, body.bx * width, body.by * height, body.ra * height, body.rb * height], index * 6);
    });
    this.chimneysPx = new Float64Array(TERRARIUM_VENTS.length * 6);
    TERRARIUM_VENTS.forEach((vent, index) => {
      const baseX = vent.x * width;
      const baseY = terrariumVentBaseY(vent, width, height);
      const half = vent.radius * width * 0.9;
      // Mouth end first: narrow at the mouth (0.42), wide at the base (0.9).
      this.chimneysPx.set([baseX + vent.lean * width, baseY - vent.height * height + half * 0.42, baseX, baseY, half * 0.42, half * 0.9], index * 6);
    });

    const { cols, rows, cell } = this;
    this.sdf = new Float32Array(cols * rows);
    this.rockSdf = new Float32Array(cols * rows);
    const ledge = new Float32Array(cols * rows);
    for (let j = 0; j < rows; j += 1) {
      const y = j * cell;
      for (let i = 0; i < cols; i += 1) {
        const x = i * cell;
        const bodies = this.ledgeDistance(x, y);
        ledge[j * cols + i] = bodies;
        const rockDistance = smin(this.floorDistance(x, y), bodies, 16 * this.scale);
        this.rockSdf[j * cols + i] = rockDistance;
        this.sdf[j * cols + i] = Math.min(rockDistance, this.chimneyDistance(x, y));
      }
    }

    // Ledge spans per column, for "what would a sinking particle land on".
    const starts = new Int32Array(cols + 1);
    const spans: number[] = [];
    for (let i = 0; i < cols; i += 1) {
      starts[i] = spans.length / 2;
      let top = Number.NaN;
      for (let j = 0; j < rows; j += 1) {
        const value = ledge[j * cols + i];
        const previous = j > 0 ? ledge[(j - 1) * cols + i] : 1;
        if (value < 0 && previous >= 0) {
          top = (j - 1 + previous / Math.max(1e-6, previous - value)) * cell;
        } else if (value >= 0 && previous < 0 && !Number.isNaN(top)) {
          spans.push(top, (j - 1 + previous / (previous - value)) * cell);
          top = Number.NaN;
        }
      }
      if (!Number.isNaN(top)) spans.push(top, rows * cell);
    }
    starts[cols] = spans.length / 2;
    this.spanStart = starts;
    this.spans = Float32Array.from(spans);

    this.skyGrid = this.buildSky();
  }

  private floorDistance(x: number, y: number): number {
    const width = this.worldWidth;
    const height = this.worldHeight;
    const floor = terrariumFloorY(x, width, height);
    const slope = (terrariumFloorY(x + 2, width, height) - terrariumFloorY(x - 2, width, height)) / 4;
    return (floor - y) / Math.sqrt(1 + slope * slope);
  }

  private ledgeDistance(x: number, y: number): number {
    const bodies = this.bodiesPx;
    let d = Number.POSITIVE_INFINITY;
    for (let o = 0; o < bodies.length; o += 6) {
      d = Math.min(d, taperedSegmentDistance(x, y, bodies[o], bodies[o + 1], bodies[o + 2], bodies[o + 3], bodies[o + 4], bodies[o + 5]));
    }
    // Lumpy, eroded outlines instead of perfect capsules.
    const s = this.scale;
    const rough = (valueNoise(x / (26 * s), y / (26 * s)) - 0.5) * 9 * s + (valueNoise(x / (8 * s) + 31.7, y / (8 * s) + 11.3) - 0.5) * 3 * s;
    return d - rough;
  }

  private chimneyDistance(x: number, y: number): number {
    const chimneys = this.chimneysPx;
    let d = Number.POSITIVE_INFINITY;
    for (let o = 0; o < chimneys.length; o += 6) {
      d = Math.min(d, taperedSegmentDistance(x, y, chimneys[o], chimneys[o + 1], chimneys[o + 2], chimneys[o + 3], chimneys[o + 4], chimneys[o + 5]));
    }
    return d;
  }

  /** Light reaching each node from above: 1 in open water, dim under rock, with a soft edge. */
  private buildSky(): Float32Array {
    const { cols, rows, cell, sdf } = this;
    const direct = new Float32Array(cols * rows);
    const fade = Math.exp(-cell / (5 * this.scale));
    for (let i = 0; i < cols; i += 1) {
      let transmission = 1;
      for (let j = 0; j < rows; j += 1) {
        const index = j * cols + i;
        if (sdf[index] < 0) transmission *= fade;
        direct[index] = transmission;
      }
    }
    // Light arrives from a spread of angles and scatters: blur sideways, further with depth below a roof.
    const sky = new Float32Array(cols * rows);
    const radius = Math.max(1, Math.round((0.03 * this.worldWidth) / cell));
    for (let j = 0; j < rows; j += 1) {
      const row = j * cols;
      let sum = 0;
      for (let i = -radius; i <= radius; i += 1) sum += direct[row + clamp(i, 0, cols - 1)];
      for (let i = 0; i < cols; i += 1) {
        sky[row + i] = 0.05 + 0.95 * (sum / (radius * 2 + 1));
        sum += direct[row + Math.min(cols - 1, i + radius + 1)] - direct[row + Math.max(0, i - radius)];
      }
    }
    return sky;
  }

  /** Exact floor height (the height function, without ledges). */
  floorY(x: number): number {
    const table = this.floorTable;
    const position = clamp(x, 0, table.length - 2);
    const left = Math.floor(position);
    const t = position - left;
    return table[left] * (1 - t) + table[left + 1] * t;
  }

  /** Depth of soft sediment under the seabed surface at world x, px (0 = bare rock). */
  sedimentDepth(x: number): number {
    const table = this.sedimentTable;
    const position = clamp(x, 0, table.length - 2);
    const left = Math.floor(position);
    const t = position - left;
    return table[left] * (1 - t) + table[left + 1] * t;
  }

  /** True inside the sediment layer: below the seabed surface, above the bedrock under it. */
  inSediment(x: number, y: number): boolean {
    const seabed = this.floorY(x);
    return y >= seabed - 1 && y <= seabed + this.sedimentDepth(x);
  }

  /** Distance to rock at world (x, y), px. */
  distance(x: number, y: number): number {
    const { cols, rows, cell, sdf } = this;
    const gx = clamp(x / cell, 0, cols - 1.001);
    const gy = clamp(y / cell, 0, rows - 1.001);
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const tx = gx - i;
    const ty = gy - j;
    const index = j * cols + i;
    const top = sdf[index] + (sdf[index + 1] - sdf[index]) * tx;
    const bottom = sdf[index + cols] + (sdf[index + cols + 1] - sdf[index + cols]) * tx;
    return top + (bottom - top) * ty;
  }

  /** Distance and outward direction at world (x, y). Writes into `out`. */
  probe(x: number, y: number, out: TerrainProbe): TerrainProbe {
    const { cols, rows, cell, sdf } = this;
    const gx = clamp(x / cell, 0, cols - 1.001);
    const gy = clamp(y / cell, 0, rows - 1.001);
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const tx = gx - i;
    const ty = gy - j;
    const index = j * cols + i;
    const d00 = sdf[index];
    const d10 = sdf[index + 1];
    const d01 = sdf[index + cols];
    const d11 = sdf[index + cols + 1];
    const top = d00 + (d10 - d00) * tx;
    const bottom = d01 + (d11 - d01) * tx;
    out.d = top + (bottom - top) * ty;
    const gradX = (d10 - d00) * (1 - ty) + (d11 - d01) * ty;
    const gradY = (d01 - d00) * (1 - tx) + (d11 - d10) * tx;
    const length = Math.sqrt(gradX * gradX + gradY * gradY);
    if (length > 1e-6) {
      out.nx = gradX / length;
      out.ny = gradY / length;
    } else {
      out.nx = 0;
      out.ny = -1;
    }
    return out;
  }

  /** The first surface a particle at (x, y) would land on if it sank straight down. */
  groundBelow(x: number, y: number): number {
    let ground = this.floorY(x);
    const column = clamp(Math.round(x / this.cell), 0, this.cols - 1);
    const spans = this.spans;
    for (let s = this.spanStart[column], end = this.spanStart[column + 1]; s < end; s += 1) {
      const top = spans[s * 2];
      // Skip ledges that are entirely above the particle.
      if (spans[s * 2 + 1] <= y) continue;
      if (top < ground) ground = top;
      break;
    }
    return ground;
  }

  /** Fraction of surface light that reaches (x, y): shade under ledges. */
  sky(x: number, y: number): number {
    const { cols, rows, cell, skyGrid } = this;
    const gx = clamp(x / cell, 0, cols - 1.001);
    const gy = clamp(y / cell, 0, rows - 1.001);
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const tx = gx - i;
    const ty = gy - j;
    const index = j * cols + i;
    const top = skyGrid[index] + (skyGrid[index + 1] - skyGrid[index]) * tx;
    const bottom = skyGrid[index + cols] + (skyGrid[index + cols + 1] - skyGrid[index + cols]) * tx;
    return top + (bottom - top) * ty;
  }

  /**
   * Bends a water velocity sampled at (x, y) around the rock: nothing flows inside
   * it, flow slows in the boundary layer, and the part heading into a wall is
   * turned along it. `probe` is scratch. Returns the distance to rock.
   */
  shapeFlow(x: number, y: number, flow: { vx: number; vy: number }, probe: TerrainProbe): number {
    const d = this.distance(x, y);
    const boundary = this.boundary;
    if (d >= boundary) return d;
    this.probe(x, y, probe);
    if (d <= 0) {
      flow.vx = 0;
      flow.vy = 0;
      return d;
    }
    const t = d / boundary;
    const into = flow.vx * probe.nx + flow.vy * probe.ny;
    if (into < 0) {
      const remove = into * (1 - t);
      flow.vx -= probe.nx * remove;
      flow.vy -= probe.ny * remove;
    }
    const scale = 0.45 + 0.55 * t;
    flow.vx *= scale;
    flow.vy *= scale;
    return d;
  }

  /** Per flow-grid node: how the stored flow field is bent around the rock. */
  flowMaskFor(gridWidth: number, gridHeight: number): FlowMask {
    const key = `${gridWidth}x${gridHeight}`;
    if (this.flowMask?.key === key) return this.flowMask;
    const count = gridWidth * gridHeight;
    const mask: FlowMask = { key, scale: new Float32Array(count), wall: new Float32Array(count), nx: new Float32Array(count), ny: new Float32Array(count) };
    const probe: TerrainProbe = { d: 0, nx: 0, ny: -1 };
    // The grid is coarse (one node ~ 11 px at reference width), so the layer is a little wider here.
    const boundary = this.boundary * 1.5;
    for (let gy = 0; gy < gridHeight; gy += 1) {
      const y = (gy / Math.max(1, gridHeight - 1)) * this.worldHeight;
      for (let gx = 0; gx < gridWidth; gx += 1) {
        const x = (gx / Math.max(1, gridWidth - 1)) * this.worldWidth;
        const index = gy * gridWidth + gx;
        this.probe(x, y, probe);
        const t = clamp(probe.d / boundary, 0, 1);
        mask.scale[index] = probe.d <= 0 ? 0 : 0.45 + 0.55 * t;
        mask.wall[index] = 1 - t;
        mask.nx[index] = probe.nx;
        mask.ny[index] = probe.ny;
      }
    }
    this.flowMask = mask;
    return mask;
  }
}

let cachedTerrain: Terrain | null = null;

/** The terrarium terrain for a world size (the last size is cached). */
export function terrariumTerrain(worldWidth: number, worldHeight: number): Terrain {
  if (!cachedTerrain || cachedTerrain.worldWidth !== Math.max(1, worldWidth) || cachedTerrain.worldHeight !== Math.max(1, worldHeight)) {
    cachedTerrain = new Terrain(worldWidth, worldHeight);
  }
  return cachedTerrain;
}
