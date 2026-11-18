// Renderer-owned per-frame input (WP-20).
//
// Flat, typed-array storage the WebGL layers read every frame. It is filled from
// the legacy `AbiogenesisRenderSnapshot` today (`fromLegacySnapshot`) and, once
// the sim runs in a worker, from the packed codec snapshot (`fromCodec`, a later
// job). Keep this type stable: layers depend only on it, never on sim objects.
//
// Storage is pooled: arrays grow by doubling and are reused, so steady-state
// frames allocate nothing.
import type { AbiogenesisRenderSnapshot } from "../abiogenesis/state";
import { CLASSIC_VENTS } from "../world/classicGeometry";

export const MEMBRANE_POINTS = 16;
export const MAX_FLAGELLA = 8;

/** Cell flag bits (FrameInputs.cellFlags). */
export const CellFlag = {
  movement: 1,
  rhythmic: 2,
  carnivore: 4,
  wall: 8,
  breach: 16,
  parasite: 32
} as const;

/** Food flag bits (FrameInputs.foodFlags). */
export const FoodFlag = {
  dense: 1,
  settled: 2
} as const;

export type FrameInputs = {
  /**
   * The snapshot this frame was built from (read-only). Layers read data that is not
   * packed into the typed arrays here: in worker mode `source.codec?.find("env.O")` /
   * `find("bio.guild")` (per-cell sections follow cell order); in-process mode
   * `source.envFields` and per-cell fields such as `protocells[i].enzymes`.
   */
  source: AbiogenesisRenderSnapshot | null;
  /** Sim time in ticks (60 ticks = 1 s at 1x). */
  simTicks: number;
  /** Render clock in seconds (monotonic, wall time) and the frame delta. */
  timeSeconds: number;
  dtSeconds: number;
  /** World size in world px (== CSS px of the canvas in the wallpaper). */
  worldWidth: number;
  worldHeight: number;
  /** Bumped when the world size changes (static geometry rebuild trigger). */
  worldVersion: number;

  cellCount: number;
  cellCapacity: number;
  /** Stable per-cell id (animation phase seed). */
  cellId: Uint32Array;
  cellLineage: Uint32Array;
  cellX: Float32Array;
  cellY: Float32Array;
  /** True sim radius in world px. */
  cellRadius: Float32Array;
  cellOrientation: Float32Array;
  /** MEMBRANE_POINTS radius multipliers per cell, body-relative from orientation. */
  cellMembrane: Float32Array;
  /** Lineage colour (colour genome) as 0-1 RGB, 3 per cell. Guild weights go here later. */
  cellColor: Float32Array;
  cellFlags: Uint8Array;
  /** 0-1 energy fraction. */
  cellEnergy: Float32Array;
  cellParasite: Float32Array;
  cellFlagellaCount: Uint8Array;
  /** MAX_FLAGELLA body-relative attachment angles per cell. */
  cellFlagellaAngles: Float32Array;
  cellImpulseFlash: Float32Array;

  foodCount: number;
  foodCapacity: number;
  /** Stable particle id (density-thinning and twinkle seed). */
  foodId: Uint32Array;
  foodX: Float32Array;
  foodY: Float32Array;
  foodSize: Float32Array;
  foodEnergy: Float32Array;
  foodFlags: Uint8Array;

  ventCount: number;
  ventCapacity: number;
  /** Chimney mouth position (top opening) in world px. */
  ventX: Float32Array;
  ventY: Float32Array;
  ventRadius: Float32Array;
  ventActivity: Float32Array;
  /** Activity of the vent's spec at rest (so layers can show the swing). */
  ventBaseActivity: Float32Array;
  /** 0-1 eruption pulse. */
  ventPulse: Float32Array;
  /** Index into CLASSIC_VENTS (geometry), or -1. */
  ventSpecIndex: Int16Array;

  flowWidth: number;
  flowHeight: number;
  /** Flow velocity grid (world px per tick), row-major. */
  flowVx: Float32Array;
  flowVy: Float32Array;
  /** Bumped whenever flowVx/flowVy are rewritten. */
  flowVersion: number;
};

