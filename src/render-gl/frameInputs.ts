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
import { geometryTerrain, geometryVentSpecs } from "../world/worldGeometry";
import { POSE_ATTACHED, POSE_BURIED, cellPose } from "../world/cellPose";
import type { TerrainProbe } from "../world/terrariumGeometry";

export const MEMBRANE_POINTS = 16;
export const MAX_FLAGELLA = 8;

/** Cell flag bits (FrameInputs.cellFlags). */
export const CellFlag = {
  movement: 1,
  rhythmic: 2,
  carnivore: 4,
  wall: 8,
  breach: 16,
  parasite: 32,
  /** Buried in sediment (burrow gene, below the seabed line). */
  buried: 64,
  /** Holding on to rock with a holdfast (adhesion gene); normal in cellAnchor. */
  attached: 128
} as const;

/** Food flag bits (FrameInputs.foodFlags). */
export const FoodFlag = {
  dense: 1,
  settled: 2
} as const;

/** Where this frame's bio arrays came from ("debug" = the debugGuilds=1 URL fake). */
export type BioSource = "codec" | "cells" | "debug" | "none";

/** Enzyme pathway count (graze, chemolith, photo, engulf, osmotroph). */
export const BIO_PATHWAYS = 5;
export const UNKNOWN_GUILD = 255;

