import type {
  AbiogenesisSettings,
  CellFeatureKind,
  CarnivorousTrait,
  Flagellum,
  MovementTrait,
  Protocell
} from "./state";
import { random } from "../runtime/rng";

const TAU = Math.PI * 2;
const FLAGELLUM_FORCE_STEP = 0.02;
const MIN_FLAGELLUM_FORCE = 0.01;
const MAX_FLAGELLUM_FORCE = 0.4;
const MAX_FLAGELLA = 6;
const MAX_PULSE_PATTERN_LENGTH = 20;
const MIN_HEADING_DRIFT = 0;
const MAX_HEADING_DRIFT = 0.08;
const MIN_PULSE_JITTER = 0;
const MAX_PULSE_JITTER = 0.35;
const MIN_TUMBLE_CHANCE = 0;
const MAX_TUMBLE_CHANCE = 0.12;
const MIN_TUMBLE_STRENGTH = 0.2;
const MAX_TUMBLE_STRENGTH = 1.8;

type DefenseTraitDefaults = Pick<AbiogenesisSettings, "maxPredatorLevel" | "predatorMinCostMultiplier" | "maxCellWallLevel" | "maxLyticBreachLevel">;

const DEFAULT_DEFENSE_MUTATION_SETTINGS: DefenseTraitDefaults = {
  maxPredatorLevel: 5,
  predatorMinCostMultiplier: 0.3,
  maxCellWallLevel: 5,
  maxLyticBreachLevel: 5
};

export type FeatureJumpResult = {
  feature: CellFeatureKind;
  gained: boolean;
};

export type MovementImpulseResult = {
  applied: boolean;
  fx: number;
  fy: number;
  energyCost: number;
};

export function ensureBodyOrientation(cell: Protocell, fallbackAngle?: number): void {
  if (!Number.isFinite(cell.orientation)) {
    const movementHeading = cell.features.movement?.headingOffset;
    // Only draw a random heading when one is actually needed (WP-14 follow-up).
    cell.orientation = wrapAngle(
      typeof movementHeading === "number" && Number.isFinite(movementHeading) ? movementHeading : fallbackAngle ?? random() * TAU
    );
  } else {
    cell.orientation = wrapAngle(cell.orientation);
  }

  if (!Number.isFinite(cell.angularVelocity)) {
    cell.angularVelocity = 0;
  } else {
    cell.angularVelocity = clamp(cell.angularVelocity, -0.45, 0.45);
  }
}

export function updateBodyOrientation(cell: Protocell, dt: number): void {
  ensureBodyOrientation(cell);
  cell.orientation = wrapAngle(cell.orientation + cell.angularVelocity * dt);
  cell.angularVelocity *= Math.pow(0.88, dt);
  if (Math.abs(cell.angularVelocity) < 0.0001) cell.angularVelocity = 0;
}

export function isCarnivorous(cell: Protocell): boolean {
  return cell.features.carnivorous?.enabled === true;
}

export function carnivoryLevel(cell: Protocell): number {
  return normalizeCarnivorousTrait(cell.features.carnivorous).level;
}

export function cloneMovementTrait(movement: MovementTrait): MovementTrait {
  const legacy = movement as MovementTrait & { directionalNoise?: number };
  const flagella = movement.flagella.map((flagellum) => ({ ...flagellum }));
  const hasRhythmicBeating = Boolean(movement.rhythmicBeating?.enabled || (movement.pulseMode === "pattern" && flagella.length > 1));
  const pulsePattern = sanitizePulsePattern(movement.pulsePattern, flagella.length);
  return {
    flagella,
    interval: movement.interval,
    cooldown: movement.cooldown,
    mutationRate: movement.mutationRate,
    impulseFlash: movement.impulseFlash,
    rhythmicBeating: hasRhythmicBeating ? { enabled: true } : undefined,
    pulseMode: hasRhythmicBeating ? "pattern" : "synchronous",
    pulsePattern: hasRhythmicBeating ? pulsePattern : [0],
    patternIndex: Math.floor(clamp(movement.patternIndex, 0, Math.max(0, pulsePattern.length - 1))),
    headingOffset: wrapAngle(Number.isFinite(movement.headingOffset) ? movement.headingOffset : random() * TAU),
    headingDrift: clamp(Number.isFinite(movement.headingDrift) ? movement.headingDrift : 0.02, MIN_HEADING_DRIFT, MAX_HEADING_DRIFT),
    pulseJitter: clamp(
      Number.isFinite(movement.pulseJitter)
        ? movement.pulseJitter
        : Number.isFinite(legacy.directionalNoise)
          ? Math.min(0.12, legacy.directionalNoise!)
          : 0.08,
      MIN_PULSE_JITTER,
      MAX_PULSE_JITTER
    ),
    tumbleChance: clamp(Number.isFinite(movement.tumbleChance) ? movement.tumbleChance : 0.02, MIN_TUMBLE_CHANCE, MAX_TUMBLE_CHANCE),
    tumbleStrength: clamp(Number.isFinite(movement.tumbleStrength) ? movement.tumbleStrength : 0.8, MIN_TUMBLE_STRENGTH, MAX_TUMBLE_STRENGTH)
  };
}

