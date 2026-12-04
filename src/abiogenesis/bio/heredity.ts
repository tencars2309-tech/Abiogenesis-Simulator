// Heredity (evolution v3): the cell is its genome again.
//
// As in the original simulator (commit b31e2b8), a cell's traits are its
// heredity. A daughter is a copy of its parent with small changes:
//
//   every division   size and membrane shape drift (so lineages always wander)
//   often (18%)      buoyancy, the movement trait, feeding pathways, holdfast,
//                    burrowing, oxygen tolerance and cost efficiencies take a
//                    small step up or down
//   ladders          wall, breach, parasite and resistance levels step up or
//                    down with fixed odds that mostly favour down, so a high
//                    level lasts only while selection holds it
//   rarely (jump)    a new ability appears, weak: a first stub of a flagellum
//                    (a filopodium), rhythmic beating, a new feeding pathway, a
//                    holdfast, a burrower, a detox, a behaviour network
//
// A weak new ability is not useful by itself; selection builds it up one small
// step at a time (a twitching stub becomes a swimmer as force, count and beat
// evolve), or lets it decay away. Nothing here decides which traits win.
//
// Evolution v4 (docs/EVOLUTION_V4_PLAN.md), when switched on (terrain worlds by default):
//   duplication      a new chemistry pathway arises as a silent copy of the cell's
//                    strongest pathway, at 30-70% of its strength
//   dormant genes    a silent pathway costs nothing and does nothing; it drifts,
//                    decays slowly, and now and then switches on (and a working one
//                    goes silent), so a lineage can cross the gap a weak pathway can't
//   step size        each lineage carries its own mutation size, which evolves
// Every v4 draw comes from the v4 stream (V4Genetics.rng): with v4 off, nothing changes.
//
// Carnivory is not a separate switch: it is how good a cell's engulfing pathway
// is (level = efficiency x 5). Engulfing appears weak, below the predator
// threshold, climbs by small steps, and can fade back to grazing.

import type { AbiogenesisSettings, CellFeatures, MovementTrait, Protocell } from "../state";
import {
  activateRhythmicBeating,
  addMovementFlagellum,
  cloneMovementTrait,
  createInitialMovementTrait,
  mutateMovementTrait,
  normalizeCarnivorousTrait,
  type FeatureJumpResult
} from "../features";
import { createDeNovoControllerWeights } from "./controller";
import { BURROW_MIN, HOLDFAST_GRIP } from "./traitThresholds";

export const ENZYME = {
  /** Grazing on food particles, clouds, haze and deposits (the founders' way of eating). */
  graze: 0,
  /** Reductant + oxidant at the redox interface. */
  chemolith: 1,
  /** Light harvesting near the top; releases oxygen. */
  photo: 2,
  /** Engulfing other cells (predation): level = efficiency x maxPredatorLevel. */
  engulf: 3,
  /** Dissolved organic carbon uptake. */
  osmotroph: 4
} as const;
export const ENZYME_PATHWAY_COUNT = 5;

export type HeredityLimits = {
  founderSize: number;
  minSize: number;
  maxSize: number;
  membranePoints: number;
};

type Rng = () => number;

/**
 * Evolution v4 controls for one division (resolved by the sim from its settings), or null when
 * v4 is off. `rng` is the v4 stream; the main stream is never drawn for v4.
 */
export type V4Genetics = {
  rng: Rng;
  /** Share of new chemistry pathways that arise as dormant duplicates (0..1). */
  duplication: number;
  /** Chance per division that a dormant pathway switches on. */
  wakeRate: number;
  /** Chance per division that a working pathway goes silent (cells with two or more). */
  silenceRate: number;
  /** Sd (log scale) of the per-division change in the lineage's step size; 0 = sizes fixed at v3. */
  stepSizeEvolution: number;
  /** Chance per division that a cell with two or more working pathways gains a weak regulator. */
  switchingJump: number;
  /** Chance per division that a working chemistry pathway is copied onto a plasmid. */
  plasmidJump: number;
};

/** Evolution v4 constants. */
export const V4 = {
  /** A duplicate starts at this share of its source's strength, plus up to `duplicateSpread`. */
  duplicateMin: 0.3,
  duplicateSpread: 0.4,
  /** Dormant genes drift this much faster than working ones (no selection holds them). */
  dormantDrift: 1.5,
  /** Strength a dormant gene loses per division (pseudogene decay). */
  dormantDecay: 0.002,
  minStepScale: 0.25,
  maxStepScale: 3,
  /** A new regulator starts at this strength, plus up to `switchingSpread`. */
  switchingStart: 0.05,
  switchingSpread: 0.1,
  /** Regulation: every `regulateEvery` ticks expression moves toward its target by switching x `regulateRate`. */
  regulateEvery: 30,
  regulateRate: 0.25,
  /** A turned-down pathway keeps this much expression (it is never switched fully off). */
  expressionFloor: 0.1,
  /** Upkeep per unit of switching, per tick. */
  switchingUpkeep: 0.0004,
  /** A plasmid copies its pathway at this share of the source, plus up to `plasmidSpread`. */
  plasmidCopyMin: 0.6,
  plasmidCopySpread: 0.4,
  /** A new plasmid's transfer trait: start plus up to spread. */
  plasmidTransferStart: 0.05,
  plasmidTransferSpread: 0.1,
  /** Chance per daughter that it does not receive the plasmid (segregation loss). */
  plasmidLoss: 0.04,
  /** Plasmid upkeep per tick: base plus per unit of transfer (the pilus machinery). */
  plasmidUpkeep: 0.0003,
  plasmidTransferUpkeep: 0.003,
  /** Each crossing costs the donor this share of its full energy (building the bridge and the copy). */
  plasmidConjugationCost: 0.03
} as const;

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- the jump menu
//
// Per-daughter chance of each jump = settings.evolutionaryJumpRate x weight (x the
// cell's mutator). Movement and rhythm keep the original's weights, so a first
// filopodium appears about as often as it did there (0.008 x 0.8 per daughter).
// The newer abilities keep the rates they had as new genes before v3.
export const JUMP_WEIGHTS = {
  /** A first weak flagellum, or one more flagellum. */
  movement: 0.8,
  /** Flagella fire one at a time in an evolving pattern (needs 2 or more). */
  rhythmicBeating: 0.18,
  /** +1 parasite level. */
  parasitism: 0.006,
  /**
   * A feeding enzyme is copied and starts on a new reaction, weakly. Ecology update: 0.1 -> 0.5.
   * At 0.1 a light enzyme arose among the few surface cells about once per 60,000 ticks, so
   * no new way of feeding ever got the chance to be selected (supply, not payoff, was the limit).
   */
  pathway: 0.5,
  /** A sticky surface: a weak holdfast (and a little stickiness to kin). */
  holdfast: 0.0156,
  /** A weak burrower. */
  burrow: 0.0125,
  /** A little oxygen tolerance. */
  detox: 0.0125,
  /** A small behaviour network. */
  controller: 0.0156
} as const;
export type JumpKind = keyof typeof JUMP_WEIGHTS;

