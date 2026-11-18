import type {
  AbiogenesisSettings,
  CellFeatureKind,
  CellFeatures,
  CarnivorousTrait,
  Flagellum,
  MovementTrait,
  Protocell
} from "./state";
import { random } from "../runtime/rng";

export const NORMAL_CELL_COLOR = "#b8fff0";
export const MOVEMENT_CELL_COLOR = "#ffb45f";
export const RHYTHMIC_MOVEMENT_CELL_COLOR = "#63d8ff";
export const CARNIVORE_CELL_COLOR = "#d83a7c";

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

type DefenseTraitMutationSettings = Pick<
  AbiogenesisSettings,
  | "maxPredatorLevel"
  | "predatorLevelEnergyCostIncrease"
  | "predatorMinCostMultiplier"
  | "predatorCostEfficiencyMutationStep"
  | "predatorLevelUpChance"
  | "predatorLevelDownChance"
  | "maxCellWallLevel"
  | "maxLyticBreachLevel"
  | "armsRaceMinCostMultiplier"
  | "armsRaceCostEfficiencyMutationStep"
  | "cellWallInitialMutationChance"
  | "cellWallLevelUpChance"
  | "cellWallLevelDownChance"
  | "lyticBreachInitialMutationChance"
  | "lyticBreachLevelUpChance"
  | "lyticBreachLevelDownChance"
>;

const DEFAULT_DEFENSE_MUTATION_SETTINGS: DefenseTraitMutationSettings = {
  maxPredatorLevel: 5,
  predatorLevelEnergyCostIncrease: 0.5,
  predatorMinCostMultiplier: 0.3,
  predatorCostEfficiencyMutationStep: 0.04,
  predatorLevelUpChance: 0.013333,
  predatorLevelDownChance: 0.04,
  maxCellWallLevel: 5,
  maxLyticBreachLevel: 5,
  armsRaceMinCostMultiplier: 0.7,
  armsRaceCostEfficiencyMutationStep: 0.04,
  cellWallInitialMutationChance: 0.002,
  cellWallLevelUpChance: 0.06,
  cellWallLevelDownChance: 0.06,
  lyticBreachInitialMutationChance: 0.002,
  lyticBreachLevelUpChance: 0.02,
  lyticBreachLevelDownChance: 0.06
};

export const INNOVATION_WEIGHTS: Array<{ type: CellFeatureKind; weight: number }> = [
  { type: "movement", weight: 0.8 },
  { type: "rhythmicBeating", weight: 0.18 },
  { type: "parasitism", weight: 0.006 },
  { type: "carnivorous", weight: 0.002 }
];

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

export function hasMovement(cell: Protocell): boolean {
  return Boolean(cell.features.movement?.flagella.length);
}

export function isCarnivorous(cell: Protocell): boolean {
  return cell.features.carnivorous?.enabled === true;
}

export function carnivoryLevel(cell: Protocell): number {
  return normalizeCarnivorousTrait(cell.features.carnivorous).level;
}

export function featureDisplayColor(features: CellFeatures): string {
  if (features.carnivorous) return CARNIVORE_CELL_COLOR;
  if (features.movement?.rhythmicBeating?.enabled) return RHYTHMIC_MOVEMENT_CELL_COLOR;
  if (features.movement) return MOVEMENT_CELL_COLOR;
  return NORMAL_CELL_COLOR;
}