export function createInitialMovementTrait(rng: () => number = random): MovementTrait {
  const interval = randomBetween(120, 260, rng);
  return {
    flagella: [{ angle: rng() * TAU, force: randomBetween(0.05, 0.16, rng) }],
    interval,
    cooldown: randomBetween(20, Math.min(90, interval), rng),
    mutationRate: 0.05,
    impulseFlash: 0,
    pulseMode: "synchronous",
    pulsePattern: [0],
    patternIndex: 0,
    headingOffset: rng() * TAU,
    headingDrift: randomBetween(0.01, 0.04, rng),
    pulseJitter: randomBetween(0.03, 0.12, rng),
    tumbleChance: randomBetween(0.01, 0.04, rng),
    tumbleStrength: randomBetween(0.4, 1.2, rng)
  };
}

export function addMovementFlagellum(movement: MovementTrait, rng: () => number = random): boolean {
  if (movement.flagella.length >= MAX_FLAGELLA) return false;
  movement.flagella.push({ angle: rng() * TAU, force: randomBetween(0.05, 0.18, rng) });
  if (movement.rhythmicBeating?.enabled) {
    movement.pulsePattern = sanitizePulsePattern(movement.pulsePattern, movement.flagella.length);
  }
  return true;
}

export function createInitialCarnivorousTrait(): CarnivorousTrait {
  return { enabled: true, level: 1, costMultiplier: 1 };
}

export function normalizeCarnivorousTrait(
  trait?: Partial<CarnivorousTrait>,
  minCostMultiplier = DEFAULT_DEFENSE_MUTATION_SETTINGS.predatorMinCostMultiplier,
  maxLevel = DEFAULT_DEFENSE_MUTATION_SETTINGS.maxPredatorLevel
): CarnivorousTrait {
  return {
    enabled: true,
    level: clamp(Math.floor(trait?.level ?? 1), 1, Math.max(1, Math.floor(maxLevel))),
    costMultiplier: clamp(
      Number.isFinite(trait?.costMultiplier) ? trait!.costMultiplier! : 1,
      clamp(minCostMultiplier, 0, 1),
      1
    )
  };
}

export function cellWallLevel(cell: Protocell): number {
  return clamp(Math.floor(cell.features.cellWall?.level ?? 0), 0, DEFAULT_DEFENSE_MUTATION_SETTINGS.maxCellWallLevel);
}

export function lyticBreachLevel(cell: Protocell): number {
  return clamp(Math.floor(cell.features.lyticBreach?.level ?? 0), 0, DEFAULT_DEFENSE_MUTATION_SETTINGS.maxLyticBreachLevel);
}

/**
 * WP-43: engulfment is a contest, not a switch. A bigger, more specialised
 * predator usually wins; a wall the predator can't fully breach lowers the odds
 * steeply instead of granting immunity outright.
 */
export function predationSuccessChance(predator: Protocell, prey: Protocell): number {
  if (!canPredatorEat(predator, prey)) return 0;
  const sizeRatio = predator.size / Math.max(0.1, effectivePreySize(prey));
  const sizeAdvantage = clamp((sizeRatio - 1) / 0.5, 0, 1);
  const level = carnivoryLevel(predator);
  const base = 0.2 + 0.55 * sizeAdvantage + 0.06 * (level - 1);
  const wallGap = cellWallLevel(prey) - lyticBreachLevel(predator);
  const armour = wallGap <= 0 ? 1 : wallGap === 1 ? 0.35 : 0.1;
  // An overwhelming size advantage against unarmoured prey is decisive.
  if (sizeRatio >= 3 && armour === 1) return 1;
  return clamp(base * armour, 0, 0.95);
}