// ---------------------------------------------------------------- small steps

/** Size of one small step for each continuous trait (uniform +- this, or a gaussian sd where noted). */
const STEP = {
  /** 5% of the range per step, like a flagellum's force (0.02 of 0.4). */
  pathway: 0.05,
  pathwayTemp: 0.03,
  adhesion: 0.04,
  burrow: 0.035,
  detox: 0.025,
  /** A trait value this small is gone (stops costing upkeep). */
  lost: 0.01
} as const;
/** Behaviour network, kept exactly as before v3: weights nudged on 12% of divisions, lost on 0.3%. */
const CONTROLLER_MUTATION = 0.12;
const CONTROLLER_LOSS = 0.003;
const MUTATOR_MUTATION = 0.12;
/** At the default base mutation rate (0.18) the two above run at exactly these rates. */
const DEFAULT_BASE_MUTATION_RATE = 0.18;

/** Specialist advantage (settings.specialization): loss of a pathway's efficiency per unit of the others. */
export const DEFAULT_SPECIALIZATION = 0.35;
/**
 * Shared pathway budget (settings.pathwayBudget, NR-1): exponent of the share each feeding pathway
 * works at once the cell's total strength passes 1. 0 = the old cross-penalty (`specialization`).
 */
export const DEFAULT_PATHWAY_BUDGET = 0;

/** Weight of engulfing, relative to each chemistry, when a new pathway is picked (ecology update). */
const ENGULF_PICK_WEIGHT = 0.2;