export function createFrameInputs(): FrameInputs {
  return {
    source: null,
    simTicks: 0,
    timeSeconds: 0,
    dtSeconds: 1 / 60,
    worldWidth: 1,
    worldHeight: 1,
    worldVersion: 0,
    cellCount: 0,
    cellCapacity: 0,
    cellId: new Uint32Array(0),
    cellLineage: new Uint32Array(0),
    cellX: new Float32Array(0),
    cellY: new Float32Array(0),
    cellRadius: new Float32Array(0),
    cellOrientation: new Float32Array(0),
    cellMembrane: new Float32Array(0),
    cellColor: new Float32Array(0),
    cellFlags: new Uint8Array(0),
    cellEnergy: new Float32Array(0),
    cellParasite: new Float32Array(0),
    cellFlagellaCount: new Uint8Array(0),
    cellFlagellaAngles: new Float32Array(0),
    cellImpulseFlash: new Float32Array(0),
    foodCount: 0,
    foodCapacity: 0,
    foodId: new Uint32Array(0),
    foodX: new Float32Array(0),
    foodY: new Float32Array(0),
    foodSize: new Float32Array(0),
    foodEnergy: new Float32Array(0),
    foodFlags: new Uint8Array(0),
    ventCount: 0,
    ventCapacity: 0,
    ventX: new Float32Array(0),
    ventY: new Float32Array(0),
    ventRadius: new Float32Array(0),
    ventActivity: new Float32Array(0),
    ventBaseActivity: new Float32Array(0),
    ventPulse: new Float32Array(0),
    ventSpecIndex: new Int16Array(0),
    flowWidth: 0,
    flowHeight: 0,
    flowVx: new Float32Array(0),
    flowVy: new Float32Array(0),
    flowVersion: 0
  };
}

// ---------------------------------------------------------------- capacity

function grow<T extends Float32Array | Uint32Array | Uint8Array | Int16Array>(array: T, length: number): T {
  if (array.length >= length) return array;
  const next = new (array.constructor as { new (n: number): T })(length);
  next.set(array);
  return next;
}

function nextCapacity(current: number, needed: number): number {
  let capacity = Math.max(16, current);
  while (capacity < needed) capacity *= 2;
  return capacity;
}

export function ensureCellCapacity(frame: FrameInputs, count: number): void {
  if (count <= frame.cellCapacity) return;
  const cap = nextCapacity(frame.cellCapacity, count);
  frame.cellId = grow(frame.cellId, cap);
  frame.cellLineage = grow(frame.cellLineage, cap);
  frame.cellX = grow(frame.cellX, cap);
  frame.cellY = grow(frame.cellY, cap);
  frame.cellRadius = grow(frame.cellRadius, cap);
  frame.cellOrientation = grow(frame.cellOrientation, cap);
  frame.cellMembrane = grow(frame.cellMembrane, cap * MEMBRANE_POINTS);
  frame.cellColor = grow(frame.cellColor, cap * 3);
  frame.cellFlags = grow(frame.cellFlags, cap);
  frame.cellEnergy = grow(frame.cellEnergy, cap);
  frame.cellParasite = grow(frame.cellParasite, cap);
  frame.cellFlagellaCount = grow(frame.cellFlagellaCount, cap);
  frame.cellFlagellaAngles = grow(frame.cellFlagellaAngles, cap * MAX_FLAGELLA);
  frame.cellImpulseFlash = grow(frame.cellImpulseFlash, cap);
  frame.cellCapacity = cap;
}

export function ensureFoodCapacity(frame: FrameInputs, count: number): void {
  if (count <= frame.foodCapacity) return;
  const cap = nextCapacity(frame.foodCapacity, count);
  frame.foodId = grow(frame.foodId, cap);
  frame.foodX = grow(frame.foodX, cap);
  frame.foodY = grow(frame.foodY, cap);
  frame.foodSize = grow(frame.foodSize, cap);
  frame.foodEnergy = grow(frame.foodEnergy, cap);
  frame.foodFlags = grow(frame.foodFlags, cap);
  frame.foodCapacity = cap;
}