export function applyMovementPulse(
  cell: Protocell,
  dt: number,
  impulseScale: number,
  impulseCostMultiplier: number,
  minImpulseCost: number
): MovementImpulseResult {
  const movement = cell.features.movement;
  if (!movement?.flagella.length) return { applied: false, fx: 0, fy: 0, energyCost: 0 };

  movement.cooldown -= dt;
  movement.impulseFlash = Math.max(0, movement.impulseFlash - dt * 0.08);
  if (movement.cooldown > 0) return { applied: false, fx: 0, fy: 0, energyCost: 0 };

  const activeFlagella = getActiveFlagella(movement);
  ensureBodyOrientation(cell, movement.headingOffset);
  cell.angularVelocity += randomBetween(-movement.headingDrift, movement.headingDrift, random) * 0.35;
  if (random() < movement.tumbleChance) {
    cell.angularVelocity += randomBetween(-movement.tumbleStrength, movement.tumbleStrength, random) * 0.22;
  }
  cell.angularVelocity = clamp(cell.angularVelocity, -0.45, 0.45);

  let fx = 0;
  let fy = 0;
  let absoluteForce = 0;
  let torque = 0;

  for (const flagellum of activeFlagella) {
    const attachmentAngle = cell.orientation + flagellum.angle;
    const jitter = randomBetween(-movement.pulseJitter, movement.pulseJitter, random);
    const forceAngle = attachmentAngle + Math.PI + jitter;
    fx += Math.cos(forceAngle) * flagellum.force;
    fy += Math.sin(forceAngle) * flagellum.force;
    torque += Math.sin(forceAngle - attachmentAngle) * flagellum.force;
    absoluteForce += flagellum.force;
  }

  const energyCost = activeFlagella.reduce(
    (total, flagellum) => total + Math.max(minImpulseCost, flagellum.force * impulseCostMultiplier),
    0
  );
  const swimEfficiency = clamp(cell.morphology?.swimmingEfficiency ?? 1, 0.6, 1.4);
  const turningEfficiency = clamp(cell.morphology?.turningEfficiency ?? 1, 0.45, 1.35);
  const sizePenalty = clamp(3.7 / Math.max(1, cell.baseSize), 0.58, 1.25) * swimEfficiency;
  cell.vx += fx * impulseScale * sizePenalty;
  cell.vy += fy * impulseScale * sizePenalty;
  cell.angularVelocity = clamp(cell.angularVelocity + torque * 0.035 * sizePenalty * turningEfficiency, -0.45, 0.45);
  cell.energy = Math.max(0, cell.energy - energyCost);
  movement.impulseFlash = 1;
  movement.cooldown = movement.interval * randomBetween(0.85, 1.15, random);
  movement.headingOffset = cell.orientation;

  return { applied: true, fx, fy, energyCost };
}

export function effectivePreySize(prey: Protocell): number {
  return prey.size * Math.sqrt(Math.max(1, prey.colonySize ?? 1));
}

/** How many generations back a cell remembers its ancestors (8). */
export const FAMILY_DEPTH = 8;

/** A daughter's ancestors: her mother, then her mother's own, newest first. */
export function familyOf(mother: Protocell): number[] {
  const up = mother.ancestors;
  const family = [mother.id];
  if (up) for (let k = 0; k < up.length && family.length < FAMILY_DEPTH; k += 1) family.push(up[k]);
  return family;
}

/**
 * Close family: the two cells share an ancestor within FAMILY_DEPTH generations (sisters,
 * cousins, aunts and nieces, and further). A predator never eats a predator of its close
 * family, nor its own sister (canPredatorEat; scavengers spare sisters too). Daughters are new
 * cells of slightly different sizes (each mutated on its own), so whichever fed first could
 * otherwise swallow the other, and a small predator family ate itself and could not grow past a
 * cell or two. Species labels cannot tell kin: a family of near-identical predators is often
 * split across several species, and a daughter can lose her carnivory. In 10k-tick checks every
 * predator killed by an equal-level predator had been close family. Grazing relatives stay food:
 * a new predator arises among them, and they are what lets it get started.
 */
export function areFamily(a: Protocell, b: Protocell): boolean {
  const fa = a.ancestors;
  const fb = b.ancestors;
  if (!fa || !fb) return false;
  for (let i = 0; i < fa.length; i += 1) {
    const id = fa[i];
    for (let j = 0; j < fb.length; j += 1) if (fb[j] === id) return true;
  }
  return false;
}

/** Daughters of the same division. */
export function areSisters(a: Protocell, b: Protocell): boolean {
  const ma = a.ancestors?.[0];
  return ma !== undefined && ma === b.ancestors?.[0];
}