// ---------------------------------------------------------------- upkeep (per tick)
// Base metabolism is 0.0025. Costs are charged above the founder (graze 1), so
// founders keep the original balance.
const ENZYME_UPKEEP = 0.00035;
const DETOX_UPKEEP = 0.0003;
const ADHESION_UPKEEP = 0.0001;
const BURROW_UPKEEP = 0.00012;
const CONTROLLER_WEIGHT_UPKEEP = 0.0000015;
const SYMBIONT_UPKEEP = 0.0002;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function gaussian(rng: Rng): number {
  const u = Math.max(1e-12, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function step(value: number, size: number, rng: Rng): number {
  return value + (rng() * 2 - 1) * size;
}

// ---------------------------------------------------------------- founders

/** Strength of a producer-first founder's chemosynthesis (settings.producerFirst): weak, and its only way to feed. */
export const PRODUCER_FOUNDER_CHEMOLITH = 0.3;

/**
 * Heritable traits of a founder: a plain grazer with no extra abilities, or, in a producer-first
 * world, a weak chemical feeder that cannot graze (same random draws either way).
 */
export function founderTraits(cell: Protocell, rng: Rng, producer = false): void {
  // Founders differ in buoyancy, so some lineages start in the water column.
  cell.buoyancy = 0.4 + rng() * 0.55;
  cell.pathways = producer ? [0, PRODUCER_FOUNDER_CHEMOLITH, 0, 0, 0] : [1, 0, 0, 0, 0];
  cell.enzymeTemp = [0.5, 0.5, 0.5, 0.5, 0.5];
  cell.receptor = Math.floor(rng() * 65536);
  cell.parasiteKey = 0;
  cell.mutator = 1;
  cell.detox = 0;
  cell.predatorCost = 1;
  cell.adhesionSurface = 0;
  cell.adhesionKin = 0;
  cell.burrow = 0;
  cell.controller = undefined;
}

// ---------------------------------------------------------------- inheritance

/** The heritable part of a cell, copied (deep where needed) for a daughter. */
export type HeritableTraits = Pick<
  Protocell,
  | "baseSize"
  | "buoyancy"
  | "membrane"
  | "features"
  | "parasiteLevel"
  | "parasiteResistance"
  | "receptor"
  | "parasiteKey"
  | "controller"
  | "adhesionSurface"
  | "adhesionKin"
  | "burrow"
  | "pathways"
  | "enzymeTemp"
  | "detox"
  | "mutator"
  | "predatorCost"
  | "dormant"
  | "dormantTemp"
  | "stepScale"
  | "switching"
  | "plasmidPathway"
  | "plasmidStrength"
  | "plasmidTransfer"
>;

export function copyHeritable(parent: Protocell): HeritableTraits {
  const features: CellFeatures = {};
  if (parent.features.movement) features.movement = cloneMovementTrait(parent.features.movement);
  if (parent.features.cellWall) features.cellWall = { ...parent.features.cellWall };
  if (parent.features.lyticBreach) features.lyticBreach = { ...parent.features.lyticBreach };
  return {
    baseSize: parent.baseSize,
    buoyancy: parent.buoyancy,
    membrane: parent.membrane.slice(),
    features,
    parasiteLevel: parent.parasiteLevel,
    parasiteResistance: parent.parasiteResistance,
    receptor: parent.receptor,
    parasiteKey: parent.parasiteKey,
    controller: parent.controller ? parent.controller.slice() : undefined,
    adhesionSurface: parent.adhesionSurface ?? 0,
    adhesionKin: parent.adhesionKin ?? 0,
    burrow: parent.burrow ?? 0,
    pathways: (parent.pathways ?? [1, 0, 0, 0, 0]).slice(),
    enzymeTemp: (parent.enzymeTemp ?? [0.5, 0.5, 0.5, 0.5, 0.5]).slice(),
    detox: parent.detox ?? 0,
    mutator: parent.mutator ?? 1,
    predatorCost: parent.predatorCost ?? 1,
    dormant: parent.dormant ? parent.dormant.slice() : undefined,
    dormantTemp: parent.dormantTemp ? parent.dormantTemp.slice() : undefined,
    stepScale: parent.stepScale,
    switching: parent.switching,
    plasmidPathway: parent.plasmidPathway,
    plasmidStrength: parent.plasmidStrength,
    plasmidTransfer: parent.plasmidTransfer
  };
}

/**
 * Mutate a daughter's heritable traits in place. `rateMultiplier` scales every
 * gated chance (spontaneous origins use a strongly varied copy of the founder).
 * Returns the jump that happened, if any. Carnivory is re-derived afterwards by
 * deriveTraits; the arms-race ladders here read the carnivory the new engulfing
 * efficiency implies.
 */
/**
 * `localTemperature` (the T field where the daughter is born, if known): a newly arisen feeding
 * pathway starts tuned to it (ecology update), so its first weak step can pay where the cell lives.
 */
export function mutateHeritable(
  t: HeritableTraits,
  settings: AbiogenesisSettings,
  limits: HeredityLimits,
  rng: Rng,
  rateMultiplier = 1,
  localTemperature?: number,
  v4: V4Genetics | null = null
): FeatureJumpResult | null {
  const mutator = clamp(finite(t.mutator, 1), 0.2, 4);
  const p = clamp(finite(settings.baseMutationRate, DEFAULT_BASE_MUTATION_RATE) * mutator * rateMultiplier, 0, 1);
  const rateScale = p / DEFAULT_BASE_MUTATION_RATE;
  // Evolution v4: the lineage's own step size scales every small step (1 = v3; no draws change).
  const scale = v4 && v4.stepSizeEvolution > 0 ? clamp(finite(t.stepScale, 1), V4.minStepScale, V4.maxStepScale) : 1;

  // Every division (the original's operators).
  t.baseSize = mutateSize(t.baseSize, limits, rng);
  t.membrane = mutateMembrane(t.membrane, rng);
  if (rng() < p) t.buoyancy = clamp(t.buoyancy + (rng() < 0.5 ? -0.03 : 0.03) * scale, 0, 1);

  // Movement: the whole original trait (force, count, angle, beat interval,
  // drift, jitter, tumbling, rhythm pattern and its own mutation rate).
  if (t.features.movement && rng() < p) mutateMovementTrait(t.features.movement, rng);

  // Feeding pathways: each present pathway takes a small step; one that reaches
  // nothing is gone. (A pathway at zero only reappears by a jump.)
  const pathways = t.pathways!;
  const temps = t.enzymeTemp!;
  for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) {
    if (pathways[k] <= 0) continue;
    if (rng() < p) {
      const next = clamp(step(pathways[k], STEP.pathway * scale, rng), 0, 1);
      pathways[k] = next < STEP.lost ? 0 : next;
    }
    if (rng() < p) temps[k] = clamp(step(temps[k], STEP.pathwayTemp * scale, rng), 0, 1);
  }
  if (v4) mutateV4(t, p, scale, v4);
  const carnivore = Math.floor(pathways[ENZYME.engulf] * Math.max(1, Math.floor(settings.maxPredatorLevel))) >= 1;
  if (carnivore && rng() < p) {
    t.predatorCost = clamp(
      finite(t.predatorCost, 1) + (rng() * 2 - 1) * settings.predatorCostEfficiencyMutationStep,
      clamp(settings.predatorMinCostMultiplier, 0, 1),
      1
    );
  }

  // Terrain and chemistry abilities: small steps once present.
  t.adhesionSurface = stepTrait(t.adhesionSurface ?? 0, STEP.adhesion * scale, p, rng);
  t.adhesionKin = stepTrait(t.adhesionKin ?? 0, STEP.adhesion * scale, p, rng);
  t.burrow = stepTrait(t.burrow ?? 0, STEP.burrow * scale, p, rng);
  t.detox = stepTrait(t.detox ?? 0, STEP.detox * scale, p, rng);

  // Arms-race ladders (the original's; settings.*LevelUp/DownChance).
  mutateArmsRace(t.features, carnivore, p, settings, rng);
  mutateParasitism(t, carnivore, settings, rng);
  if (rng() < p * 0.67) t.receptor = (Math.floor(finite(t.receptor, 0)) ^ (1 << Math.floor(rng() * 16))) & 0xffff;
  if ((t.parasiteLevel ?? 0) > 0 && rng() < p * 0.5) t.parasiteKey = (Math.floor(finite(t.parasiteKey, 0)) ^ (1 << Math.floor(rng() * 16))) & 0xffff;

  // Behaviour network and mutator, as before v3.
  if (t.controller) {
    if (rng() < CONTROLLER_LOSS * rateScale) t.controller = undefined;
    else if (rng() < CONTROLLER_MUTATION * rateScale) {
      const weights = t.controller;
      for (let index = 0; index < weights.length; index += 1) {
        if (rng() < 0.15) weights[index] = clamp(weights[index] + gaussian(rng) * 0.25, -4, 4);
      }
    }
  }
  if (rng() < MUTATOR_MUTATION * rateScale) t.mutator = clamp(mutator * Math.exp(gaussian(rng) * 0.15), 0.2, 4);

  return maybeJump(t, carnivore, settings, mutator * rateMultiplier, rng, localTemperature, v4);
}

/** Pathways that can be dormant: the chemistries and grazing, never engulfing (predation stays a gradual climb). */
function canBeDormant(k: number): boolean {
  return k !== ENZYME.engulf;
}

/**
 * Evolution v4, once per division (v4 stream only): the step size evolves; dormant pathways
 * drift, decay, and may switch on; a working pathway may go silent.
 */
function mutateV4(t: HeritableTraits, p: number, scale: number, v4: V4Genetics): void {
  const rng = v4.rng;
  if (v4.stepSizeEvolution > 0 && rng() < p) {
    t.stepScale = clamp(finite(t.stepScale, 1) * Math.exp(gaussian(rng) * v4.stepSizeEvolution), V4.minStepScale, V4.maxStepScale);
  }
  const pathways = t.pathways!;
  const temps = t.enzymeTemp!;
  const dormant = t.dormant;
  if (dormant) {
    const dormantTemp = t.dormantTemp ?? (t.dormantTemp = [0.5, 0.5, 0.5, 0.5, 0.5]);
    for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) {
      if (!(dormant[k] > 0)) continue;
      if (rng() < p) dormant[k] = clamp(step(dormant[k], STEP.pathway * V4.dormantDrift * scale, rng), 0, 1);
      if (rng() < p) dormantTemp[k] = clamp(step(dormantTemp[k], STEP.pathwayTemp * V4.dormantDrift * scale, rng), 0, 1);
      dormant[k] *= 1 - V4.dormantDecay;
      if (dormant[k] < STEP.lost) {
        dormant[k] = 0;
        continue;
      }
      if (pathways[k] <= 0 && rng() < v4.wakeRate) {
        pathways[k] = dormant[k];
        temps[k] = dormantTemp[k];
        dormant[k] = 0;
      }
    }
  }
  if (v4.silenceRate > 0) {
    // Only the non-engulfing pathways count: a cell always keeps at least one of them working.
    let working = 0;
    for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) if (pathways[k] > 0 && canBeDormant(k)) working += 1;
    for (let k = 0; k < ENZYME_PATHWAY_COUNT && working >= 2; k += 1) {
      if (!(pathways[k] > 0) || !canBeDormant(k) || rng() >= v4.silenceRate) continue;
      const silent = t.dormant ?? (t.dormant = [0, 0, 0, 0, 0]);
      const silentTemp = t.dormantTemp ?? (t.dormantTemp = [0.5, 0.5, 0.5, 0.5, 0.5]);
      silent[k] = Math.max(silent[k], pathways[k]);
      silentTemp[k] = temps[k];
      pathways[k] = 0;
      working -= 1;
    }
  }
  if (t.dormant && !t.dormant.some((value) => value > 0)) {
    t.dormant = undefined;
    t.dormantTemp = undefined;
  }
  // Switching on demand: a regulator appears weak on a cell with two or more working pathways,
  // then takes small steps like any trait (and is lost below the usual threshold).
  if ((t.switching ?? 0) > 0) {
    if (rng() < p) {
      const next = clamp(step(t.switching!, STEP.pathway * scale, rng), 0, 1);
      t.switching = next < STEP.lost ? undefined : next;
    }
  } else if (v4.switchingJump > 0) {
    let working = 0;
    for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) if (pathways[k] > 0 && canBeDormant(k)) working += 1;
    if (working >= 2 && rng() < v4.switchingJump * (p / DEFAULT_BASE_MUTATION_RATE)) {
      t.switching = V4.switchingStart + rng() * V4.switchingSpread;
    }
  }
  mutatePlasmid(t, p, scale, v4);
}

