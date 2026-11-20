// Milestones and eras (WP-48).
//
// Detects emergent "firsts" and big events from the population; it never causes
// them. Sampled every MILESTONE_SAMPLE_TICKS in a single pass over the cells, so
// it is cheap. Results live in state.milestones (saved) and feed the wallpaper's
// documentary captions and the deep-time clock's era names.

import type { AbiogenesisState, MilestoneLog, MilestoneRecord } from "./state";
import { BURROW_MIN, ENZYME, HOLDFAST_GRIP } from "./bio/genome";

export const MILESTONE_SAMPLE_TICKS = 300;
/** Deep-time scale shared with the lab clock: 1 Myr per real minute at 60 ticks/s. */
export const YEARS_PER_TICK = 1_000_000 / 3600;
export const START_YEARS_BEFORE_PRESENT = 3_500_000_000;
const SERIES_LENGTH = 64; // 64 samples x 300 ticks ~ 19,200 ticks of history

export function yearsBeforePresent(ticks: number): number {
  return Math.max(0, START_YEARS_BEFORE_PRESENT - ticks * YEARS_PER_TICK);
}

export function formatDeepTime(ticks: number): string {
  const years = yearsBeforePresent(ticks);
  if (years >= 1e9) return `${(years / 1e9).toFixed(2)} Ga`;
  if (years >= 1e6) return `${Math.round(years / 1e6)} Ma`;
  return `${Math.round(years).toLocaleString()} years ago`;
}

export function createMilestoneLog(): MilestoneLog {
  return { reached: {}, log: [], series: { population: [], predators: [], species: [] }, lastSampleTick: -1, cooldowns: {} };
}

type Sample = {
  population: number;
  swimmers: number;
  predators: number;
  walled: number;
  parasites: number;
  brains: number;
  phototrophs: number;
  chemolithotrophs: number;
  colonial: number;
  symbiotic: number;
  holdfasts: number;
  burrowers: number;
  species: number;
};

function sample(state: AbiogenesisState): Sample {
  const result: Sample = {
    population: state.protocells.length,
    swimmers: 0,
    predators: 0,
    walled: 0,
    parasites: 0,
    brains: 0,
    phototrophs: 0,
    chemolithotrophs: 0,
    colonial: 0,
    symbiotic: 0,
    holdfasts: 0,
    burrowers: 0,
    species: 0
  };
  const species = new Set<string>();
  for (const cell of state.protocells) {
    species.add(cell.speciesId);
    if (cell.features.movement) result.swimmers += 1;
    if (cell.features.carnivorous) result.predators += 1;
    if (cell.features.cellWall) result.walled += 1;
    if (cell.parasiteLevel > 0) result.parasites += 1;
    if (cell.controller) result.brains += 1;
    if ((cell.adhesionSurface ?? 0) >= HOLDFAST_GRIP) result.holdfasts += 1;
    if ((cell.burrow ?? 0) >= BURROW_MIN) result.burrowers += 1;
    if ((cell as { colonyId?: number }).colonyId !== undefined) result.colonial += 1;
    if (((cell as { symbionts?: unknown[] }).symbionts?.length ?? 0) > 0) result.symbiotic += 1;
    let best = 0;
    let guild = ENZYME.graze as number;
    const pathways = cell.pathways ?? [1, 0, 0, 0, 0];
    for (let pathway = 0; pathway < pathways.length; pathway += 1) {
      if (pathways[pathway] > best) {
        best = pathways[pathway];
        guild = pathway;
      }
    }
    if (guild === ENZYME.photo && best >= 0.25) result.phototrophs += 1;
    if (guild === ENZYME.chemolith && best >= 0.25) result.chemolithotrophs += 1;
  }
  result.species = species.size;
  return result;
}

function push(series: number[], value: number): void {
  series.push(value);
  if (series.length > SERIES_LENGTH) series.shift();
}

/** Counts swings where the series rises >= 1.6x off a trough and then falls back below 1/1.6 of that peak. */
function oscillations(series: number[], floor: number): number {
  let swings = 0;
  let trough = Infinity;
  let peak = -Infinity;
  let rising = true;
  for (const raw of series) {
    const value = Math.max(floor, raw);
    if (rising) {
      trough = Math.min(trough, value);
      if (value >= trough * 1.6) {
        rising = false;
        peak = value;
      }
    } else {
      peak = Math.max(peak, value);
      if (value <= peak / 1.6) {
        swings += 1;
        rising = true;
        trough = value;
      }
    }
  }
  return swings;
}