export function canPredatorEat(predator: Protocell, prey: Protocell): boolean {
  if (predator.id === prey.id) return false;
  if (!isCarnivorous(predator)) return false;
  // WP-45: a colony is effectively a bigger target than any one of its members.
  if (effectivePreySize(prey) >= predator.size) return false;
  if (isCarnivorous(prey) ? areFamily(predator, prey) : areSisters(predator, prey)) return false;

  if (isCarnivorous(prey)) {
    // Ecology update: equal levels too (the size rule above still applies). With only lower levels
    // edible, becoming a level-1 predator was a shield: in long runs nearly every cell crossed the
    // threshold for protection, not food (prey 1% of income), and the grazers vanished.
    // Not within a species, though: there it takes a higher level, as before. Two sisters are at
    // the same level, and whichever fed first had grown big enough to eat the other, so predator
    // lineages ate their own daughters and could not grow past a cell or two.
    if (predator.speciesId === prey.speciesId) return carnivoryLevel(predator) > carnivoryLevel(prey);
    return carnivoryLevel(predator) >= carnivoryLevel(prey);
  }

  // A wall more than two levels beyond the predator's breach makes the prey
  // effectively immune; smaller gaps only lower the odds (predationSuccessChance).
  const wallLevel = Math.max(0, Math.floor(prey.features.cellWall?.level ?? 0));
  if (wallLevel <= 0) return true;

  const breachLevel = Math.max(0, Math.floor(predator.features.lyticBreach?.level ?? 0));
  return wallLevel - breachLevel <= 2;
}

/** Thrust left to a cell under its wall: 1 / (1 + wallDrag * wall level). */
export function wallThrust(cell: Protocell, wallDrag: number): number {
  const wall = cell.features.cellWall?.level ?? 0;
  return wall > 0 && wallDrag > 0 ? 1 / (1 + wallDrag * Math.floor(wall)) : 1;
}

/**
 * Burst speed from a cell's own flagella: the thrust of one beat (one flagellum at a time when
 * beating in a pattern) against its size, per tick of its beat interval, slowed by any wall.
 * Comparable between cells, not a velocity. 0 without flagella.
 */
export function sprintOf(cell: Protocell, wallDrag: number): number {
  const movement = cell.features.movement;
  if (!movement?.flagella.length) return 0;
  let force = 0;
  for (const flagellum of movement.flagella) force += flagellum.force;
  if (movement.rhythmicBeating?.enabled && movement.pulseMode === "pattern" && movement.flagella.length > 1) force /= movement.flagella.length;
  const swimEfficiency = clamp(cell.morphology?.swimmingEfficiency ?? 1, 0.6, 1.4);
  const sizePenalty = clamp(3.7 / Math.max(1, cell.baseSize), 0.58, 1.25) * swimEfficiency;
  return (1000 * force * sizePenalty * wallThrust(cell, wallDrag)) / Math.max(40, movement.interval);
}

/**
 * Burst speed of a typical first swimmer: one flagellum of mid starting force (0.105) at a mid
 * starting interval (190 ticks) on a founder-size cell (3.7), as createInitialMovementTrait makes
 * it. Escape by speed is measured against at least this, so a weak filopodium gets only a weak
 * escape from a predator that cannot swim (NR-3: measured against 0 it got the full escape).
 */
export const REFERENCE_SPRINT = (1000 * 0.105) / 190;

function getActiveFlagella(movement: MovementTrait): Flagellum[] {
  if (!movement.rhythmicBeating?.enabled || movement.pulseMode !== "pattern" || movement.flagella.length <= 1) {
    return movement.flagella;
  }

  const index = movement.pulsePattern[movement.patternIndex] ?? 0;
  movement.patternIndex = (movement.patternIndex + 1) % Math.max(1, movement.pulsePattern.length);
  return [movement.flagella[clamp(Math.floor(index), 0, movement.flagella.length - 1)]];
}

/**
 * The original movement mutation (commit b31e2b8), restored for evolution v3.
 * Each step is small: flagellum angle +-0.25 rad and force +-0.02 (0.01..0.4),
 * now and then one flagellum more or less, and the beat itself (interval,
 * heading drift, jitter, tumbling, rhythm pattern) drifts. The trait carries its
 * own mutation rate, which also evolves. Repeated over many divisions, selection
 * turns a weak stub that barely twitches into a strong, steady swimmer.
 */