/** Chemistry pathways a plasmid can carry (never grazing, which every cell has, nor engulfing, which climbs gradually). */
function plasmidCanCarry(k: number): boolean {
  return k === ENZYME.chemolith || k === ENZYME.photo || k === ENZYME.osmotroph;
}

/**
 * Evolution v4 plasmids, per daughter (v4 stream): a carried plasmid may be lost (segregation) and
 * its strength and transfer take small steps; a cell without one may copy one of its working
 * chemistry pathways onto a new, weakly spreading plasmid.
 */
function mutatePlasmid(t: HeritableTraits, p: number, scale: number, v4: V4Genetics): void {
  const rng = v4.rng;
  if (t.plasmidPathway !== undefined) {
    if (rng() < V4.plasmidLoss) {
      t.plasmidPathway = t.plasmidStrength = t.plasmidTransfer = undefined;
      return;
    }
    if (rng() < p) t.plasmidStrength = clamp(step(finite(t.plasmidStrength, 0), STEP.pathway * scale, rng), 0, 1);
    if (rng() < p) t.plasmidTransfer = clamp(step(finite(t.plasmidTransfer, 0), STEP.pathway * scale, rng), 0, 1);
    if (finite(t.plasmidStrength, 0) < STEP.lost) t.plasmidPathway = t.plasmidStrength = t.plasmidTransfer = undefined;
    return;
  }
  if (!(v4.plasmidJump > 0)) return;
  const pathways = t.pathways!;
  let candidates = 0;
  for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) if (plasmidCanCarry(k) && pathways[k] >= 0.1) candidates += 1;
  if (candidates === 0 || rng() >= v4.plasmidJump * (p / DEFAULT_BASE_MUTATION_RATE)) return;
  let pick = Math.floor(rng() * candidates);
  for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) {
    if (!plasmidCanCarry(k) || pathways[k] < 0.1) continue;
    if (pick-- > 0) continue;
    t.plasmidPathway = k;
    t.plasmidStrength = pathways[k] * (V4.plasmidCopyMin + rng() * V4.plasmidCopySpread);
    t.plasmidTransfer = V4.plasmidTransferStart + rng() * V4.plasmidTransferSpread;
    return;
  }
}