export type FrameInputs = {
  /**
   * The snapshot this frame was built from (read-only). Layers read data that is not
   * packed into the typed arrays here: in worker mode `source.codec?.find("env.O")` /
   * `find("bio.guild")` (per-cell sections follow cell order); in-process mode
   * `source.envFields` and per-cell fields such as `protocells[i].enzymes`.
   */
  source: AbiogenesisRenderSnapshot | null;
  /** Environment variant of the world being drawn ("classic", "terrarium", ...). */
  variant: string;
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
  /** MAX_FLAGELLA evolved forces per cell (0.01..0.4): drawn as length and stiffness. */
  cellFlagellaForces: Float32Array;
  /** Evolved pulse interval in ticks (movement cells; drawn as beat speed). */
  cellBeatInterval: Float32Array;
  cellImpulseFlash: Float32Array;

  /**
   * Biology (WP-41/42/45/46), filled by `fillBioInputs` from the codec (worker mode)
   * or the protocell objects (in-process mode). "none" = no bio data (old saves).
   */
  bioSource: BioSource;
  /** BIO_PATHWAYS efficiencies per cell, 0-1 (graze, chemolith, photo, engulf, osmotroph). */
  cellEnzymes: Float32Array;
  /** Dominant pathway (argmax of cellEnzymes). */
  cellGuild: Uint8Array;
  /** Colony id (0 = free-living) and member count (capped at 255). */
  cellColony: Uint32Array;
  cellColonySize: Uint8Array;
  /** Controller thrust output -1..1 (0 without a controller) and whether a controller exists. */
  cellThrust: Float32Array;
  cellHasController: Uint8Array;
  /** Endosymbiont count and the first symbiont's guild (UNKNOWN_GUILD = unknown). */
  cellSymbionts: Uint8Array;
  cellSymbiontGuild: Uint8Array;
  /** Outward rock normal per cell (2 per cell) where CellFlag.attached is set. */
  cellAnchor: Float32Array;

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
  /** Index into the variant's vent specs (geometryVentSpecs), or -1. */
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
    variant: "classic",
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
    cellFlagellaForces: new Float32Array(0),
    cellBeatInterval: new Float32Array(0),
    cellImpulseFlash: new Float32Array(0),
    bioSource: "none",
    cellEnzymes: new Float32Array(0),
    cellGuild: new Uint8Array(0),
    cellColony: new Uint32Array(0),
    cellColonySize: new Uint8Array(0),
    cellThrust: new Float32Array(0),
    cellHasController: new Uint8Array(0),
    cellSymbionts: new Uint8Array(0),
    cellSymbiontGuild: new Uint8Array(0),
    cellAnchor: new Float32Array(0),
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
  frame.cellFlagellaForces = grow(frame.cellFlagellaForces, cap * MAX_FLAGELLA);
  frame.cellBeatInterval = grow(frame.cellBeatInterval, cap);
  frame.cellImpulseFlash = grow(frame.cellImpulseFlash, cap);
  frame.cellEnzymes = grow(frame.cellEnzymes, cap * BIO_PATHWAYS);
  frame.cellGuild = grow(frame.cellGuild, cap);
  frame.cellColony = grow(frame.cellColony, cap);
  frame.cellColonySize = grow(frame.cellColonySize, cap);
  frame.cellThrust = grow(frame.cellThrust, cap);
  frame.cellHasController = grow(frame.cellHasController, cap);
  frame.cellSymbionts = grow(frame.cellSymbionts, cap);
  frame.cellSymbiontGuild = grow(frame.cellSymbiontGuild, cap);
  frame.cellAnchor = grow(frame.cellAnchor, cap * 2);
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
  // Settings ride on the snapshot meta, which is not in every frame: keep the last known variant.
  const variant = snapshot.settings?.environmentVariant;
  if (variant && variant !== out.variant) {
    out.variant = variant;
    out.worldVersion += 1;
  }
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
      for (let k = 0; k < count; k += 1) {
        out.cellFlagellaAngles[fBase + k] = movement.flagella[k].angle;
        out.cellFlagellaForces[fBase + k] = Number.isFinite(movement.flagella[k].force) ? movement.flagella[k].force : 0.1;
      }
      out.cellBeatInterval[i] = Number.isFinite(movement.interval) ? movement.interval : 190;
      out.cellImpulseFlash[i] = movement.impulseFlash ?? 0;
    } else {
      out.cellFlagellaCount[i] = 0;
      out.cellImpulseFlash[i] = 0;
    }
  }
  out.cellCount = cellCount;
  fillBioInputs(snapshot, out);
  if (DEBUG.cells > cellCount && cellCount > 0) replicateCellsForDebug(out, DEBUG.cells);
  if (DEBUG.guilds) fakeBioForDebug(out);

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
  const ventSpecs = geometryVentSpecs(out.variant);
  ensureVentCapacity(out, ventCount);
  for (let i = 0; i < ventCount; i += 1) {
    const vent = vents[i];
    const spec = i < ventSpecs.length ? ventSpecs[i] : null;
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

// ---------------------------------------------------------------- biology adapter (WP-53)

type BioCell = {
  burrow?: number;
  adhesionSurface?: number;
  enzymes?: number[];
  colonyId?: number;
  colonySize?: number;
  ctl?: number[];
  symbionts?: Array<{ enzymes?: number[]; guild?: number } | null | undefined>;
};

const poseProbe: TerrainProbe = { d: 0, nx: 0, ny: -1 };

/** Pose (src/world/cellPose.ts) as cell flags, plus the anchor normal for attached cells. */
function setPose(out: FrameInputs, i: number, pose: number, nx: number, ny: number): void {
  if (pose === POSE_BURIED) out.cellFlags[i] |= CellFlag.buried;
  else if (pose === POSE_ATTACHED) {
    out.cellFlags[i] |= CellFlag.attached;
    out.cellAnchor[i * 2] = nx;
    out.cellAnchor[i * 2 + 1] = ny;
  }
}

/** Index of the strongest pathway; ties keep the earlier (graze first). */
function argmaxPathway(values: ArrayLike<number>, base: number): number {
  let best = 0;
  let bestValue = values[base] ?? 0;
  for (let k = 1; k < BIO_PATHWAYS; k += 1) {
    const value = values[base + k] ?? 0;
    if (value > bestValue) {
      best = k;
      bestValue = value;
    }
  }
  return best;
}

/**
 * Fill the per-cell bio arrays for the cells already in `out` (same order as
 * `snapshot.protocells`). Worker mode reads the packed `bio.*` codec sections;
 * in-process mode reads the protocell objects. Allocation-free.
 */
export function fillBioInputs(snapshot: AbiogenesisRenderSnapshot, out: FrameInputs): void {
  const n = out.cellCount;
  const enzymesOut = out.cellEnzymes;
  const codec = snapshot.codec;
  const guild = codec ? codec.find("bio.guild") : null;
  if (codec && guild && guild.length >= n) {
    const enzymes = codec.find("bio.enzymes");
    const colony = codec.find("bio.colony");
    const colonySize = codec.find("bio.colonySize");
    const thrust = codec.find("bio.thrust");
    const symbionts = codec.find("bio.symbionts");
    const symbiontGuild = codec.find("bio.symbiontGuild");
    const pose = codec.find("bio.pose");
    const anchor = codec.find("bio.anchor");
    const hasPose = !!pose && pose.length >= n && !!anchor && anchor.length >= n * 2;
    const hasEnzymes = !!enzymes && enzymes.length >= n * BIO_PATHWAYS;
    for (let i = 0; i < n; i += 1) {
      const g = guild[i] < BIO_PATHWAYS ? guild[i] : 0;
      out.cellGuild[i] = g;
      const base = i * BIO_PATHWAYS;
      for (let k = 0; k < BIO_PATHWAYS; k += 1) enzymesOut[base + k] = hasEnzymes ? enzymes![base + k] / 255 : k === g ? 1 : 0;
      out.cellColony[i] = colony && colony.length > i ? colony[i] >>> 0 : 0;
      out.cellColonySize[i] = colonySize && colonySize.length > i ? colonySize[i] : 1;
      const t = thrust && thrust.length > i ? thrust[i] / 127 : 0;
      out.cellThrust[i] = t < -1 ? -1 : t > 1 ? 1 : t;
      out.cellHasController[i] = t !== 0 ? 1 : 0;
      out.cellSymbionts[i] = symbionts && symbionts.length > i ? symbionts[i] : 0;
      const symGuild = symbiontGuild && symbiontGuild.length > i ? symbiontGuild[i] : 255;
      out.cellSymbiontGuild[i] = symGuild < BIO_PATHWAYS ? symGuild : UNKNOWN_GUILD;
      if (hasPose) setPose(out, i, pose![i], anchor![i * 2] / 127, anchor![i * 2 + 1] / 127);
    }
    out.bioSource = "codec";
    return;
  }

  const cells = snapshot.protocells;
  const terrain = geometryTerrain(out.variant, out.worldWidth, out.worldHeight);
  let any = false;
  for (let i = 0; i < n; i += 1) {
    const cell = cells[i] as unknown as BioCell;
    if (terrain) {
      const p = cellPose(terrain, cells[i].x, cells[i].y, cells[i].size, cell.burrow ?? 0, cell.adhesionSurface ?? 0, poseProbe);
      setPose(out, i, p, poseProbe.nx, poseProbe.ny);
    }
    const base = i * BIO_PATHWAYS;
    const enzymes = cell.enzymes;
    if (enzymes && enzymes.length > 0) {
      any = true;
      for (let k = 0; k < BIO_PATHWAYS; k += 1) {
        const value = enzymes[k] ?? 0;
        enzymesOut[base + k] = value > 0 ? (value < 1 ? value : 1) : 0;
      }
    } else {
      for (let k = 0; k < BIO_PATHWAYS; k += 1) enzymesOut[base + k] = k === 0 ? 1 : 0;
    }
    out.cellGuild[i] = argmaxPathway(enzymesOut, base);
    out.cellColony[i] = (cell.colonyId ?? 0) >>> 0;
    out.cellColonySize[i] = Math.min(255, cell.colonySize ?? 1);
    const ctl = cell.ctl;
    const t = ctl ? ctl[6] ?? 0 : 0;
    out.cellThrust[i] = t < -1 ? -1 : t > 1 ? 1 : t || 0;
    out.cellHasController[i] = ctl ? 1 : 0;
    const symbionts = cell.symbionts;
    const symCount = symbionts ? symbionts.length : 0;
    out.cellSymbionts[i] = symCount > 255 ? 255 : symCount;
    let symGuild = UNKNOWN_GUILD;
    const first = symCount > 0 ? symbionts![0] : null;
    if (first) {
      // The sim's Symbiont records the pathway it contributes (WP-46).
      const pathway = (first as { pathway?: number }).pathway;
      if (typeof pathway === "number" && pathway >= 0 && pathway < BIO_PATHWAYS) symGuild = pathway;
      else if (typeof first.guild === "number" && first.guild >= 0 && first.guild < BIO_PATHWAYS) symGuild = first.guild;
      else if (first.enzymes && first.enzymes.length > 0) symGuild = argmaxPathway(first.enzymes, 0);
    }
    out.cellSymbiontGuild[i] = symGuild;
  }
  out.bioSource = any ? "cells" : "none";
}

// ---------------------------------------------------------------- dev-only URL params (WP-53)
//
// debugGuilds=1  fake guild/enzyme/colony/symbiont/thrust data from cell ids, so
//                screenshots can show every guild without waiting for evolution.
// debugCells=N   clone the live cells (jittered across the world) up to N cells,
//                for renderer CPU/GPU timing at realistic populations.
// debugProbe=1   cells/particles layers time their CPU update and (with gl.finish,
//                which stalls the pipeline: timing only) their GPU draws, and
//                publish them on window.__wp53Stats.
// None of these change the sim; the first two only change what the renderer draws.

export const RENDER_DEBUG = readDebugParams();
const DEBUG = RENDER_DEBUG;

function readDebugParams(): { guilds: boolean; cells: number; probe: boolean } {
  try {
    const params = new URLSearchParams(typeof location !== "undefined" ? location.search : "");
    const cells = Number(params.get("debugCells") ?? 0);
    return {
      guilds: params.get("debugGuilds") === "1",
      cells: Number.isFinite(cells) ? Math.min(20000, Math.max(0, Math.floor(cells))) : 0,
      probe: params.get("debugProbe") === "1"
    };
  } catch {
    return { guilds: false, cells: 0, probe: false };
  }
}

/** Rolling debug timings (debugProbe=1 only). */
export const debugProbeStats: Record<string, number> = {};
if (DEBUG.probe && typeof window !== "undefined") (window as unknown as { __wp53Stats: Record<string, number> }).__wp53Stats = debugProbeStats;

/** Exponential moving average into debugProbeStats[key]. */
export function recordDebugProbe(key: string, value: number): void {
  const prev = debugProbeStats[key];
  debugProbeStats[key] = prev === undefined ? value : prev * 0.95 + value * 0.05;
}

function debugHash(value: number): number {
  let t = (value * 0x9e3779b1) >>> 0;
  t = Math.imul(t ^ (t >>> 15), 0x2c1b3c6d);
  t = Math.imul(t ^ (t >>> 12), 0x297a2d39);
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
}

function replicateCellsForDebug(out: FrameInputs, target: number): void {
  const count = out.cellCount;
  ensureCellCapacity(out, target);
  const width = out.worldWidth;
  const height = out.worldHeight;
  for (let i = count; i < target; i += 1) {
    const s = i % count;
    // Positions depend only on i (not on the source cell, which shifts as cells are born and die).
    out.cellId[i] = (0x40000000 + i) >>> 0;
    out.cellLineage[i] = 1 + Math.floor(debugHash(i * 5 + 7) * 60);
    const hx = debugHash(i * 2 + 1);
    const hy = debugHash(i * 2 + 2);
    out.cellX[i] = hx * width + Math.sin(out.timeSeconds * 0.21 + i * 1.7) * 8;
    out.cellY[i] = height * (0.12 + 0.72 * hy) + Math.sin(out.timeSeconds * 0.3 + i) * 6;
    out.cellRadius[i] = out.cellRadius[s];
    out.cellOrientation[i] = out.cellOrientation[s] + hx * 6.283;
    out.cellMembrane.copyWithin(i * MEMBRANE_POINTS, s * MEMBRANE_POINTS, (s + 1) * MEMBRANE_POINTS);
    out.cellColor.copyWithin(i * 3, s * 3, s * 3 + 3);
    out.cellFlags[i] = out.cellFlags[s];
    out.cellEnergy[i] = out.cellEnergy[s];
    out.cellParasite[i] = out.cellParasite[s];
    out.cellFlagellaCount[i] = out.cellFlagellaCount[s];
    out.cellFlagellaAngles.copyWithin(i * MAX_FLAGELLA, s * MAX_FLAGELLA, (s + 1) * MAX_FLAGELLA);
    out.cellImpulseFlash[i] = out.cellImpulseFlash[s];
    out.cellEnzymes.copyWithin(i * BIO_PATHWAYS, s * BIO_PATHWAYS, (s + 1) * BIO_PATHWAYS);
    out.cellGuild[i] = out.cellGuild[s];
    out.cellColony[i] = 0;
    out.cellColonySize[i] = 1;
    out.cellThrust[i] = out.cellThrust[s];
    out.cellHasController[i] = out.cellHasController[s];
    out.cellSymbionts[i] = out.cellSymbionts[s];
    out.cellSymbiontGuild[i] = out.cellSymbiontGuild[s];
  }
  out.cellCount = target;
}

function fakeBioForDebug(out: FrameInputs): void {
  const n = out.cellCount;
  const bucket = 34; // spatial bucket (world px) that becomes a fake colony
  for (let i = 0; i < n; i += 1) {
    const lineage = out.cellLineage[i];
    const id = out.cellId[i];
    const g = Math.min(BIO_PATHWAYS - 1, Math.floor(debugHash(lineage ^ 0x51ed) * BIO_PATHWAYS));
    const base = i * BIO_PATHWAYS;
    for (let k = 0; k < BIO_PATHWAYS; k += 1) out.cellEnzymes[base + k] = 0.05;
    out.cellEnzymes[base + g] = 0.9;
    const mix = debugHash(lineage * 3 + 1);
    if (mix < 0.3) out.cellEnzymes[base + ((g + 1 + Math.floor(mix * 13)) % BIO_PATHWAYS)] = 0.8;
    out.cellGuild[i] = argmaxPathway(out.cellEnzymes, base);
    const colonial = debugHash(lineage * 5 + 2) < 0.5;
    out.cellColony[i] = colonial ? 1 + Math.floor(out.cellX[i] / bucket) + 4096 * Math.floor(out.cellY[i] / bucket) : 0;
    out.cellColonySize[i] = colonial ? 2 : 1;
    const sym = debugHash(id * 11 + 3);
    out.cellSymbionts[i] = sym < 0.25 ? 1 + Math.floor(sym * 12) : 0;
    out.cellSymbiontGuild[i] = sym < 0.12 ? 2 : sym < 0.25 ? 1 : UNKNOWN_GUILD;
    const ctl = debugHash(id * 17 + 5) < 0.5;
    out.cellHasController[i] = ctl ? 1 : 0;
    out.cellThrust[i] = ctl ? Math.max(0, Math.sin(out.timeSeconds * 0.9 + (id % 97))) : 0;
  }
  out.bioSource = "debug";
}
