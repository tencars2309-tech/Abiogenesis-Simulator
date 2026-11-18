// Genome core (WP-40).
//
// A cell's heritable information is an ordered list of genes. Its physical
// fields (baseSize, buoyancy, membrane, features, parasite levels) are the
// *expressed phenotype*, rebuilt from the genome at birth. Evolution happens only
// through mutation operators on genes:
//
//   point mutation   small changes to a gene's values
//   duplication      copy a gene; the spare copy is free to diverge (main source of novelty)
//   deletion         lose a non-essential gene (so movement, armour, etc. can be lost)
//   silencing        switch a gene off/on (cheap raw material, like a pseudogene)
//   pathway switch   a duplicated enzyme can change which reaction it catalyses
//   de novo          very rarely a weak new gene appears from nothing
//
// Nothing here decides *which* traits win; costs and the environment do.
//
// Gene value layouts (index: meaning):
//   body       0 baseSize, 1 buoyancy
//   membrane   16 shape radii (0.72..1.32)
//   mutator    0 per-locus mutation-rate multiplier (0.2..4)
//   receptor   0 16-bit surface identity (parasite matching, kin recognition; WP-43)
//   flagellum  0 attachment angle, 1 force
//   motor      0 beat interval, 1 heading drift, 2 pulse jitter, 3 tumble chance,
//              4 tumble strength, 5 rhythmic (>= 0.5 means patterned beating), 6.. pulse pattern
//   enzyme     0 pathway (see ENZYME), 1 efficiency (0..1), 2 temperature optimum (0..1), 3 cost multiplier
//   wall       0 level value (floor = level), 1 cost multiplier
//   breach     0 level value, 1 cost multiplier
//   parasite   0 level value, 1 16-bit attachment key (infects hosts whose receptor is within a few bits; WP-43)
//   resistance 0 level value
//   adhesion   0 surface stickiness, 1 kin stickiness (WP-45)
//   detox      0 oxygen tolerance (WP-42)
//   controller sense->act network weights (WP-41)

import type { AbiogenesisSettings, CellFeatures, Gene, GeneKind, Genome, MovementTrait, Protocell } from "../state";
import { cloneMovementTrait, normalizeCarnivorousTrait } from "../features";
import { createDeNovoControllerWeights } from "./controller";

export const ENZYME = {
  /** Grazing on food particles, clouds, haze and deposits (the founders' way of eating). */
  graze: 0,
  /** Reductant + oxidant at the redox interface (WP-42). */
  chemolith: 1,
  /** Light harvesting near the top; releases oxygen (WP-42). */
  photo: 2,
  /** Engulfing other cells (predation). */
  engulf: 3,
  /** Dissolved organic carbon uptake (WP-42). */
  osmotroph: 4
} as const;
export const ENZYME_PATHWAY_COUNT = 5;

export type GenomeLimits = {
  founderSize: number;
  minSize: number;
  maxSize: number;
  membranePoints: number;
};

const ESSENTIAL: ReadonlySet<GeneKind> = new Set<GeneKind>(["body", "membrane", "mutator", "receptor"]);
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

// Mutation probabilities per division (scaled by the cell's mutator gene and
// settings.baseMutationRate / 0.18 so the lab's mutation slider still works).
const POINT_MUTATION_PER_GENE = 0.12;
const DUPLICATION_RATE = 0.012;
const DELETION_RATE = 0.012;
const SILENCING_RATE = 0.004;
const DE_NOVO_RATE = 0.0025;
const PATHWAY_SWITCH_RATE = 0.06;