function stepTrait(value: number, size: number, p: number, rng: Rng): number {
  if (!(value > 0) || rng() >= p) return value > 0 ? value : 0;
  const next = clamp(step(value, size, rng), 0, 1);
  return next < STEP.lost ? 0 : next;
}

function mutateSize(size: number, limits: HeredityLimits, rng: Rng): number {
  const drift = 0.05 + rng() * 0.05;
  const direction = rng() < 0.5 ? -1 : 1;
  return clamp(size * (1 + direction * drift), limits.minSize, limits.maxSize);
}

function mutateMembrane(membrane: number[], rng: Rng): number[] {
  const next = membrane.slice();
  const changes = 1 + Math.floor(rng() * 4);
  for (let index = 0; index < changes; index += 1) {
    const at = Math.floor(rng() * next.length);
    const amount = 0.03 + rng() * 0.05;
    const direction = rng() < 0.5 ? -1 : 1;
    next[at] = clamp(next[at] + direction * amount, 0.72, 1.32);
    const left = (at - 1 + next.length) % next.length;
    const right = (at + 1) % next.length;
    const neighbour = amount * (0.18 + rng() * 0.24);
    next[left] = clamp(next[left] + direction * neighbour, 0.72, 1.32);
    next[right] = clamp(next[right] + direction * neighbour, 0.72, 1.32);
  }
  if (rng() < 0.22) {
    const at = Math.floor(rng() * next.length);
    next[at] = clamp(next[at] + (1 - next[at]) * 0.18, 0.72, 1.32);
  }
  return next;
}

/** The original wall / breach ladders: a wall only on prey, a breach only on predators. */
function mutateArmsRace(features: CellFeatures, carnivore: boolean, p: number, settings: AbiogenesisSettings, rng: Rng): void {
  if (carnivore) {
    features.cellWall = undefined;
    mutateLevel(features, "lyticBreach", settings.maxLyticBreachLevel, p, settings.lyticBreachInitialMutationChance, settings.lyticBreachLevelUpChance, settings.lyticBreachLevelDownChance, settings, rng);
  } else {
    features.lyticBreach = undefined;
    mutateLevel(features, "cellWall", settings.maxCellWallLevel, p, settings.cellWallInitialMutationChance, settings.cellWallLevelUpChance, settings.cellWallLevelDownChance, settings, rng);
  }
}

function mutateLevel(
  features: CellFeatures,
  trait: "cellWall" | "lyticBreach",
  maxLevel: number,
  p: number,
  initialChance: number,
  upChance: number,
  downChance: number,
  settings: AbiogenesisSettings,
  rng: Rng
): void {
  const current = features[trait]?.level ?? 0;
  if (current <= 0) {
    if (rng() < initialChance) features[trait] = { level: 1, costMultiplier: 1 };
    return;
  }
  const top = Math.max(1, Math.floor(maxLevel));
  let level = clamp(Math.floor(current), 1, top);
  const minCost = clamp(settings.armsRaceMinCostMultiplier, 0, 1);
  let cost = clamp(finite(features[trait]?.costMultiplier, 1), minCost, 1);
  if (rng() < upChance) level += 1;
  if (rng() < downChance) level -= 1;
  if (level <= 0) {
    features[trait] = undefined;
    return;
  }
  if (rng() < p) cost = clamp(cost + (rng() * 2 - 1) * settings.armsRaceCostEfficiencyMutationStep, minCost, 1);
  features[trait] = { level: clamp(level, 1, top), costMultiplier: cost };
}

/** The original parasite and resistance ladders. Predators cannot be parasites. */
function mutateParasitism(t: HeritableTraits, carnivore: boolean, settings: AbiogenesisSettings, rng: Rng): void {
  const maxParasite = Math.max(1, Math.floor(settings.maxParasiteLevel));
  const maxResistance = Math.max(1, Math.floor(settings.maxParasiteResistance));
  if (carnivore) {
    t.parasiteLevel = 0;
  } else if (t.parasiteLevel > 0) {
    let level = clamp(Math.floor(t.parasiteLevel), 1, maxParasite);
    if (rng() < settings.parasiteLevelUpChance) level += 1;
    if (rng() < settings.parasiteLevelDownChance) level -= 1;
    t.parasiteLevel = clamp(level, 0, maxParasite);
  }
  if (t.parasiteResistance <= 0) {
    if (rng() < settings.parasiteResistanceInitialMutationChance) t.parasiteResistance = 1;
    return;
  }
  let resistance = clamp(Math.floor(t.parasiteResistance), 1, maxResistance);
  if (rng() < settings.parasiteResistanceLevelUpChance) resistance += 1;
  if (rng() < settings.parasiteResistanceLevelDownChance) resistance -= 1;
  t.parasiteResistance = clamp(resistance, 0, maxResistance);
}

// ---------------------------------------------------------------- jumps