export function ensureVentCapacity(frame: FrameInputs, count: number): void {
  if (count <= frame.ventCapacity) return;
  const cap = nextCapacity(frame.ventCapacity, count);
  frame.ventX = grow(frame.ventX, cap);
  frame.ventY = grow(frame.ventY, cap);
  frame.ventRadius = grow(frame.ventRadius, cap);
  frame.ventActivity = grow(frame.ventActivity, cap);
  frame.ventBaseActivity = grow(frame.ventBaseActivity, cap);
  frame.ventPulse = grow(frame.ventPulse, cap);
  frame.ventSpecIndex = grow(frame.ventSpecIndex, cap);
  frame.ventCapacity = cap;
}

export function ensureFlowSize(frame: FrameInputs, width: number, height: number): void {
  const length = Math.max(0, width * height);
  if (frame.flowVx.length !== length) {
    frame.flowVx = new Float32Array(length);
    frame.flowVy = new Float32Array(length);
  }
  frame.flowWidth = width;
  frame.flowHeight = height;
}

// ---------------------------------------------------------------- legacy adapter

const DEFAULT_ENERGY_SCALE = 6;

/**
 * Fill `out` from today's live-reference snapshot. Reads only; never mutates the sim.
 * `timeSeconds`/`dtSeconds` are the render clock, supplied by the caller.
 */