export function mutateMovementTrait(movement: MovementTrait, rng: () => number = random): void {
  const rate = movement.mutationRate;
  for (const flagellum of movement.flagella) {
    if (rng() < 0.58 + rate) flagellum.angle = wrapAngle(flagellum.angle + randomBetween(-0.25, 0.25, rng));
    if (rng() < 0.45 + rate) {
      flagellum.force = clamp(
        flagellum.force + (rng() < 0.5 ? -FLAGELLUM_FORCE_STEP : FLAGELLUM_FORCE_STEP),
        MIN_FLAGELLUM_FORCE,
        MAX_FLAGELLUM_FORCE
      );
    }
  }

  if (rng() < 0.018 + rate * 0.18) addMovementFlagellum(movement, rng);

  if (movement.flagella.length > 1 && rng() < 0.012 + rate * 0.14) {
    movement.flagella.splice(Math.floor(rng() * movement.flagella.length), 1);
  }

  mutateRhythmicPattern(movement, rng);
  if (rng() < 0.42 + rate) movement.headingDrift = clamp(movement.headingDrift + randomBetween(-0.008, 0.008, rng), MIN_HEADING_DRIFT, MAX_HEADING_DRIFT);
  if (rng() < 0.42 + rate) movement.pulseJitter = clamp(movement.pulseJitter + randomBetween(-0.035, 0.035, rng), MIN_PULSE_JITTER, MAX_PULSE_JITTER);
  if (rng() < 0.36 + rate) movement.tumbleChance = clamp(movement.tumbleChance + randomBetween(-0.012, 0.012, rng), MIN_TUMBLE_CHANCE, MAX_TUMBLE_CHANCE);
  if (rng() < 0.36 + rate) movement.tumbleStrength = clamp(movement.tumbleStrength + randomBetween(-0.12, 0.12, rng), MIN_TUMBLE_STRENGTH, MAX_TUMBLE_STRENGTH);
  if (rng() < 0.5 + rate) movement.headingOffset = wrapAngle(movement.headingOffset + randomBetween(-0.16, 0.16, rng));
  movement.interval = clamp(movement.interval * (1 + randomBetween(-0.5, 0.5, rng) * (0.3 + rate)), 30, 600);
  movement.cooldown = rng() * movement.interval;
  movement.impulseFlash = 0;
  movement.mutationRate = clamp(movement.mutationRate * (1 + randomBetween(-0.5, 0.5, rng) * 0.16), 0.01, 0.16);
  normalizeRhythmicBeating(movement);
}

function normalizeRhythmicBeating(movement: MovementTrait): void {
  if (!movement.rhythmicBeating?.enabled || movement.flagella.length <= 1) {
    delete movement.rhythmicBeating;
    movement.pulseMode = "synchronous";
    movement.pulsePattern = [0];
    movement.patternIndex = 0;
    return;
  }
  movement.pulseMode = "pattern";
  movement.pulsePattern = sanitizePulsePattern(movement.pulsePattern, movement.flagella.length);
  if (movement.pulsePattern.length === 0) movement.pulsePattern = movement.flagella.map((_, index) => index);
  movement.patternIndex = Math.floor(clamp(movement.patternIndex, 0, Math.max(0, movement.pulsePattern.length - 1)));
}

function mutateRhythmicPattern(movement: MovementTrait, rng: () => number): void {
  normalizeRhythmicBeating(movement);
  if (!movement.rhythmicBeating?.enabled) return;
  const pattern = sanitizePulsePattern(movement.pulsePattern, movement.flagella.length);
  if (movement.pulsePattern.length < MAX_PULSE_PATTERN_LENGTH && rng() < 0.38) {
    pattern.push(Math.floor(rng() * movement.flagella.length));
    movement.pulsePattern = pattern;
    movement.patternIndex = Math.floor(clamp(movement.patternIndex, 0, Math.max(0, pattern.length - 1)));
    return;
  }
  const index = Math.floor(rng() * pattern.length);
  pattern[index] = Math.floor(rng() * movement.flagella.length);
  movement.pulsePattern = pattern;
  movement.patternIndex = Math.floor(clamp(movement.patternIndex, 0, Math.max(0, pattern.length - 1)));
}

export function activateRhythmicBeating(movement: MovementTrait): boolean {
  if (movement.flagella.length <= 1 || movement.rhythmicBeating?.enabled) return false;
  movement.rhythmicBeating = { enabled: true };
  movement.pulseMode = "pattern";
  movement.pulsePattern = movement.flagella.map((_, index) => index).slice(0, MAX_PULSE_PATTERN_LENGTH);
  movement.patternIndex = 0;
  return true;
}

function sanitizePulsePattern(pattern: number[], flagellaCount: number): number[] {
  if (flagellaCount <= 0) return [];
  const safe = pattern
    .slice(0, MAX_PULSE_PATTERN_LENGTH)
    .map((index) => clamp(Math.floor(index), 0, flagellaCount - 1));
  return safe.length ? safe : [0];
}

function randomBetween(min: number, max: number, rng: () => number): number {
  return min + (max - min) * rng();
}

function wrapAngle(angle: number): number {
  return ((angle % TAU) + TAU) % TAU;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
