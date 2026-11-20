import { CONTROLLER_HIDDEN, CONTROLLER_INPUTS, SENSE } from "./bio/controller";
import type { AbiogenesisState, ProtocellDeathCause } from "./state";

/** Mean and population variance of one per-cell quantity (both 0 for an empty population). */
export type MeanVariance = { mean: number; variance: number };

/**
 * A pure, JSON-friendly summary of an AbiogenesisState for evolution analysis.
 * Used by the headless harness (scripts/evolve.mjs) and reusable by the
 * wallpaper. All counts are cumulative since the world was created unless the
 * name says otherwise.
 */
export type EvolutionMetrics = {
  tick: number;
  population: number;
  /** Distinct species ids among living cells. */
  speciesAlive: number;
  /** Species records flagged extinct by the taxonomy pass. */
  speciesExtinct: number;
  /** All species records ever created that are still archived. */
  speciesTotal: number;
  /** Daughter cells produced (2 per division). */
  births: number;
  /** Cell divisions (= births / 2); each retires one parent and adds two daughters. */
  divisions: number;
  deaths: number;
  deathsByCause: Partial<Record<ProtocellDeathCause, number>>;
  /** deaths not covered by deathsByCause (non-zero only for worlds loaded from older saves). */
  deathsUnattributed: number;
  baseSize: MeanVariance;
  buoyancy: MeanVariance;
  /** Flagella per cell; cells without movement count as 0. */
  flagellaCount: MeanVariance;
  /** Fraction of cells with any flagella. */
  movementFraction: number;
  carnivoryFraction: number;
  /** Cell-wall level per cell (0 when absent). */
  wallLevel: MeanVariance;
  wallFraction: number;
  /** Lytic-breach level per cell (0 when absent). */
  breachLevel: MeanVariance;
  parasiteLevel: MeanVariance;
  parasiteFraction: number;
  parasiteResistance: MeanVariance;
  energy: MeanVariance;
  generationMax: number;
  generationMedian: number;
  foodParticles: number;
  foodClouds: number;
  depositsTotal: number;
  chemicalHazeEnergy: number;
  predationEvents: number;
  evolutionaryJumpEvents: number;
  /** WP-40 genome statistics. */
  genomeLength: MeanVariance;
  /** Mean genes per cell, by gene kind. */
  genesPerCellByKind: Record<string, number>;
  /** Mean best efficiency per enzyme pathway (index = ENZYME code: graze, chemolith, photo, engulf, osmotroph). */
  enzymeEfficiencyMean: number[];
  /** Fraction of cells whose best expressed enzyme is each pathway (diet guild). */
  guildFractions: number[];
  /** Mean mutator multiplier (evolved mutation rate). */
  mutatorMean: number;
  /** WP-41: fraction of cells with an expressed controller. */
  controllerFraction: number;
  /** WP-41: mean |weight| from the food-gradient input into the hidden layer, among controller cells (chemotaxis wiring). */
  foodGradientWiring: number;
};

class Accumulator {
  private n = 0;
  private mean = 0;
  private m2 = 0;

  add(value: number): void {
    // Welford's online algorithm: numerically stable for long runs.
    this.n += 1;
    const delta = value - this.mean;
    this.mean += delta / this.n;
    this.m2 += delta * (value - this.mean);
  }

  result(): MeanVariance {
    return this.n === 0 ? { mean: 0, variance: 0 } : { mean: this.mean, variance: this.m2 / this.n };
  }
}