function eligibleJumps(t: HeritableTraits, carnivore: boolean): JumpKind[] {
  const kinds: JumpKind[] = ["movement"];
  const movement = t.features.movement;
  if (movement && movement.flagella.length > 1 && !movement.rhythmicBeating?.enabled) kinds.push("rhythmicBeating");
  if (!carnivore) kinds.push("parasitism");
  if (t.pathways!.some((value) => value <= 0)) kinds.push("pathway");
  if ((t.adhesionSurface ?? 0) < HOLDFAST_GRIP) kinds.push("holdfast");
  if ((t.burrow ?? 0) < BURROW_MIN) kinds.push("burrow");
  if (!((t.detox ?? 0) > 0)) kinds.push("detox");
  if (!t.controller) kinds.push("controller");
  return kinds;
}

function maybeJump(t: HeritableTraits, carnivore: boolean, settings: AbiogenesisSettings, scale: number, rng: Rng, localTemperature?: number, v4: V4Genetics | null = null): FeatureJumpResult | null {
  const kinds = eligibleJumps(t, carnivore);
  let total = 0;
  for (const kind of kinds) total += JUMP_WEIGHTS[kind];
  const rate = clamp(finite(settings.evolutionaryJumpRate, 0.008), 0, 1) * scale;
  if (rng() >= rate * total) return null;
  let roll = rng() * total;
  let picked: JumpKind = kinds[0];
  for (const kind of kinds) {
    roll -= JUMP_WEIGHTS[kind];
    if (roll <= 0) {
      picked = kind;
      break;
    }
  }
  return applyJump(t, picked, settings, rng, localTemperature, v4);
}

function applyJump(t: HeritableTraits, kind: JumpKind, settings: AbiogenesisSettings, rng: Rng, localTemperature?: number, v4: V4Genetics | null = null): FeatureJumpResult {
  switch (kind) {
    case "movement": {
      // A first weak stub of a flagellum (a filopodium), or one more.
      if (!t.features.movement) {
        t.features.movement = createInitialMovementTrait(rng);
        return { feature: "movement", gained: true };
      }
      const added = addMovementFlagellum(t.features.movement, rng);
      if (!added) mutateMovementTrait(t.features.movement, rng);
      return { feature: "movement", gained: added };
    }
    case "rhythmicBeating":
      return { feature: "rhythmicBeating", gained: t.features.movement ? activateRhythmicBeating(t.features.movement) : false };
    case "parasitism": {
      const max = Math.max(1, Math.floor(settings.maxParasiteLevel));
      const current = clamp(Math.floor(t.parasiteLevel ?? 0), 0, max);
      if (current >= max) return { feature: "parasitism", gained: false };
      t.parasiteLevel = current + 1;
      if (current === 0) t.parasiteKey = Math.floor(rng() * 65536);
      return { feature: "parasitism", gained: true };
    }
    case "pathway": {
      // A feeding enzyme is copied and starts on a reaction the cell does not do:
      // weak at first (well below the 0.2 a predator needs, for engulfing).
      const pathways = t.pathways!;
      // Which reaction the copy lands on: the chemistries equally, engulfing at a fifth of their
      // weight (ecology update). With the pathway jump at 0.5, an even pick made engulfing five
      // times as common as before and level-1 predators took over most worlds.
      let total = 0;
      for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) if (pathways[k] <= 0) total += k === ENZYME.engulf ? ENGULF_PICK_WEIGHT : 1;
      if (total <= 0) return { feature: "pathway", gained: false };
      let pick = rng() * total;
      let pathway = -1;
      for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) {
        if (pathways[k] > 0) continue;
        pathway = k;
        pick -= k === ENZYME.engulf ? ENGULF_PICK_WEIGHT : 1;
        if (pick < 0) break;
      }
      let source = 0;
      for (let k = 1; k < ENZYME_PATHWAY_COUNT; k += 1) if (pathways[k] > pathways[source]) source = k;
      pathways[pathway] = 0.05 + rng() * 0.1;
      // The new enzyme works best at about the temperature where the cell lives (ecology update;
      // it used to keep its source enzyme's optimum, often far from the local water).
      const tuned = localTemperature !== undefined && Number.isFinite(localTemperature) ? localTemperature : t.enzymeTemp![source];
      t.enzymeTemp![pathway] = clamp(tuned + gaussian(rng) * 0.05, 0, 1);
      // Evolution v4, gene duplication: a chemistry pathway arises instead as a silent copy of the
      // strongest pathway (the main-stream draws above are kept, so the main stream is unchanged).
      if (v4 && v4.duplication > 0 && canBeDormant(pathway) && v4.rng() < v4.duplication) {
        const silent = t.dormant ?? (t.dormant = [0, 0, 0, 0, 0]);
        const silentTemp = t.dormantTemp ?? (t.dormantTemp = [0.5, 0.5, 0.5, 0.5, 0.5]);
        silent[pathway] = Math.max(silent[pathway], pathways[source] * (V4.duplicateMin + v4.rng() * V4.duplicateSpread));
        silentTemp[pathway] = t.enzymeTemp![pathway];
        pathways[pathway] = 0;
      }
      return { feature: "pathway", gained: true };
    }
    case "holdfast":
      // Grips from the start, but only just: holds in still water and tears off in a current.
      t.adhesionSurface = HOLDFAST_GRIP + rng() * 0.2;
      t.adhesionKin = Math.max(t.adhesionKin ?? 0, rng() * 0.2);
      return { feature: "holdfast", gained: true };
    case "burrow":
      t.burrow = BURROW_MIN + rng() * 0.2;
      return { feature: "burrower", gained: true };
    case "detox":
      t.detox = 0.02 + rng() * 0.18;
      return { feature: "detox", gained: true };
    case "controller":
      t.controller = createDeNovoControllerWeights(rng);
      return { feature: "controller", gained: true };
  }
}