/** Call every tick (cheap: does work only every MILESTONE_SAMPLE_TICKS). Returns milestones reached this call. */
export function updateMilestones(state: AbiogenesisState, env?: { meanOxygen: () => number }): MilestoneRecord[] {
  const log = (state.milestones ??= createMilestoneLog());
  const tick = Math.floor(state.elapsedTicks);
  if (log.lastSampleTick >= 0 && tick - log.lastSampleTick < MILESTONE_SAMPLE_TICKS) return [];
  log.lastSampleTick = tick;

  const s = sample(state);
  push(log.series.population, s.population);
  push(log.series.predators, s.predators);
  push(log.series.species, s.species);

  const reached: MilestoneRecord[] = [];
  const once = (id: string, condition: boolean, title: string, detail: string): void => {
    if (!condition || log.reached[id] !== undefined) return;
    log.reached[id] = tick;
    const record: MilestoneRecord = { id, tick, title, detail, when: formatDeepTime(tick) };
    log.log.push(record);
    reached.push(record);
  };
  const repeatable = (id: string, condition: boolean, cooldownTicks: number, title: string, detail: string): void => {
    if (!condition) return;
    const last = log.cooldowns[id] ?? -Infinity;
    if (tick - last < cooldownTicks) return;
    log.cooldowns[id] = tick;
    log.reached[id] ??= tick;
    const record: MilestoneRecord = { id: `${id}@${tick}`, tick, title, detail, when: formatDeepTime(tick) };
    log.log.push(record);
    if (log.log.length > 200) log.log.splice(0, log.log.length - 200);
    reached.push(record);
  };

  const fraction = (count: number): number => (s.population ? count / s.population : 0);

  once("first_swimmers", s.swimmers >= 5 && fraction(s.swimmers) >= 0.03, "First swimmers", "Flagella have spread through a lineage.");
  once("first_predators", s.predators >= 3, "First predators", "Some cells now live by engulfing others.");
  once("first_armour", s.walled >= 5 && fraction(s.walled) >= 0.03, "Armour", "Cell walls have evolved in response to predation.");
  once("first_brains", s.brains >= 5 && fraction(s.brains) >= 0.03, "First behaviour", "Some cells now steer by what they sense.");
  once("first_parasites", s.parasites >= 5, "Parasites", "A lineage has begun to siphon energy from its neighbours.");
  once("chemolithotrophs", fraction(s.chemolithotrophs) >= 0.05, "Chemosynthesis", "Cells now harvest energy where vent chemistry meets oxidant.");
  once("phototrophs", fraction(s.phototrophs) >= 0.05, "Light harvesting", "A lineage has begun to live on sunlight near the surface.");
  once("first_holdfasts", s.holdfasts >= 5 && fraction(s.holdfasts) >= 0.03, "Holdfasts", "A lineage can now cling to rock instead of drifting.");
  once("first_burrowers", s.burrowers >= 5 && fraction(s.burrowers) >= 0.03, "Burrowers", "A lineage has begun to dig into the sediment.");
  once("first_colonies", s.colonial >= 8, "First colonies", "Daughter cells are staying together.");
  once("first_symbionts", s.symbiotic >= 1, "Endosymbiosis", "A cell has kept another alive inside it.");
  const oxygen = env ? env.meanOxygen() : 0;
  once("oxygen_rising", oxygen >= 0.25, "Oxygen rising", "Oxygen from phototrophs is building up in the water.");

  const predators = log.series.predators;
  once(
    "predator_prey_cycle",
    predators.length >= 24 && oscillations(predators.slice(-32), 3) >= 2,
    "Predator–prey cycles",
    "Predator and prey numbers now rise and fall in turn."
  );
  repeatable("parasite_epidemic", fraction(s.parasites) >= 0.25 && s.population >= 100, 12_000, "Epidemic", "Parasites are sweeping through the population.");

  const population = log.series.population;
  const recentMax = Math.max(...population.slice(-20));
  repeatable(
    "mass_extinction",
    population.length >= 4 && recentMax >= 200 && s.population <= recentMax * 0.5,
    15_000,
    "Mass extinction",
    `The population fell from ${recentMax.toLocaleString()} to ${s.population.toLocaleString()}.`
  );
  const species = log.series.species;
  const speciesMin = Math.min(...species.slice(-20));
  repeatable(
    "adaptive_radiation",
    species.length >= 4 && s.species >= speciesMin + 12 && s.species >= speciesMin * 1.6,
    15_000,
    "Adaptive radiation",
    `Living species rose from ${speciesMin} to ${s.species}.`
  );
  return reached;
}

/** Era name for the deep-time clock, from the milestones this world has actually reached. */
export function currentEra(log: MilestoneLog | undefined): string {
  const reached = log?.reached ?? {};
  if (reached.first_symbionts !== undefined) return "Age of symbiosis";
  if (reached.oxygen_rising !== undefined) return "Oxygen age";
  if (reached.first_colonies !== undefined) return "Age of colonies";
  if (reached.phototrophs !== undefined) return "Age of light";
  if (reached.predator_prey_cycle !== undefined || reached.first_predators !== undefined) return "Age of predators";
  if (reached.first_swimmers !== undefined) return "Age of swimmers";
  return "Age of the first cells";
}
