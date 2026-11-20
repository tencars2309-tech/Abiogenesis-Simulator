// Legacy gene-list genome (WP-40 to evolution v3).
//
// From WP-40 until evolution v3 a cell's heredity was an ordered list of genes
// that was "expressed" into its traits. v3 (bio/heredity.ts) went back to the
// original design, where the traits themselves are inherited and mutated. This
// module now only reads the gene list of saves written in that period
// (expressGenome), so their cells keep exactly the traits they had, and holds
// the shared constants.
//
// Gene value layouts (index: meaning):
//   body       0 baseSize, 1 buoyancy
//   membrane   16 shape radii (0.72..1.32)
//   mutator    0 per-locus mutation-rate multiplier (0.2..4)
//   receptor   0 16-bit surface identity
//   flagellum  0 attachment angle, 1 force
//   motor      0 beat interval, 1 heading drift, 2 pulse jitter, 3 tumble chance,
//              4 tumble strength, 5 rhythmic (>= 0.5 means patterned beating), 6.. pulse pattern
//   enzyme     0 pathway (see ENZYME), 1 efficiency (0..1), 2 temperature optimum (0..1), 3 cost multiplier
//   wall       0 level value (floor = level), 1 cost multiplier
//   breach     0 level value, 1 cost multiplier
//   parasite   0 level value, 1 16-bit attachment key
//   resistance 0 level value
//   adhesion   0 surface stickiness, 1 kin stickiness
//   detox      0 oxygen tolerance
//   burrow     0 digging ability
//   controller sense->act network weights

import type { AbiogenesisSettings, CellFeatures, Gene, GeneKind, Genome, MovementTrait } from "../state";
import { cloneMovementTrait, normalizeCarnivorousTrait } from "../features";
import { ENZYME, ENZYME_PATHWAY_COUNT, type HeredityLimits } from "./heredity";

export { ENZYME, ENZYME_PATHWAY_COUNT, featureKinds } from "./heredity";
export type GenomeLimits = HeredityLimits;

// Thresholds live in a dependency-free module so the renderer can share them.
export { BURROW_MIN, HOLDFAST_GRIP } from "./traitThresholds";
const BURROW_UPKEEP = 0.00012;

const MAX_GENES = 32;
const MAX_FLAGELLA = 6;
const TAU = Math.PI * 2;

// Upkeep per tick (base metabolic rate is 0.0025): genes are cheap, enzymes cost
// with the square of their efficiency, brains cost per unit of weight.
const GENE_UPKEEP = 0.000015;
const SILENCED_GENE_UPKEEP_FRACTION = 0.2;
const ENZYME_UPKEEP = 0.00035;
const CONTROLLER_WEIGHT_UPKEEP = 0.0000015;
const DETOX_UPKEEP = 0.0003;
const ADHESION_UPKEEP = 0.0001;


function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

// ---------------------------------------------------------------------------
// Reading old saves

export function normalizeGenome(input: unknown): Genome | undefined {
  if (!input || typeof input !== "object" || !Array.isArray((input as Genome).genes)) return undefined;
  const genes: Gene[] = [];
  for (const raw of (input as Genome).genes) {
    if (!raw || typeof raw !== "object" || typeof raw.k !== "string" || !Array.isArray(raw.v)) continue;
    const gene: Gene = { k: raw.k as GeneKind, v: raw.v.map((value) => finite(value, 0)) };
    if (raw.off === true) gene.off = true;
    genes.push(gene);
  }
  if (!genes.some((gene) => gene.k === "body") || !genes.some((gene) => gene.k === "membrane")) return undefined;
  return { genes: genes.slice(0, MAX_GENES) };
}

export function normalizeMembraneValues(input: unknown, count: number): number[] {
  const values = Array.isArray(input) ? input : [];
  const out: number[] = [];
  for (let index = 0; index < count; index += 1) out.push(clamp(finite(values[index], 1), 0.72, 1.32));
  return out;
}

// ---------------------------------------------------------------------------
// Expression