// ---------------------------------------------------------------- derived phenotype

/**
 * Recompute everything that follows from the heritable traits: the effective
 * enzyme profile (own pathways plus endosymbionts), carnivory (from engulfing),
 * the exclusions (no wall on a predator, no breach or parasitism off one), oxygen
 * tolerance, trait upkeep and the allometric cost factor. Call after any change
 * to heritable traits: birth, gene transfer, symbiosis, lab edits, loading.
 */
export function deriveTraits(cell: Protocell, settings: AbiogenesisSettings, limits: HeredityLimits): void {
  const pathways = cell.pathways ?? (cell.pathways = [1, 0, 0, 0, 0]);
  if (!cell.enzymeTemp || cell.enzymeTemp.length !== ENZYME_PATHWAY_COUNT) cell.enzymeTemp = [0.5, 0.5, 0.5, 0.5, 0.5];
  const enzymes = pathways.slice(0, ENZYME_PATHWAY_COUNT);
  // Evolution v4: a plasmid's pathway works at least at the plasmid's strength (and counts in the trade-off).
  const plasmid = cell.plasmidPathway;
  if (plasmid !== undefined && plasmid >= 0 && plasmid < ENZYME_PATHWAY_COUNT) enzymes[plasmid] = Math.max(enzymes[plasmid], finite(cell.plasmidStrength, 0));
  // Ecology update, specialist advantage: a cell's machinery is a budget. Each feeding pathway
  // works less well for every other one the cell carries (by `specialization` per unit of the
  // others), so a specialist beats a jack-of-all-trades wherever one resource dominates. A weak
  // new pathway on a grazer starts at ~2/3 strength and costs a few percent of grazing: it pays
  // only where its resource is rich, and then selection can trade grazing away for it.
  // Engulfing dilutes the chemistries too; its cost to grazing is grazeEfficiency's own rule.
  // Evolution v4, switching on demand: a regulated cell works (and pays the trade-off) by its
  // expressed profile, pathway strength x expression. Cells without a regulator are untouched.
  const switching = finite(cell.switching, 0);
  if (switching > 0) {
    if (!cell.expression || cell.expression.length !== ENZYME_PATHWAY_COUNT) cell.expression = [1, 1, 1, 1, 1];
    for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) if (k !== ENZYME.engulf) enzymes[k] *= cell.expression[k];
    cell.grazeAccum ??= 0;
    cell.grazeRate ??= 0;
  } else {
    cell.expression = undefined;
    cell.grazeAccum = undefined;
    cell.grazeRate = undefined;
  }
  const budget = clamp(finite(settings.pathwayBudget, DEFAULT_PATHWAY_BUDGET), 0, 3);
  const lambda = clamp(finite(settings.specialization, DEFAULT_SPECIALIZATION), 0, 2);
  if (budget > 0) {
    // NR-1, shared budget: the feeding machinery is one pool. Past a total strength of 1 every
    // pathway works at its share, total^-budget. A weak newcomer on a grazer works at nearly full
    // value (0.1 -> 0.091 at 1) and the cost is spread over everything the cell does; at 1 adding
    // a pathway is neutral where both resources pay the same, above 1 a full generalist earns less
    // than a specialist; and losing grazing strength raises every other pathway's share, so grazing
    // can be traded away by small steps. Expressed strengths count, so a regulator that turns a
    // pathway down frees budget for the others. Engulfing takes budget from the chemistries, but
    // not from grazing, which already pays for it through grazeEfficiency.
    const g = enzymes[ENZYME.graze], c = enzymes[ENZYME.chemolith], p = enzymes[ENZYME.photo], o = enzymes[ENZYME.osmotroph], e = pathways[ENZYME.engulf];
    const feeding = g + c + p + o;
    const share = (total: number) => (total <= 1 ? 1 : Math.pow(total, -budget));
    const grazeShare = share(feeding);
    const chemShare = share(feeding + e);
    enzymes[ENZYME.graze] = g * grazeShare;
    enzymes[ENZYME.chemolith] = c * chemShare;
    enzymes[ENZYME.photo] = p * chemShare;
    enzymes[ENZYME.osmotroph] = o * chemShare;
  } else if (lambda > 0) {
    const g = enzymes[ENZYME.graze], c = enzymes[ENZYME.chemolith], p = enzymes[ENZYME.photo], o = enzymes[ENZYME.osmotroph], e = pathways[ENZYME.engulf];
    const chem = c + p + o;
    enzymes[ENZYME.graze] = g * Math.max(0, 1 - lambda * chem);
    enzymes[ENZYME.chemolith] = c * Math.max(0, 1 - lambda * (g + p + o + e));
    enzymes[ENZYME.photo] = p * Math.max(0, 1 - lambda * (g + c + o + e));
    enzymes[ENZYME.osmotroph] = o * Math.max(0, 1 - lambda * (g + c + p + e));
  }
  for (const symbiont of cell.symbionts ?? []) {
    const k = clamp(Math.floor(symbiont.pathway), 0, ENZYME_PATHWAY_COUNT - 1);
    if (k === ENZYME.engulf) continue;
    enzymes[k] = Math.max(enzymes[k], symbiont.efficiency);
  }
  cell.enzymes = enzymes;

  const maxPredator = Math.max(1, Math.floor(settings.maxPredatorLevel));
  const level = Math.floor(clamp(pathways[ENZYME.engulf], 0, 1) * maxPredator);
  if (level >= 1) {
    cell.features.carnivorous = normalizeCarnivorousTrait(
      { enabled: true, level, costMultiplier: finite(cell.predatorCost, 1) },
      settings.predatorMinCostMultiplier,
      settings.maxPredatorLevel
    );
    cell.features.cellWall = undefined;
    cell.parasiteLevel = 0;
  } else {
    cell.features.carnivorous = undefined;
    cell.features.lyticBreach = undefined;
  }

  const detox = clamp(finite(cell.detox, 0), 0, 1);
  cell.oxygenTolerance = 0.15 + detox;
  let upkeep = 0;
  for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) upkeep += ENZYME_UPKEEP * pathways[k] * pathways[k];
  upkeep -= ENZYME_UPKEEP; // the founder's grazing is part of base metabolism
  upkeep += DETOX_UPKEEP * detox;
  upkeep += ADHESION_UPKEEP * (finite(cell.adhesionSurface, 0) + finite(cell.adhesionKin, 0));
  upkeep += BURROW_UPKEEP * finite(cell.burrow, 0);
  if (cell.controller) {
    let total = 0;
    for (const weight of cell.controller) total += Math.abs(weight);
    upkeep += CONTROLLER_WEIGHT_UPKEEP * total;
  }
  upkeep += SYMBIONT_UPKEEP * (cell.symbionts?.length ?? 0);
  if (switching > 0) upkeep += V4.switchingUpkeep * switching;
  if (plasmid !== undefined) upkeep += V4.plasmidUpkeep + V4.plasmidTransferUpkeep * finite(cell.plasmidTransfer, 0);
  cell.geneUpkeep = Math.max(0, upkeep);
  cell.sizeCostFactor = Math.pow(cell.baseSize / limits.founderSize, finite(settings.metabolicSizeExponent, 2.25));
}