export function fromLegacySnapshot(
  snapshot: AbiogenesisRenderSnapshot,
  out: FrameInputs,
  worldWidth: number,
  worldHeight: number,
  timeSeconds: number,
  dtSeconds: number
): FrameInputs {
  out.source = snapshot;
  out.simTicks = snapshot.time ?? 0;
  out.timeSeconds = timeSeconds;
  out.dtSeconds = dtSeconds;
  const width = Math.max(1, snapshot.settings?.worldWidth ?? worldWidth);
  const height = Math.max(1, snapshot.settings?.worldHeight ?? worldHeight);
  if (width !== out.worldWidth || height !== out.worldHeight) {
    out.worldWidth = width;
    out.worldHeight = height;
    out.worldVersion += 1;
  }

  // Cells.
  const cells = snapshot.protocells;
  const cellCount = cells.length;
  ensureCellCapacity(out, cellCount);
  const maxEnergyDefault = snapshot.settings?.maxProtocellEnergy ?? DEFAULT_ENERGY_SCALE;
  for (let i = 0; i < cellCount; i += 1) {
    const cell = cells[i];
    out.cellId[i] = cell.id >>> 0;
    out.cellLineage[i] = cell.lineageId >>> 0;
    out.cellX[i] = cell.x;
    out.cellY[i] = cell.y;
    out.cellRadius[i] = Number.isFinite(cell.size) ? cell.size : 3.7;
    out.cellOrientation[i] = Number.isFinite(cell.orientation) ? cell.orientation : 0;
    const membrane = cell.membrane;
    const mBase = i * MEMBRANE_POINTS;
    if (membrane && membrane.length === MEMBRANE_POINTS) {
      for (let k = 0; k < MEMBRANE_POINTS; k += 1) out.cellMembrane[mBase + k] = membrane[k];
    } else if (membrane && membrane.length > 0) {
      // Resample other point counts (old saves) onto 16 points.
      for (let k = 0; k < MEMBRANE_POINTS; k += 1) out.cellMembrane[mBase + k] = membrane[Math.floor((k / MEMBRANE_POINTS) * membrane.length)];
    } else {
      for (let k = 0; k < MEMBRANE_POINTS; k += 1) out.cellMembrane[mBase + k] = 1;
    }
    const color = cell.colorGenome;
    out.cellColor[i * 3] = (color?.r ?? 255) / 255;
    out.cellColor[i * 3 + 1] = (color?.g ?? 255) / 255;
    out.cellColor[i * 3 + 2] = (color?.b ?? 255) / 255;

    const features = cell.features;
    const movement = features?.movement;
    let flags = 0;
    if (movement) flags |= CellFlag.movement;
    if (movement?.rhythmicBeating?.enabled) flags |= CellFlag.rhythmic;
    if (features?.carnivorous) flags |= CellFlag.carnivore;
    if (features?.cellWall && features.cellWall.level > 0) flags |= CellFlag.wall;
    if (features?.lyticBreach && features.lyticBreach.level > 0) flags |= CellFlag.breach;
    if ((cell.parasiteLevel ?? 0) > 0) flags |= CellFlag.parasite;
    out.cellFlags[i] = flags;
    const maxEnergy = cell.maxEnergy > 0 ? cell.maxEnergy : maxEnergyDefault;
    const energy = cell.energy / maxEnergy;
    out.cellEnergy[i] = energy > 1 ? 1 : energy > 0 ? energy : 0;
    out.cellParasite[i] = cell.parasiteLevel ?? 0;

    const fBase = i * MAX_FLAGELLA;
    if (movement && movement.flagella) {
      const count = Math.min(MAX_FLAGELLA, movement.flagella.length);
      out.cellFlagellaCount[i] = count;
      for (let k = 0; k < count; k += 1) out.cellFlagellaAngles[fBase + k] = movement.flagella[k].angle;
      out.cellImpulseFlash[i] = movement.impulseFlash ?? 0;
    } else {
      out.cellFlagellaCount[i] = 0;
      out.cellImpulseFlash[i] = 0;
    }
  }
  out.cellCount = cellCount;

  // Food.
  const food = snapshot.foodParticles;
  const foodCount = food.length;
  ensureFoodCapacity(out, foodCount);
  for (let i = 0; i < foodCount; i += 1) {
    const particle = food[i];
    out.foodId[i] = particle.id >>> 0;
    out.foodX[i] = particle.x;
    out.foodY[i] = particle.y;
    out.foodSize[i] = particle.size;
    out.foodEnergy[i] = particle.energy;
    out.foodFlags[i] = (particle.kind === "dense" ? FoodFlag.dense : 0) | (particle.settled ? FoodFlag.settled : 0);
  }
  out.foodCount = foodCount;

  // Vents: mouth from the shared classic geometry (vent.x is the base; the mouth leans).
  const vents = snapshot.vents;
  const ventCount = vents.length;
  ensureVentCapacity(out, ventCount);
  for (let i = 0; i < ventCount; i += 1) {
    const vent = vents[i];
    const spec = i < CLASSIC_VENTS.length ? CLASSIC_VENTS[i] : null;
    out.ventX[i] = vent.x + (spec ? spec.lean * width : 0);
    out.ventY[i] = vent.y;
    out.ventRadius[i] = vent.radius;
    out.ventActivity[i] = vent.activity;
    out.ventBaseActivity[i] = spec ? spec.activity : vent.targetActivity;
    const pulse = vent.pulseTimer > 0 ? (vent.pulseStrength * vent.pulseTimer) / 120 : 0;
    out.ventPulse[i] = pulse > 1 ? 1 : pulse;
    out.ventSpecIndex[i] = spec ? i : -1;
  }
  out.ventCount = ventCount;

  // Flow field.
  const flow = snapshot.flowField;
  if (flow && flow.width > 0 && flow.height > 0 && flow.vx.length >= flow.width * flow.height) {
    ensureFlowSize(out, flow.width, flow.height);
    const n = flow.width * flow.height;
    const vx = flow.vx;
    const vy = flow.vy;
    const ox = out.flowVx;
    const oy = out.flowVy;
    for (let i = 0; i < n; i += 1) {
      ox[i] = vx[i];
      oy[i] = vy[i];
    }
    out.flowVersion += 1;
  }
  return out;
}