export type ExpressedPhenotype = {
  baseSize: number;
  buoyancy: number;
  membrane: number[];
  features: CellFeatures;
  parasiteLevel: number;
  parasiteResistance: number;
  /** Best expressed efficiency per enzyme pathway (index = ENZYME code). */
  enzymes: number[];
  /** Thermal optimum of the best enzyme per pathway (WP-42). */
  enzymeTemp: number[];
  /** O concentration tolerated without harm: base 0.15 plus the best detox gene (WP-42). */
  oxygenTolerance: number;
  /** 16-bit surface identity (first receptor gene). */
  receptor: number;
  /** 16-bit attachment key of the strongest parasite gene. */
  parasiteKey: number;
  /** Weights of the first expressed controller gene (WP-41), or null. */
  controller: number[] | null;
  /** WP-45: stickiness to kin (colonies) and to surfaces (mats), 0..1. */
  adhesionKin: number;
  adhesionSurface: number;
  /** Digging ability 0..1 (best burrow gene). */
  burrow: number;
  /** Genome-wide mutation-rate multiplier (first mutator gene). */
  mutator: number;
  geneUpkeep: number;
  sizeCostFactor: number;
};

/**
 * Turn a saved gene list (saves from WP-40 to v3) into the traits it stood for.
 * `runtimeMovement` carries the cell's movement runtime state (cooldown,
 * heading, pattern index).
 */