export function cloneFeatures(features: CellFeatures): CellFeatures {
  const carnivorous = features.carnivorous ? normalizeCarnivorousTrait(features.carnivorous) : undefined;
  return {
    movement: features.movement ? cloneMovementTrait(features.movement) : undefined,
    carnivorous,
    cellWall: !carnivorous && features.cellWall ? normalizeArmsRaceTrait(features.cellWall) : undefined,
    lyticBreach: carnivorous && features.lyticBreach ? normalizeArmsRaceTrait(features.lyticBreach) : undefined
  };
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

export function applyEvolutionaryJump(
  features: CellFeatures,
  rng: () => number = random
): FeatureJumpResult {
  const selected = weightedFeature(features, rng);

  if (selected === "movement") {
    if (features.movement) {
      const added = addMovementFlagellum(features.movement, rng);
      if (!added) mutateMovementTrait(features.movement, rng);
      return { feature: selected, gained: added };
    }

    features.movement = createInitialMovementTrait(rng);
    return { feature: selected, gained: true };
  }

  if (selected === "rhythmicBeating") {
    if (features.movement && activateRhythmicBeating(features.movement)) {
      return { feature: selected, gained: true };
    }
    return { feature: selected, gained: false };
  }

  if (selected === "parasitism") {
    return { feature: selected, gained: false };
  }

  if (features.carnivorous) {
    delete features.carnivorous;
    delete features.lyticBreach;
    return { feature: selected, gained: false };
  }

  features.carnivorous = createInitialCarnivorousTrait();
  delete features.cellWall;
  return { feature: selected, gained: true };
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

export function mutateInheritedFeatures(
  features: CellFeatures,
  baseMutationRate: number,
  settings: Partial<DefenseTraitMutationSettings> = {},
  rng: () => number = random
): CellFeatures {
  const defenseSettings = { ...DEFAULT_DEFENSE_MUTATION_SETTINGS, ...settings };
  const next = cloneFeatures(features);
  if (next.movement && rng() < baseMutationRate) mutateMovementTrait(next.movement, rng);
  mutatePredatorTrait(next, baseMutationRate, defenseSettings, rng);
  mutateArmsRaceTraits(next, baseMutationRate, defenseSettings, rng);
  return next;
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

function mutateArmsRaceTraits(features: CellFeatures, baseMutationRate: number, settings: DefenseTraitMutationSettings, rng: () => number): void {
  if (features.carnivorous) {
    delete features.cellWall;
    mutateLevelTrait(
      features,
      "lyticBreach",
      settings.maxLyticBreachLevel,
      baseMutationRate,
      settings.armsRaceMinCostMultiplier,
      settings.armsRaceCostEfficiencyMutationStep,
      settings.lyticBreachInitialMutationChance,
      settings.lyticBreachLevelUpChance,
      settings.lyticBreachLevelDownChance,
      rng
    );
    return;
  }

  delete features.lyticBreach;
  mutateLevelTrait(
    features,
    "cellWall",
    settings.maxCellWallLevel,
    baseMutationRate,
    settings.armsRaceMinCostMultiplier,
    settings.armsRaceCostEfficiencyMutationStep,
    settings.cellWallInitialMutationChance,
    settings.cellWallLevelUpChance,
    settings.cellWallLevelDownChance,
    rng
  );
}

function mutatePredatorTrait(
  features: CellFeatures,
  baseMutationRate: number,
  settings: DefenseTraitMutationSettings,
  rng: () => number
): void {
  if (!features.carnivorous) return;

  const current = normalizeCarnivorousTrait(features.carnivorous, settings.predatorMinCostMultiplier, settings.maxPredatorLevel);
  let level = current.level;
  let costMultiplier = current.costMultiplier;
  if (rng() < settings.predatorLevelUpChance) level += 1;
  if (rng() < settings.predatorLevelDownChance) level -= 1;
  if (rng() < baseMutationRate) {
    costMultiplier = clamp(
      costMultiplier + randomBetween(-settings.predatorCostEfficiencyMutationStep, settings.predatorCostEfficiencyMutationStep, rng),
      settings.predatorMinCostMultiplier,
      1
    );
  }

  features.carnivorous = {
    enabled: true,
    level: clamp(level, 1, Math.max(1, Math.floor(settings.maxPredatorLevel))),
    costMultiplier
  };
}

function mutateLevelTrait(
  features: CellFeatures,
  trait: "cellWall" | "lyticBreach",
  maxLevel: number,
  baseMutationRate: number,
  minCostMultiplier: number,
  costEfficiencyMutationStep: number,
  initialChance: number,
  levelUpChance: number,
  levelDownChance: number,
  rng: () => number
): void {
  const current = features[trait]?.level ?? 0;
  if (current <= 0) {
    if (rng() < initialChance) features[trait] = { level: 1, costMultiplier: 1 };
    return;
  }

  let level = clamp(Math.floor(current), 1, Math.max(1, Math.floor(maxLevel)));
  let costMultiplier = armsRaceCostMultiplier(features[trait], minCostMultiplier);
  if (rng() < levelUpChance) level += 1;
  if (rng() < levelDownChance) level -= 1;
  if (level <= 0) {
    delete features[trait];
    return;
  }
  if (rng() < baseMutationRate) {
    costMultiplier = clamp(
      costMultiplier + randomBetween(-costEfficiencyMutationStep, costEfficiencyMutationStep, rng),
      minCostMultiplier,
      1
    );
  }
  features[trait] = {
    level: clamp(level, 1, Math.max(1, Math.floor(maxLevel))),
    costMultiplier
  };
}

function normalizeArmsRaceTrait(trait: { level?: number; costMultiplier?: number }): { level: number; costMultiplier: number } {
  return {
    level: Math.max(1, Math.floor(trait.level ?? 1)),
    costMultiplier: armsRaceCostMultiplier(trait, DEFAULT_DEFENSE_MUTATION_SETTINGS.armsRaceMinCostMultiplier)
  };
}

function armsRaceCostMultiplier(trait: { costMultiplier?: number } | undefined, minCostMultiplier: number): number {
  return clamp(
    Number.isFinite(trait?.costMultiplier) ? trait!.costMultiplier! : 1,
    clamp(minCostMultiplier, 0, 1),
    1
  );
}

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

function effectivePreySize(prey: Protocell): number {
  return prey.size * Math.sqrt(Math.max(1, prey.colonySize ?? 1));
}

export function canPredatorEat(predator: Protocell, prey: Protocell): boolean {
  if (predator.id === prey.id) return false;
  if (!isCarnivorous(predator)) return false;
  // WP-45: a colony is effectively a bigger target than any one of its members.
  if (effectivePreySize(prey) >= predator.size) return false;

  if (isCarnivorous(prey)) {
    return carnivoryLevel(predator) > carnivoryLevel(prey);
  }

  // A wall more than two levels beyond the predator's breach makes the prey
  // effectively immune; smaller gaps only lower the odds (predationSuccessChance).
  const wallLevel = Math.max(0, Math.floor(prey.features.cellWall?.level ?? 0));
  if (wallLevel <= 0) return true;

  const breachLevel = Math.max(0, Math.floor(predator.features.lyticBreach?.level ?? 0));
  return wallLevel - breachLevel <= 2;
}

function getActiveFlagella(movement: MovementTrait): Flagellum[] {
  if (!movement.rhythmicBeating?.enabled || movement.pulseMode !== "pattern" || movement.flagella.length <= 1) {
    return movement.flagella;
  }

  const index = movement.pulsePattern[movement.patternIndex] ?? 0;
  movement.patternIndex = (movement.patternIndex + 1) % Math.max(1, movement.pulsePattern.length);
  return [movement.flagella[clamp(Math.floor(index), 0, movement.flagella.length - 1)]];
}

export function activateRhythmicBeating(movement: MovementTrait): boolean {
  if (movement.flagella.length <= 1 || movement.rhythmicBeating?.enabled) return false;
  movement.rhythmicBeating = { enabled: true };
  movement.pulseMode = "pattern";
  movement.pulsePattern = movement.flagella.map((_, index) => index).slice(0, MAX_PULSE_PATTERN_LENGTH);
  movement.patternIndex = 0;
  return true;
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

function sanitizePulsePattern(pattern: number[], flagellaCount: number): number[] {
  if (flagellaCount <= 0) return [];
  const safe = pattern
    .slice(0, MAX_PULSE_PATTERN_LENGTH)
    .map((index) => clamp(Math.floor(index), 0, flagellaCount - 1));
  return safe.length ? safe : [0];
}

function weightedFeature(features: CellFeatures, rng: () => number): CellFeatureKind {
  const entries = INNOVATION_WEIGHTS.filter((entry) => {
    if (entry.type !== "rhythmicBeating") return true;
    return Boolean(features.movement && features.movement.flagella.length > 1 && !features.movement.rhythmicBeating?.enabled);
  });
  const totalWeight = entries.reduce((total, entry) => total + entry.weight, 0);
  let roll = rng() * totalWeight;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll <= 0) return entry.type;
  }
  return entries[0]?.type ?? "movement";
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