function sumValues(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

export function computeEvolutionMetrics(state: AbiogenesisState): EvolutionMetrics {
  const cells = state.protocells;
  const population = cells.length;

  const baseSize = new Accumulator();
  const buoyancy = new Accumulator();
  const flagella = new Accumulator();
  const wall = new Accumulator();
  const breach = new Accumulator();
  const parasite = new Accumulator();
  const resistance = new Accumulator();
  const energy = new Accumulator();
  const generations: number[] = new Array(population);
  const liveSpecies = new Set<string>();
  let movers = 0;
  let carnivores = 0;
  let walled = 0;
  let parasites = 0;
  const genomeLength = new Accumulator();
  const geneKindTotals: Record<string, number> = {};
  const enzymeTotals = [0, 0, 0, 0, 0];
  const guildCounts = [0, 0, 0, 0, 0];
  let mutatorTotal = 0;
  let controllers = 0;
  let gradientWiringTotal = 0;

  for (let index = 0; index < population; index += 1) {
    const cell = cells[index];
    // Evolution v3: "genome length" is the number of abilities a cell carries, and
    // "gene kinds" the share of cells carrying each (traits are the heredity now).
    const best = (cell.pathways ?? [1, 0, 0, 0, 0]).slice(0, 5);
    const abilities: string[] = [];
    for (let pathway = 0; pathway < 5; pathway += 1) if (best[pathway] > 0) abilities.push(`enzyme${pathway}`);
    if (cell.features.movement) abilities.push("flagellum");
    if (cell.features.cellWall) abilities.push("wall");
    if (cell.features.lyticBreach) abilities.push("breach");
    if (cell.parasiteLevel > 0) abilities.push("parasite");
    if (cell.parasiteResistance > 0) abilities.push("resistance");
    if ((cell.adhesionSurface ?? 0) > 0 || (cell.adhesionKin ?? 0) > 0) abilities.push("adhesion");
    if ((cell.burrow ?? 0) > 0) abilities.push("burrow");
    if ((cell.detox ?? 0) > 0) abilities.push("detox");
    if (cell.controller) abilities.push("controller");
    genomeLength.add(abilities.length);
    for (const kind of abilities) geneKindTotals[kind] = (geneKindTotals[kind] ?? 0) + 1;
    mutatorTotal += cell.mutator ?? 1;
    if (cell.controller) {
      controllers += 1;
      let wiring = 0;
      for (let hidden = 0; hidden < CONTROLLER_HIDDEN; hidden += 1) {
        wiring += Math.abs(cell.controller[hidden * (CONTROLLER_INPUTS + 1) + SENSE.foodGradient] ?? 0);
      }
      gradientWiringTotal += wiring / CONTROLLER_HIDDEN;
    }
    let guild = 0;
    for (let pathway = 0; pathway < 5; pathway += 1) {
      enzymeTotals[pathway] += best[pathway];
      if (best[pathway] > best[guild]) guild = pathway;
    }
    guildCounts[guild] += 1;
    const flagellaCount = cell.features.movement?.flagella.length ?? 0;
    const wallLevel = cell.features.cellWall?.level ?? 0;
    baseSize.add(cell.baseSize);
    buoyancy.add(cell.buoyancy);
    flagella.add(flagellaCount);
    wall.add(wallLevel);
    breach.add(cell.features.lyticBreach?.level ?? 0);
    parasite.add(cell.parasiteLevel);
    resistance.add(cell.parasiteResistance);
    energy.add(cell.energy);
    generations[index] = cell.generation;
    liveSpecies.add(cell.speciesId);
    if (flagellaCount > 0) movers += 1;
    if (cell.features.carnivorous) carnivores += 1;
    if (wallLevel > 0) walled += 1;
    if (cell.parasiteLevel > 0) parasites += 1;
  }

  generations.sort((a, b) => a - b);
  const generationMedian =
    population === 0
      ? 0
      : population % 2 === 1
        ? generations[(population - 1) / 2]
        : (generations[population / 2 - 1] + generations[population / 2]) / 2;

  let speciesExtinct = 0;
  let speciesTotal = 0;
  for (const species of Object.values(state.species)) {
    speciesTotal += 1;
    if (species.extinct) speciesExtinct += 1;
  }

  const deathsByCause = { ...(state.deathsByCause ?? {}) };
  const attributed = sumValues(Object.values(deathsByCause) as number[]);
  const fraction = (count: number): number => (population ? count / population : 0);
  let depositsTotal = 0;
  for (const deposit of state.depositCells) depositsTotal += deposit.amount;

  return {
    tick: state.elapsedTicks,
    population,
    speciesAlive: liveSpecies.size,
    speciesExtinct,
    speciesTotal,
    births: state.counters.births,
    divisions: Math.floor(state.counters.births / 2),
    deaths: state.counters.deaths,
    deathsByCause,
    deathsUnattributed: Math.max(0, state.counters.deaths - attributed),
    baseSize: baseSize.result(),
    buoyancy: buoyancy.result(),
    flagellaCount: flagella.result(),
    movementFraction: fraction(movers),
    carnivoryFraction: fraction(carnivores),
    wallLevel: wall.result(),
    wallFraction: fraction(walled),
    breachLevel: breach.result(),
    parasiteLevel: parasite.result(),
    parasiteFraction: fraction(parasites),
    parasiteResistance: resistance.result(),
    energy: energy.result(),
    generationMax: population ? generations[population - 1] : 0,
    generationMedian,
    foodParticles: state.chemicalParticles.length,
    foodClouds: state.foodClouds.length,
    depositsTotal,
    chemicalHazeEnergy: sumValues(state.chemicalHaze.energy),
    predationEvents: state.counters.predationEvents,
    evolutionaryJumpEvents: state.counters.evolutionaryJumpEvents,
    genomeLength: genomeLength.result(),
    genesPerCellByKind: Object.fromEntries(
      Object.entries(geneKindTotals).map(([kind, total]) => [kind, population ? total / population : 0])
    ),
    enzymeEfficiencyMean: enzymeTotals.map((total) => (population ? total / population : 0)),
    guildFractions: guildCounts.map((count) => fraction(count)),
    mutatorMean: population ? mutatorTotal / population : 0,
    controllerFraction: fraction(controllers),
    foodGradientWiring: controllers ? gradientWiringTotal / controllers : 0
  };
}