export function expressGenome(
  genome: Genome,
  settings: AbiogenesisSettings,
  limits: GenomeLimits,
  runtimeMovement?: MovementTrait
): ExpressedPhenotype {
  let baseSize = limits.founderSize;
  let buoyancy = 0.5;
  let membrane: number[] | null = null;
  const flagella: Array<{ angle: number; force: number }> = [];
  let motor: number[] | null = null;
  const enzymes = new Array<number>(ENZYME_PATHWAY_COUNT).fill(0);
  const enzymeTemp = new Array<number>(ENZYME_PATHWAY_COUNT).fill(0.5);
  let detox = 0;
  let engulfCost = 1;
  let wall = 0;
  let wallCost = 1;
  let breach = 0;
  let breachCost = 1;
  let parasite = 0;
  let resistance = 0;
  let receptor = -1;
  let controller: number[] | null = null;
  let adhesionKin = 0;
  let adhesionSurface = 0;
  let burrow = 0;
  let parasiteKey = 0;
  let mutator = -1;
  let upkeep = 0;

  for (const gene of genome.genes) {
    if (gene.off) {
      upkeep += GENE_UPKEEP * SILENCED_GENE_UPKEEP_FRACTION;
      continue;
    }
    upkeep += GENE_UPKEEP;
    const v = gene.v;
    switch (gene.k) {
      case "body":
        baseSize = clamp(finite(v[0], limits.founderSize), limits.minSize, limits.maxSize);
        buoyancy = clamp(finite(v[1], 0.5), 0, 1);
        break;
      case "membrane":
        membrane = normalizeMembraneValues(v, limits.membranePoints);
        break;
      case "flagellum":
        if (flagella.length < MAX_FLAGELLA) flagella.push({ angle: finite(v[0], 0), force: clamp(finite(v[1], 0.1), 0.01, 0.4) });
        break;
      case "motor":
        if (!motor) motor = v;
        break;
      case "enzyme": {
        const pathway = clamp(Math.floor(finite(v[0], 0)), 0, ENZYME_PATHWAY_COUNT - 1);
        const efficiency = clamp(finite(v[1], 0), 0, 1);
        upkeep += ENZYME_UPKEEP * efficiency * efficiency;
        if (efficiency > enzymes[pathway]) {
          enzymes[pathway] = efficiency;
          enzymeTemp[pathway] = clamp(finite(v[2], 0.5), 0, 1);
          if (pathway === ENZYME.engulf) engulfCost = clamp(finite(v[3], 1), 0.3, 2);
        }
        break;
      }
      case "wall":
        if (v[0] > wall) {
          wall = v[0];
          wallCost = clamp(finite(v[1], 1), 0.5, 2);
        }
        break;
      case "breach":
        if (v[0] > breach) {
          breach = v[0];
          breachCost = clamp(finite(v[1], 1), 0.5, 2);
        }
        break;
      case "parasite":
        if (finite(v[0], 0) > parasite) {
          parasite = finite(v[0], 0);
          parasiteKey = Math.floor(finite(v[1], 0)) & 0xffff;
        }
        break;
      case "mutator":
        if (mutator < 0) mutator = clamp(finite(v[0], 1), 0.2, 4);
        break;
      case "receptor":
        if (receptor < 0) receptor = Math.floor(finite(v[0], 0)) & 0xffff;
        break;
      case "resistance":
        resistance = Math.max(resistance, finite(v[0], 0));
        break;
      case "adhesion":
        upkeep += ADHESION_UPKEEP * (finite(v[0], 0) + finite(v[1], 0));
        adhesionSurface = Math.max(adhesionSurface, clamp(finite(v[0], 0), 0, 1));
        adhesionKin = Math.max(adhesionKin, clamp(finite(v[1], 0), 0, 1));
        break;
      case "burrow":
        upkeep += BURROW_UPKEEP * clamp(finite(v[0], 0), 0, 1);
        burrow = Math.max(burrow, clamp(finite(v[0], 0), 0, 1));
        break;
      case "detox":
        upkeep += DETOX_UPKEEP * clamp(finite(v[0], 0), 0, 1);
        detox = Math.max(detox, clamp(finite(v[0], 0), 0, 1));
        break;
      case "controller": {
        if (!controller) controller = v;
        let total = 0;
        for (const weight of v) total += Math.abs(weight);
        upkeep += CONTROLLER_WEIGHT_UPKEEP * total;
        break;
      }
      default:
        break;
    }
  }

  const features: CellFeatures = {};
  if (flagella.length > 0) {
    const m = motor ?? [190, 0.025, 0.075, 0.025, 0.8, 0];
    const rhythmic = flagella.length > 1 && finite(m[5], 0) >= 0.5;
    const pattern = rhythmic ? m.slice(6).map((value) => clamp(Math.floor(finite(value, 0)), 0, flagella.length - 1)) : [0];
    const interval = clamp(finite(m[0], 190), 40, 420);
    const draft: MovementTrait = {
      flagella,
      interval,
      cooldown: runtimeMovement ? clamp(runtimeMovement.cooldown, 0, interval) : interval * 0.5,
      mutationRate: 0.05,
      impulseFlash: 0,
      rhythmicBeating: rhythmic ? { enabled: true } : undefined,
      pulseMode: rhythmic ? "pattern" : "synchronous",
      pulsePattern: rhythmic && pattern.length > 0 ? pattern : rhythmic ? flagella.map((_, index) => index) : [0],
      patternIndex: runtimeMovement ? runtimeMovement.patternIndex : 0,
      headingOffset: runtimeMovement ? runtimeMovement.headingOffset : 0,
      headingDrift: finite(m[1], 0.025),
      pulseJitter: finite(m[2], 0.075),
      tumbleChance: finite(m[3], 0.025),
      tumbleStrength: finite(m[4], 0.8)
    };
    features.movement = cloneMovementTrait(draft);
  }

  const maxPredator = Math.max(1, Math.floor(settings.maxPredatorLevel));
  const predatorLevel = Math.floor(enzymes[ENZYME.engulf] * maxPredator);
  const carnivorous = predatorLevel >= 1;
  if (carnivorous) {
    features.carnivorous = normalizeCarnivorousTrait(
      { enabled: true, level: predatorLevel, costMultiplier: engulfCost },
      settings.predatorMinCostMultiplier,
      settings.maxPredatorLevel
    );
    const breachLevel = clamp(Math.floor(breach), 0, Math.max(0, Math.floor(settings.maxLyticBreachLevel)));
    if (breachLevel > 0) features.lyticBreach = { level: breachLevel, costMultiplier: breachCost };
  } else {
    const wallLevel = clamp(Math.floor(wall), 0, Math.max(0, Math.floor(settings.maxCellWallLevel)));
    if (wallLevel > 0) features.cellWall = { level: wallLevel, costMultiplier: wallCost };
  }

  const exponent = finite(settings.metabolicSizeExponent, 2.25);
  return {
    baseSize,
    buoyancy,
    membrane: membrane ?? normalizeMembraneValues([], limits.membranePoints),
    features,
    parasiteLevel: carnivorous ? 0 : clamp(Math.floor(parasite), 0, Math.max(0, Math.floor(settings.maxParasiteLevel))),
    parasiteResistance: clamp(Math.floor(resistance), 0, Math.max(0, Math.floor(settings.maxParasiteResistance))),
    enzymes,
    enzymeTemp,
    oxygenTolerance: 0.15 + detox,
    receptor: Math.max(0, receptor),
    parasiteKey,
    controller,
    adhesionKin,
    adhesionSurface,
    burrow,
    mutator: mutator < 0 ? 1 : mutator,
    geneUpkeep: Math.max(0, upkeep - FOUNDER_UPKEEP),
    sizeCostFactor: Math.pow(baseSize / limits.founderSize, exponent)
  };
}

/** Upkeep of the founder genome; costs are charged relative to this so founders keep the classic balance. */
const FOUNDER_UPKEEP = 5 * GENE_UPKEEP + ENZYME_UPKEEP;

/** Number of differing bits between two 16-bit keys. */
export function keyDistance(a: number, b: number): number {
  let x = (a ^ b) & 0xffff;
  let count = 0;
  while (x) {
    x &= x - 1;
    count += 1;
  }
  return count;
}