// ---------------------------------------------------------------- gene transfer

/**
 * Horizontal transfer: the recipient picks up one ability the donor has and it
 * lacks (or has worse): a feeding pathway, a flagellum, a holdfast, a burrow, a
 * detox or a behaviour network. Returns true when something was copied; call
 * deriveTraits afterwards.
 */
export function transferTrait(recipient: Protocell, donor: Protocell, rng: Rng): boolean {
  const options: Array<() => void> = [];
  const own = recipient.pathways ?? [1, 0, 0, 0, 0];
  const theirs = donor.pathways ?? [1, 0, 0, 0, 0];
  for (let k = 0; k < ENZYME_PATHWAY_COUNT; k += 1) {
    if (theirs[k] > own[k] + 0.05) {
      options.push(() => {
        own[k] = theirs[k];
        recipient.enzymeTemp![k] = donor.enzymeTemp?.[k] ?? 0.5;
      });
    }
  }
  const donorMovement = donor.features.movement;
  if (donorMovement && donorMovement.flagella.length > 0 && (recipient.features.movement?.flagella.length ?? 0) < 6) {
    options.push(() => {
      const flagellum = donorMovement.flagella[Math.floor(rng() * donorMovement.flagella.length)];
      if (recipient.features.movement) recipient.features.movement.flagella.push({ ...flagellum });
      else {
        const movement: MovementTrait = cloneMovementTrait(donorMovement);
        movement.flagella = [{ ...flagellum }];
        delete movement.rhythmicBeating;
        movement.pulseMode = "synchronous";
        movement.pulsePattern = [0];
        movement.patternIndex = 0;
        recipient.features.movement = movement;
      }
    });
  }
  if ((donor.adhesionSurface ?? 0) > (recipient.adhesionSurface ?? 0) + 0.05) {
    options.push(() => {
      recipient.adhesionSurface = donor.adhesionSurface;
      recipient.adhesionKin = Math.max(recipient.adhesionKin ?? 0, donor.adhesionKin ?? 0);
    });
  }
  if ((donor.burrow ?? 0) > (recipient.burrow ?? 0) + 0.05) options.push(() => (recipient.burrow = donor.burrow));
  if ((donor.detox ?? 0) > (recipient.detox ?? 0) + 0.05) options.push(() => (recipient.detox = donor.detox));
  if (donor.controller && !recipient.controller) options.push(() => (recipient.controller = donor.controller!.slice()));
  if (options.length === 0) return false;
  options[Math.floor(rng() * options.length)]();
  recipient.pathways = own;
  return true;
}

// ---------------------------------------------------------------- feature kinds

/** Pathway efficiency at which a cell counts as living by that pathway (milestones, species). */
export const PATHWAY_ESTABLISHED = 0.25;

/** Abilities a cell has, for detecting gains and losses between parent and daughter. */
export function featureKinds(cell: Pick<Protocell, "features" | "parasiteLevel" | "adhesionSurface" | "burrow" | "pathways">): Set<string> {
  const kinds = new Set<string>();
  if ((cell.burrow ?? 0) >= BURROW_MIN) kinds.add("burrower");
  if ((cell.adhesionSurface ?? 0) >= HOLDFAST_GRIP) kinds.add("holdfast");
  if (cell.features.movement) kinds.add("movement");
  if (cell.features.movement?.rhythmicBeating?.enabled) kinds.add("rhythmicBeating");
  if (cell.features.carnivorous) kinds.add("carnivorous");
  if ((cell.parasiteLevel ?? 0) > 0) kinds.add("parasitism");
  if (cell.features.cellWall) kinds.add("cellWall");
  if (cell.features.lyticBreach) kinds.add("lyticBreach");
  const pathways = cell.pathways;
  if (pathways) {
    if (pathways[ENZYME.chemolith] >= PATHWAY_ESTABLISHED) kinds.add("chemolith");
    if (pathways[ENZYME.photo] >= PATHWAY_ESTABLISHED) kinds.add("photo");
    if (pathways[ENZYME.osmotroph] >= PATHWAY_ESTABLISHED) kinds.add("osmotroph");
  }
  return kinds;
}