type Rng = () => number;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function gaussian(rng: Rng): number {
  // Box-Muller; two draws.
  const u = Math.max(1e-12, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

// ---------------------------------------------------------------------------
// Founders and legacy migration

export function createFounderGenome(limits: GenomeLimits, membrane: number[], rng: Rng): Genome {
  return {
    genes: [
      // Founders differ in buoyancy, so some lineages start in the water column.
      { k: "body", v: [limits.founderSize, 0.35 + rng() * 0.35] },
      { k: "membrane", v: normalizeMembraneValues(membrane, limits.membranePoints) },
      { k: "mutator", v: [1] },
      { k: "receptor", v: [Math.floor(rng() * 65536)] },
      { k: "enzyme", v: [ENZYME.graze, 1, 0.5, 1] }
    ]
  };
}

/**
 * Build a genome that expresses to (approximately) the cell's current phenotype.
 * Used for saves from before WP-40 and after lab commands edit a cell directly.
 */
export function genomeFromPhenotype(cell: Protocell, settings: AbiogenesisSettings, limits: GenomeLimits, previous?: Genome): Genome {
  const keep = (previous?.genes ?? []).filter(
    (gene) =>
      gene.k === "receptor" ||
      gene.k === "mutator" ||
      gene.k === "adhesion" ||
      gene.k === "detox" ||
      gene.k === "controller" ||
      (gene.k === "enzyme" && gene.v[0] !== ENZYME.engulf) ||
      gene.off === true
  );
  const genes: Gene[] = [
    { k: "body", v: [clamp(finite(cell.baseSize, limits.founderSize), limits.minSize, limits.maxSize), clamp(finite(cell.buoyancy, 0.5), 0, 1)] },
    { k: "membrane", v: normalizeMembraneValues(cell.membrane, limits.membranePoints) }
  ];
  if (!keep.some((gene) => gene.k === "mutator")) genes.push({ k: "mutator", v: [1] });
  if (!keep.some((gene) => gene.k === "receptor")) genes.push({ k: "receptor", v: [(Math.abs(Math.floor(finite(cell.lineageId, 0))) * 2654435761) % 65536] });
  if (!keep.some((gene) => gene.k === "enzyme" && gene.v[0] === ENZYME.graze && !gene.off)) {
    genes.push({ k: "enzyme", v: [ENZYME.graze, 1, 0.5, 1] });
  }
  genes.push(...keep.map(cloneGene));

  const movement = cell.features.movement;
  if (movement && movement.flagella.length > 0) {
    for (const flagellum of movement.flagella.slice(0, MAX_FLAGELLA)) {
      genes.push({ k: "flagellum", v: [finite(flagellum.angle, 0), finite(flagellum.force, 0.1)] });
    }
    const rhythmic = movement.rhythmicBeating?.enabled ? 1 : 0;
    genes.push({
      k: "motor",
      v: [
        finite(movement.interval, 190),
        finite(movement.headingDrift, 0.025),
        finite(movement.pulseJitter, 0.075),
        finite(movement.tumbleChance, 0.025),
        finite(movement.tumbleStrength, 0.8),
        rhythmic,
        ...(rhythmic ? movement.pulsePattern : [])
      ]
    });
  }

  const maxPredator = Math.max(1, Math.floor(settings.maxPredatorLevel));
  if (cell.features.carnivorous) {
    const trait = normalizeCarnivorousTrait(cell.features.carnivorous, settings.predatorMinCostMultiplier, settings.maxPredatorLevel);
    genes.push({ k: "enzyme", v: [ENZYME.engulf, clamp((trait.level + 0.5) / maxPredator, 0, 1), 0.5, trait.costMultiplier] });
  }
  if (cell.features.cellWall) genes.push({ k: "wall", v: [cell.features.cellWall.level + 0.5, cell.features.cellWall.costMultiplier] });
  if (cell.features.lyticBreach) genes.push({ k: "breach", v: [cell.features.lyticBreach.level + 0.5, cell.features.lyticBreach.costMultiplier] });
  if ((cell.parasiteLevel ?? 0) > 0) genes.push({ k: "parasite", v: [cell.parasiteLevel + 0.5, cell.parasiteKey ?? ((Math.abs(Math.floor(finite(cell.lineageId, 0))) * 40503) ^ 0x9e37) & 0xffff] });
  if ((cell.parasiteResistance ?? 0) > 0) genes.push({ k: "resistance", v: [cell.parasiteResistance + 0.5] });
  return { genes: genes.slice(0, MAX_GENES) };
}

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

export function cloneGenome(genome: Genome): Genome {
  return { genes: genome.genes.map(cloneGene) };
}

function cloneGene(gene: Gene): Gene {
  const copy: Gene = { k: gene.k, v: gene.v.slice() };
  if (gene.off) copy.off = true;
  return copy;
}

// ---------------------------------------------------------------------------
// Mutation

export type MutationReport = {
  duplications: number;
  deletions: number;
  silencings: number;
  deNovo: number;
  pathwaySwitches: number;
};

/** Returns a mutated copy of the parent genome; the parent is untouched. */
export function mutateGenome(parent: Genome, settings: AbiogenesisSettings, limits: GenomeLimits, rng: Rng): { genome: Genome; report: MutationReport } {
  const genome = cloneGenome(parent);
  const report: MutationReport = { duplications: 0, deletions: 0, silencings: 0, deNovo: 0, pathwaySwitches: 0 };
  const mutator = genome.genes.find((gene) => gene.k === "mutator");
  const rateScale = clamp(finite(mutator?.v[0], 1), 0.2, 4) * clamp(settings.baseMutationRate / 0.18, 0, 10);

  for (const gene of genome.genes) {
    if (rng() < POINT_MUTATION_PER_GENE * rateScale) {
      if (pointMutate(gene, limits, rng)) report.pathwaySwitches += 1;
    }
  }

  if (genome.genes.length < MAX_GENES && rng() < DUPLICATION_RATE * rateScale) {
    const source = genome.genes[Math.floor(rng() * genome.genes.length)];
    if (!ESSENTIAL.has(source.k)) {
      const copy = cloneGene(source);
      // A fresh duplicate is free of constraint; nudge it so the copies can diverge.
      pointMutate(copy, limits, rng);
      genome.genes.push(copy);
      report.duplications += 1;
    }
  }

  if (rng() < DELETION_RATE * rateScale) {
    const candidates = genome.genes.map((gene, index) => ({ gene, index })).filter(({ gene }) => !ESSENTIAL.has(gene.k));
    if (candidates.length > 0) {
      const { index } = candidates[Math.floor(rng() * candidates.length)];
      genome.genes.splice(index, 1);
      report.deletions += 1;
    }
  }

  if (rng() < SILENCING_RATE * rateScale) {
    const candidates = genome.genes.filter((gene) => !ESSENTIAL.has(gene.k));
    if (candidates.length > 0) {
      const gene = candidates[Math.floor(rng() * candidates.length)];
      if (gene.off) delete gene.off;
      else gene.off = true;
      report.silencings += 1;
    }
  }

  if (genome.genes.length < MAX_GENES && rng() < DE_NOVO_RATE * rateScale) {
    genome.genes.push(deNovoGene(rng));
    report.deNovo += 1;
  }

  return { genome, report };
}

/** Returns true when an enzyme switched pathway. */
function pointMutate(gene: Gene, limits: GenomeLimits, rng: Rng): boolean {
  const v = gene.v;
  switch (gene.k) {
    case "body":
      v[0] = clamp(v[0] * (1 + gaussian(rng) * 0.06), limits.minSize, limits.maxSize);
      v[1] = clamp(v[1] + gaussian(rng) * 0.03, 0, 1);
      return false;
    case "membrane":
      mutateMembraneValues(v, rng);
      return false;
    case "mutator":
      v[0] = clamp(v[0] * Math.exp(gaussian(rng) * 0.15), 0.2, 4);
      return false;
    case "receptor":
      v[0] = (Math.floor(v[0]) ^ (1 << Math.floor(rng() * 16))) & 0xffff;
      return false;
    case "flagellum":
      v[0] = (v[0] + gaussian(rng) * 0.35 + TAU) % TAU;
      v[1] = clamp(v[1] + gaussian(rng) * 0.02, 0.01, 0.4);
      return false;
    case "motor":
      v[0] = clamp(v[0] * Math.exp(gaussian(rng) * 0.12), 40, 420);
      v[1] = clamp(v[1] + gaussian(rng) * 0.006, 0, 0.08);
      v[2] = clamp(v[2] + gaussian(rng) * 0.02, 0, 0.35);
      v[3] = clamp(v[3] + gaussian(rng) * 0.006, 0, 0.12);
      v[4] = clamp(v[4] + gaussian(rng) * 0.1, 0.2, 1.8);
      if (rng() < 0.05) v[5] = v[5] >= 0.5 ? 0 : 1;
      if (v.length > 6 && rng() < 0.3) {
        const index = 6 + Math.floor(rng() * (v.length - 6));
        v[index] = Math.floor(rng() * MAX_FLAGELLA);
      } else if (v[5] >= 0.5 && v.length < 6 + 20 && rng() < 0.2) {
        v.push(Math.floor(rng() * MAX_FLAGELLA));
      }
      return false;
    case "enzyme": {
      v[1] = clamp(v[1] + gaussian(rng) * 0.05, 0, 1);
      v[2] = clamp(v[2] + gaussian(rng) * 0.04, 0, 1);
      v[3] = clamp(finite(v[3], 1) + gaussian(rng) * 0.04, 0.3, 2);
      if (rng() < PATHWAY_SWITCH_RATE) {
        v[0] = Math.floor(rng() * ENZYME_PATHWAY_COUNT);
        // A repurposed enzyme starts out poor at its new job.
        v[1] = Math.min(v[1], 0.15 + rng() * 0.1);
        return true;
      }
      return false;
    }
    case "wall":
    case "breach":
      v[0] = clamp(v[0] + gaussian(rng) * 0.35, 0, 6);
      v[1] = clamp(finite(v[1], 1) + gaussian(rng) * 0.04, 0.5, 2);
      return false;
    case "parasite":
      v[0] = clamp(v[0] + gaussian(rng) * 0.35, 0, 6);
      if (rng() < 0.5) v[1] = (Math.floor(finite(v[1], 0)) ^ (1 << Math.floor(rng() * 16))) & 0xffff;
      return false;
    case "resistance":
      v[0] = clamp(v[0] + gaussian(rng) * 0.35, 0, 6);
      return false;
    case "adhesion":
      v[0] = clamp(v[0] + gaussian(rng) * 0.08, 0, 1);
      v[1] = clamp(finite(v[1], 0) + gaussian(rng) * 0.08, 0, 1);
      return false;
    case "detox":
      v[0] = clamp(v[0] + gaussian(rng) * 0.05, 0, 1);
      return false;
    case "controller":
      for (let index = 0; index < v.length; index += 1) {
        if (rng() < 0.15) v[index] = clamp(v[index] + gaussian(rng) * 0.25, -4, 4);
      }
      return false;
  }
  return false;
}

function deNovoGene(rng: Rng): Gene {
  // Weak versions only: a new gene must earn its keep before selection improves it.
  const roll = rng();
  if (roll < 0.34) return { k: "flagellum", v: [rng() * TAU, 0.04 + rng() * 0.05] };
  if (roll < 0.56) return { k: "enzyme", v: [Math.floor(rng() * ENZYME_PATHWAY_COUNT), 0.08 + rng() * 0.12, rng(), 1] };
  if (roll < 0.7) return { k: "wall", v: [0.6 + rng() * 0.6, 1] };
  if (roll < 0.8) return { k: "resistance", v: [0.6 + rng() * 0.6] };
  if (roll < 0.86) return { k: "parasite", v: [0.6 + rng() * 0.6, Math.floor(rng() * 65536)] };
  if (roll < 0.91) return { k: "adhesion", v: [rng() * 0.2, rng() * 0.2] };
  if (roll < 0.95) return { k: "detox", v: [rng() * 0.2] };
  return { k: "controller", v: createDeNovoControllerWeights(rng) };
}

export function normalizeMembraneValues(input: unknown, count: number): number[] {
  const values = Array.isArray(input) ? input : [];
  const out: number[] = [];
  for (let index = 0; index < count; index += 1) out.push(clamp(finite(values[index], 1), 0.72, 1.32));
  return out;
}

function mutateMembraneValues(values: number[], rng: Rng): void {
  // Same shape operator the sim used before WP-40, now gated by mutation instead of every birth.
  const changes = 1 + Math.floor(rng() * 3);
  for (let change = 0; change < changes; change += 1) {
    const index = Math.floor(rng() * values.length);
    const amount = 0.03 + rng() * 0.05;
    const direction = rng() < 0.5 ? -1 : 1;
    values[index] = clamp(values[index] + direction * amount, 0.72, 1.32);
    const left = (index - 1 + values.length) % values.length;
    const right = (index + 1) % values.length;
    const neighbor = amount * (0.18 + rng() * 0.24);
    values[left] = clamp(values[left] + direction * neighbor, 0.72, 1.32);
    values[right] = clamp(values[right] + direction * neighbor, 0.72, 1.32);
  }
  if (rng() < 0.22) {
    const index = Math.floor(rng() * values.length);
    values[index] = clamp(values[index] + (1 - values[index]) * 0.18, 0.72, 1.32);
  }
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
  geneUpkeep: number;
  sizeCostFactor: number;
};

/**
 * Turn a genome into a phenotype. `runtimeMovement` carries a parent's movement
 * runtime state (cooldown, heading, pattern index) into the daughter.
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
  let parasiteKey = 0;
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
    geneUpkeep: Math.max(0, upkeep - FOUNDER_UPKEEP),
    sizeCostFactor: Math.pow(baseSize / limits.founderSize, exponent)
  };
}

/** Upkeep of the founder genome; costs are charged relative to this so founders keep the classic balance. */
const FOUNDER_UPKEEP = 5 * GENE_UPKEEP + ENZYME_UPKEEP;

/** Features a phenotype has, for detecting gains and losses between parent and daughter. */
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

/** Copy one random non-essential gene from a donor into a recipient genome (horizontal transfer). */
export function transferGene(recipient: Genome, donor: Genome, rng: Rng): boolean {
  if (recipient.genes.length >= MAX_GENES) return false;
  const candidates = donor.genes.filter((gene) => !ESSENTIAL.has(gene.k));
  if (candidates.length === 0) return false;
  recipient.genes.push(cloneGene(candidates[Math.floor(rng() * candidates.length)]));
  return true;
}

export function featureKinds(cell: Pick<Protocell, "features" | "parasiteLevel">): Set<string> {
  const kinds = new Set<string>();
  if (cell.features.movement) kinds.add("movement");
  if (cell.features.movement?.rhythmicBeating?.enabled) kinds.add("rhythmicBeating");
  if (cell.features.carnivorous) kinds.add("carnivorous");
  if ((cell.parasiteLevel ?? 0) > 0) kinds.add("parasitism");
  if (cell.features.cellWall) kinds.add("cellWall");
  if (cell.features.lyticBreach) kinds.add("lyticBreach");
  return kinds;
}

export function genomeSummary(genome: Genome | undefined): { length: number; expressed: number; byKind: Record<string, number> } {
  const byKind: Record<string, number> = {};
  let expressed = 0;
  for (const gene of genome?.genes ?? []) {
    byKind[gene.k] = (byKind[gene.k] ?? 0) + 1;
    if (!gene.off) expressed += 1;
  }
  return { length: genome?.genes.length ?? 0, expressed, byKind };
}
