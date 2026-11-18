export type FoodKind = "floaty" | "dense";
export type FoodCloudKind = "plumeCloud" | "sedimentCloud" | "mixedCloud" | "bloomCloud";
export type FoodEmitterKind = "mainVent" | "sidePore" | "baseCrack" | "diffuseSeep" | "microStack";
export type BottomSeepKind = "crackSeep" | "diffuseSeepBand" | "microSeep";
export type UpgradeType = "movement" | "rhythmicBeating" | "carnivorous" | "cellWall" | "lyticBreach" | "parasitism";
export type MovementPulseMode = "synchronous" | "pattern";
export type CellFeatureKind = "movement" | "carnivorous" | "rhythmicBeating" | "parasitism";
export type SpeciesId = string;
export type HabitatZoneKind = "ventCore" | "plumeEdge" | "basin" | "shelter" | "channel" | "eddy" | "openWater";
export type EnvironmentVariantId =
  | "classic"
  | "deepSeaVentVisuals"
  | "imageBackground"
  | "basinVentMap"
  | "ecologyVentMap"
  | "cavernVentMap"
  | "strataVentMap";

export type HabitatZone = {
  id: string;
  kind: HabitatZoneKind;
  x: number;
  y: number;
  radius: number;
  flowMultiplier?: number;
  foodRetention?: number;
  depositBias?: number;
  turbulence?: number;
  stress?: number;
  swirlStrength?: number;
  channelDirection?: number;
  channelStrength?: number;
};

export type TraitVector = {
  size: number;
  buoyancy: number;
  roughness: number;
  compactness: number;
  elongation: number;
  asymmetry?: number;
  spikiness?: number;
  surfaceArea?: number;
  flatness?: number;
  sinkRate: number;
  flowCoupling: number;
  captureEfficiency: number;
  hasMovement: number;
  hasCarnivory: number;
  carnivoryLevel?: number;
  parasiteLevel?: number;
  parasiteResistance?: number;
  hasRhythmicBeating?: number;
  movementForce?: number;
  movementInterval?: number;
};

export type SpeciesRelationships = {
  preyConsumed: Record<SpeciesId, number>;
  eatenBy: Record<SpeciesId, number>;
  descendants: SpeciesId[];
  preyConsumedTotal?: number;
  eatenByTotal?: number;
  compacted?: boolean;
};

export type SpeciesRecord = {
  id: SpeciesId;
  parentSpeciesId?: SpeciesId;
  rootCladeId?: string;
  name: string;
  color: string;
  createdAtTimeYears: number;
  createdAtGeneration: number;
  originReason: "founder" | "innovation" | "traitDivergence";
  originCellId?: string | number;
  originLineageId?: string | number;
  prototypeTraits: TraitVector;
  features: string[];
  population: number;
  peakPopulation: number;
  currentFraction: number;
  firstSeenTimeYears: number;
  lastSeenTimeYears: number;
  extinct: boolean;
  extinctAtTimeYears?: number;
  stats: {
    avgEnergy: number;
    avgSize: number;
    avgGeneration: number;
    avgComplexity: number;
  };
  relationships: SpeciesRelationships;
};

export type TankHistoryEvent = {
  id: string;
  timeYears: number;
  type:
    | "species_origin"
    | "innovation_acquired"
    | "species_dominant"
    | "species_extinct"
    | "population_boom"
    | "population_crash"
    | "first_predation"
    | "predation_milestone"
    | "mass_extinction";
  speciesId?: SpeciesId;
  relatedSpeciesId?: SpeciesId;
  title: string;
  description: string;
  data?: Record<string, number | string | boolean>;
};

export type AbiogenesisSettings = {
  environmentVariant: EnvironmentVariantId;
  backgroundImagePath: string;
  backgroundImageScale: number;
  worldWidth: number;
  worldHeight: number;
  flowFieldWidth: number;
  flowFieldHeight: number;
  paused: boolean;
  simulationSpeedMultiplier: number;
  maxSimStepsPerFrame: number;
  ventOutput: number;
  offscreenFoodInflow: number;
  denseFoodFraction: number;
  oceanSwell: number;
  bottomCurrentStrength: number;
  eddyStrength: number;
  foodFlowCoupling: number;
  cellFlowCoupling: number;
  evolutionaryJumpRate: number;
  baseMutationRate: number;
  /** WP-40: base metabolism scales as (baseSize / founder size) ^ this (volume^0.75 ≈ radius^2.25). */
  metabolicSizeExponent: number;
  /** WP-70: division threshold scales as (baseSize / founder size) ^ this (biomass to copy). */
  divisionSizeExponent: number;
  /** WP-44: expected spontaneous protocell origins per tick in vent pores (0 = off). */
  abiogenesisRate: number;
  /** WP-44: population where crowding stress starts to bite (smooth, not a hard cap). */
  populationSoftCap: number;
  /** WP-44: upkeep multiplier = 1 + strength * (population / softCap)^4. */
  crowdingCostStrength: number;
  /** WP-43: a parasite infects hosts whose receptor differs from its key by at most this many bits (of 16). */
  parasiteKeyTolerance: number;
  /** WP-43: chance per cell per tick of copying one gene from a touching neighbour. */
  horizontalTransferRate: number;
  /** WP-46: chance that a successful engulfment keeps the prey alive as a symbiont (before prey-chemistry bonus). */
  endosymbiosisChance: number;
  /** WP-32: master switch for deep-time forcing (off in the golden flow test). */
  forcingEnabled: boolean;
  /** WP-32: surface light cycle: sim time, the real clock, or constant. */
  dayNightMode: "sim" | "clock" | "off";
  /** WP-32: ticks per day/night cycle in sim mode. */
  dayLengthTicks: number;
  /** WP-32: stationary spread of each vent's long-term activity multiplier. */
  ventDriftStrength: number;
  /** WP-32: marine snow particles per tick (average, seasonally pulsed). */
  marineSnowRate: number;
  /** WP-31: pores, sediment decay and mats (off in the golden flow test). */
  habitatEnabled: boolean;
  replicationFoodTarget: number;
  founderProtocellEnergy: number;
  maxProtocellEnergy: number;
  passiveEnergyDecay: number;
  carnivoreEnergyDecayMultiplier: number;
  startingProtocellEnergy: number;
  baseMetabolicRate: number;
  foodEnergyValue: number;
  foodToDivide: number;
  minEnergyToDivide: number;
  divisionEnergyCost: number;
  flagellumMaintenanceCost: number;
  movementImpulseCostMultiplier: number;
  movementMinImpulseCost: number;
  predatorMetabolicMultiplier: number;
  predatorFixedMaintenanceCost: number;
  predatorAttackCost: number;
  predatorDigestionEfficiency: number;
  predatorMinEnergyGain: number;
  predatorDivisionCostMultiplier: number;
  maxPredatorLevel: number;
  predatorLevelEnergyCostIncrease: number;
  predatorMinCostMultiplier: number;
  predatorCostEfficiencyMutationStep: number;
  predatorLevelUpChance: number;
  predatorLevelDownChance: number;
  maxCellWallLevel: number;
  maxLyticBreachLevel: number;
  cellWallDivisionCostPerLevel: number;
  lyticBreachDivisionCostPerLevel: number;
  cellWallMaintenanceCostPerLevel: number;
  lyticBreachMaintenanceCostPerLevel: number;
  armsRaceMinCostMultiplier: number;
  armsRaceCostEfficiencyMutationStep: number;
  cellWallInitialMutationChance: number;
  cellWallLevelUpChance: number;
  cellWallLevelDownChance: number;
  lyticBreachInitialMutationChance: number;
  lyticBreachLevelUpChance: number;
  lyticBreachLevelDownChance: number;
  failedPredationEnergyCost: number;
  maxParasiteLevel: number;
  maxParasiteResistance: number;
  parasiteMaintenanceCostPerLevel: number;
  parasiteResistanceMaintenanceCostPerLevel: number;
  parasiteDivisionCostPerLevel: number;
  parasiteResistanceDivisionCostPerLevel: number;
  parasiteSiphonRate: number;
  parasiteSiphonEfficiency: number;
  parasiteMinHostEnergy: number;
  parasiteLevelUpChance: number;
  parasiteLevelDownChance: number;
  parasiteResistanceInitialMutationChance: number;
  parasiteResistanceLevelUpChance: number;
  parasiteResistanceLevelDownChance: number;
  foodCloudsEnabled: boolean;
  foodCloudActivationParticleCount: number;
  foodCloudMergeThreshold: number;
  foodCloudMaxRadius: number;
  foodCloudAbsorptionRate: number;
  foodCloudFlowCoupling: number;
  foodCloudDamping: number;
  foodCloudDiffusionRate: number;
  foodCloudMinEnergy: number;
  foodCloudVisualSpeckles: number;
  visibleFoodParticleBudget: number;
  secondaryEmittersEnabled: boolean;
  secondaryEmitterOutputMultiplier: number;
  bottomSeepsEnabled: boolean;
  bottomSeepOutput: number;
  chemicalHazeEnabled: boolean;
  chemicalHazeAbsorptionRate: number;
  chemicalHazeDecayRate: number;
  chemicalHazeDiffusionRate: number;
  chemicalHazeRenderOpacity: number;
  chemicalHazeVentFraction: number;
  chemicalHazeSeepFraction: number;
  speciesDivergenceThreshold: number;
  speciesExtinctionGraceTicks: number;
  speciesStatsUpdateInterval: number;
  maxHistoryEvents: number;
  /** WP-30 environment fields (T, R, O, C). Missing = enabled. */
  environmentFieldsEnabled?: boolean;
};

export type AbiogenesisStats = {
  protocellCount: number;
  foodParticleCount: number;
  floatyFoodCount: number;
  denseFoodCount: number;
  settledFoodCount: number;
  visibleRenderedFoodParticles: number;
  foodCloudCount: number;
  totalFoodCloudEnergy: number;
  foodCloudModeActive: boolean;
  foodEmitterCount: number;
  bottomSeepCount: number;
  chemicalHazeEnergy: number;
  depositedFoodAmount: number;
  upgradeParticleCount: number;
  births: number;
  deaths: number;
  predationEvents: number;
  evolutionaryJumpEvents: number;
  featureGainEvents: number;
  featureLossEvents: number;
  movementCellCount: number;
  movementCellPercent: number;
  rhythmicMovementCellCount: number;
  averageFlagellaCount: number;
  averageMovementForce: number;
  averageMovementInterval: number;
  carnivorousCellCount: number;
  carnivorousCellPercent: number;
  parasiteCellCount: number;
  parasiteCellPercent: number;
  averageParasiteLevel: number;
  parasiteResistantCellCount: number;
  averageParasiteResistance: number;
  averageBuoyancy: number;
  minBuoyancy: number;
  maxBuoyancy: number;
  averageVentActivity: number;
  averageEnergy: number;
  averageFoodEatenSinceDivision: number;
  starvingCellCount: number;
  averagePredatorEnergy: number;
  averageMovementEnergyCost: number;
  activeSpeciesCount: number;
  extinctSpeciesCount: number;
  dominantSpeciesId?: SpeciesId;
  dominantSpeciesName: string;
  habitatZoneCount: number;
};

export type FlowField = {
  width: number;
  height: number;
  vx: number[];
  vy: number[];
};

export type Vent = {
  /** WP-32: long-term activity multiplier from forcing (absent = 1). */
  drift?: number;
  id: number;
  x: number;
  y: number;
  radius: number;
  activity: number;
  targetActivity: number;
  pulseTimer: number;
  pulseStrength: number;
  phase: number;
  direction: number;
  spread: number;
  jet: number;
};

export type ChemicalParticle = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  energy: number;
  size: number;
  kind: FoodKind;
  buoyancy: number;
  settlingSpeed: number;
  flowCoupling: number;
  settled: boolean;
};

export type DepositCell = {
  amount: number;
};

export type FoodCloud = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  energy: number;
  density: number;
  age: number;
  kind: FoodCloudKind;
};

export type FoodEmitter = {
  id: string;
  kind: FoodEmitterKind;
  x: number;
  y: number;
  parentVentId?: string;
  output: number;
  flowStrength: number;
  direction: number;
  spread: number;
  denseFraction: number;
  floatyFraction: number;
  activity: number;
  pulseCoupling: number;
};

export type BottomSeepEmitter = {
  id: string;
  kind: BottomSeepKind;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  output: number;
  spread: number;
  flowStrength: number;
  denseFraction: number;
  floatyFraction: number;
  hazeFraction: number;
  activity: number;
  pulsePhase: number;
};

export type ChemicalHazeField = {
  width: number;
  height: number;
  energy: number[];
};

export type Flagellum = {
  // Body-relative attachment angle around the membrane.
  angle: number;
  force: number;
};

export type MovementTrait = {
  flagella: Flagellum[];
  interval: number;
  cooldown: number;
  mutationRate: number;
  impulseFlash: number;
  rhythmicBeating?: {
    enabled: true;
  };
  pulseMode: MovementPulseMode;
  pulsePattern: number[];
  patternIndex: number;
  headingOffset: number;
  headingDrift: number;
  pulseJitter: number;
  tumbleChance: number;
  tumbleStrength: number;
};

export type CarnivorousTrait = {
  enabled: true;
  level: number;
  costMultiplier: number;
};

export type CellWallTrait = {
  level: number;
  costMultiplier: number;
};

export type LyticBreachTrait = {
  level: number;
  costMultiplier: number;
};

export type ColorGenome = {
  r: number;
  g: number;
  b: number;
};

export type CellFeatures = {
  movement?: MovementTrait;
  carnivorous?: CarnivorousTrait;
  cellWall?: CellWallTrait;
  lyticBreach?: LyticBreachTrait;
};

export type ProtocellMorphology = {
  roughness: number;
  compactness: number;
  elongation: number;
  asymmetry: number;
  spikiness: number;
  surfaceArea: number;
  drag: number;
  stability: number;
  captureRadius: number;
  sinkRate: number;
  flowCoupling: number;
  feedingEfficiency: number;
  divisionCostMultiplier: number;
  maintenanceMultiplier: number;
  swimmingEfficiency: number;
  turningEfficiency: number;
  contactFactor: number;
};

/**
 * Genome (WP-40). An ordered list of genes; the cell's physical fields (size,
 * buoyancy, membrane, features, parasite levels) are its *expressed phenotype*.
 * See src/abiogenesis/bio/genome.ts for kinds, value layouts and expression.
 */
export type GeneKind =
  | "body"
  | "membrane"
  | "mutator"
  | "receptor"
  | "flagellum"
  | "motor"
  | "enzyme"
  | "wall"
  | "breach"
  | "parasite"
  | "resistance"
  | "adhesion"
  | "detox"
  | "controller";

export type Gene = {
  k: GeneKind;
  /** Kind-specific values; layouts documented in bio/genome.ts. */
  v: number[];
  /** Silenced genes are inherited but not expressed (cheap raw material). */
  off?: boolean;
};

export type Genome = {
  genes: Gene[];
};

/** WP-48: one detected milestone. */
export type MilestoneRecord = {
  id: string;
  tick: number;
  title: string;
  detail: string;
  /** Deep-time label, e.g. "3.21 Ga". */
  when: string;
};

/** WP-48: milestone detector state (saved). */
export type MilestoneLog = {
  /** First tick each milestone id was reached. */
  reached: Record<string, number>;
  /** Recent milestone records, newest last (capped). */
  log: MilestoneRecord[];
  series: { population: number[]; predators: number[]; species: number[] };
  lastSampleTick: number;
  cooldowns: Record<string, number>;
};

/** WP-32: environmental forcing state (own random stream). */
export type ForcingState = {
  rng: number;
  /** Long-term activity multiplier per vent (1 = classic). */
  ventDrift: number[];
  snowAccumulator: number;
  /** Ocean swell before the current volcanic event, to relax back to. */
  baseOceanSwell?: number;
};

/** WP-31: persistent habitat structure. */
export type HabitatState = {
  /** Mat / stromatolite height (px) per 8-px floor bin. */
  matHeight: number[];
};

/** WP-46: an engulfed cell kept alive as an organelle. */
export type Symbiont = {
  /** Enzyme pathway it contributes (ENZYME code). */
  pathway: number;
  /** Efficiency it contributes to the host for that pathway. */
  efficiency: number;
  /** Lineage it came from (for the record). */
  lineageId: number;
  /** Tick it was acquired. */
  acquiredAt: number;
};

export type Protocell = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  orientation: number;
  angularVelocity: number;
  size: number;
  baseSize: number;
  buoyancy: number;
  energy: number;
  maxEnergy: number;
  energyUnitsConsumed: number;
  foodCount: number;
  foodEatenSinceDivision: number;
  generation: number;
  lineageId: number;
  speciesId: SpeciesId;
  colorGenome: ColorGenome;
  parasiteLevel: number;
  parasiteResistance: number;
  membrane: number[];
  morphology: ProtocellMorphology;
  features: CellFeatures;
  /** Heritable genome (WP-40). Older saves lack it; it is rebuilt from the phenotype on load. */
  genome?: Genome;
  /** Per-tick upkeep added by the genome beyond the founder baseline (computed at expression). */
  geneUpkeep?: number;
  /** Size scaling of base metabolism, (baseSize / founder size) ^ exponent (computed at expression). */
  sizeCostFactor?: number;
  /** WP-43: 16-bit surface identity, from the receptor gene. */
  receptor?: number;
  /** WP-43: 16-bit parasite attachment key, from the strongest parasite gene. */
  parasiteKey?: number;
  /** WP-41: controller weights (shared with the controller gene), when the genome has one. */
  controller?: number[];
  /** WP-41: controller hidden state then outputs (persists so saves resume exactly). */
  ctl?: number[];
  /** WP-45: stickiness to kin and to surfaces (from adhesion genes). */
  adhesionKin?: number;
  adhesionSurface?: number;
  /** WP-45: members of one colony share this id; absent for free-living cells. */
  colonyId?: number;
  /** WP-45: number of members in this cell's colony (refreshed each tick). */
  colonySize?: number;
  /** WP-42: best enzyme efficiency per pathway (graze, chemolith, photo, engulf, osmotroph). */
  enzymes?: number[];
  /** WP-42: thermal optimum per pathway. */
  enzymeTemp?: number[];
  /** WP-42: O concentration tolerated without harm. */
  oxygenTolerance?: number;
  /** WP-46: endosymbionts kept alive inside the cell; inherited by both daughters. */
  symbionts?: Symbiont[];
};

export type UpgradeParticle = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  type: UpgradeType;
  color: string;
  radius: number;
  claimed: boolean;
};

/**
 * Why a protocell left the world. Division is not a death: the parent is
 * retired and replaced by two daughters (`births` counts both daughters).
 * - starvation: metabolic upkeep took energy to zero
 * - movementCost: a flagellar impulse spent the last of the energy
 * - predatorExhaustion: a carnivore's attack / failed-attack cost exhausted it
 * - predation: eaten by a carnivore
 * - driftedOff: carried past the left, right or top edge of the world
 */
export type ProtocellDeathCause = "starvation" | "movementCost" | "predatorExhaustion" | "predation" | "driftedOff" | "oxygen" | "symbiosis";

export type AbiogenesisCounters = {
  nextProtocellId: number;
  nextProtocellLineageId: number;
  nextChemicalParticleId: number;
  nextFoodCloudId: number;
  nextUpgradeParticleId: number;
  nextSpeciesIndex: number;
  nextHistoryEventId: number;
  births: number;
  deaths: number;
  predationEvents: number;
  evolutionaryJumpEvents: number;
  featureGainEvents: number;
  featureLossEvents: number;
};

export type AbiogenesisRuntimeState = {
  foodEmitBudgets: number[];
  secondaryEmitterBudgets: number[];
  bottomSeepBudgets: number[];
  ventTargetTimers: number[];
  offscreenFoodBudget: number;
  volcanicEventTimer: number;
  foodCloudMergeTimer: number;
  statsRefreshTimer: number;
  flowFieldUpdateAccumulator: number;
  flowFieldNeedsRefresh: boolean;
};

export type AbiogenesisState = {
  version: 1;
  elapsedTicks: number;
  randomSeed: number;
  randomState: number;
  runtime: AbiogenesisRuntimeState;
  settings: AbiogenesisSettings;
  stats: AbiogenesisStats;
  counters: AbiogenesisCounters;
  /**
   * Per-cause breakdown of `counters.deaths` (kept beside the counters because
   * every counter is a plain integer). Its values sum to `counters.deaths` for
   * worlds started after it existed; older saves load with `{}`.
   */
  /** WP-44: protocells that arose spontaneously in vent pores (not seeded, not born). */
  spontaneousOrigins?: number;
  /** WP-43: genes copied between neighbouring cells. */
  genesTransferred?: number;
  /** WP-31: habitat structure (mats). */
  habitat?: HabitatState;
  /** WP-32: environmental forcing state. */
  forcing?: ForcingState;
  /** WP-45: next colony id. */
  nextColonyId?: number;
  /** WP-48: detected milestones and eras. */
  milestones?: MilestoneLog;
  deathsByCause?: Partial<Record<ProtocellDeathCause, number>>;
  vents: Vent[];
  foodEmitters: FoodEmitter[];
  bottomSeeps: BottomSeepEmitter[];
  flowField: FlowField;
  chemicalHaze: ChemicalHazeField;
  chemicalParticles: ChemicalParticle[];
  foodClouds: FoodCloud[];
  depositCells: DepositCell[];
  protocells: Protocell[];
  upgradeParticles: UpgradeParticle[];
  habitatZones: HabitatZone[];
  species: Record<SpeciesId, SpeciesRecord>;
  historyEvents: TankHistoryEvent[];
  dominantSpeciesId?: SpeciesId;
  /** WP-30 environment fields, written by getStateSnapshot(). Old saves omit it and load fresh fields. */
  env?: import("./env/types").EnvironmentFieldsState;
};

export type AbiogenesisRenderSnapshot = {
  vents: Vent[];
  foodEmitters: FoodEmitter[];
  bottomSeeps: BottomSeepEmitter[];
  foodParticles: ChemicalParticle[];
  foodClouds: FoodCloud[];
  deposits: DepositCell[];
  protocells: Protocell[];
  upgradeParticles: UpgradeParticle[];
  habitatZones?: HabitatZone[];
  chemicalHaze?: ChemicalHazeField;
  flowField?: FlowField;
  stats?: AbiogenesisStats;
  settings?: AbiogenesisSettings;
  time?: number;
  species?: Record<SpeciesId, SpeciesRecord>;
  historyEvents?: TankHistoryEvent[];
  /** WP-11: in worker mode, the packed snapshot view (runtime SnapshotView) for extension sections such as bio.* and env.*. */
  codec?: { find(name: string): ArrayLike<number> | null; snapshot: { ext?: Record<string, unknown> } };
  /** WP-56: render events since the previous snapshot, flat [type, x, y, value] (SIM_EVENT in sim.ts). */
  events?: Float32Array;
  /** WP-48: latest milestones for captions (newest last). */
  milestones?: MilestoneRecord[];
  dominantSpeciesId?: SpeciesId;
  /** WP-30 live environment fields (shared typed arrays; read-only for renderers). */
  envFields?: import("./env/types").EnvironmentFieldsView;
};

export type AbiogenesisCommand =
  | { type: "setEnvironmentVariant"; value: EnvironmentVariantId }
  | { type: "setBackgroundImagePath"; value: string }
  | { type: "setBackgroundImageScale"; value: number }
  | { type: "seedProtocells"; count: number; x?: number; y?: number }
  | { type: "clearProtocells" }
  | { type: "clearFood" }
  | { type: "dropUpgrade"; upgradeType: UpgradeType; x: number; y: number }
  | { type: "pulseVents" }
  | { type: "triggerVolcanicEvent" }
  | { type: "seedCarnivory" }
  | { type: "seedRhythmicMovement" }
  | { type: "seedCellWall" }
  | { type: "seedLyticBreach" }
  | { type: "seedParasitism" }
  | { type: "setVentOutput"; value: number }
  | { type: "setOceanSwell"; value: number }
  | { type: "setBottomCurrentStrength"; value: number }
  | { type: "setEddyStrength"; value: number }
  | { type: "setFoodFlowCoupling"; value: number }
  | { type: "setCellFlowCoupling"; value: number }
  | { type: "setOffscreenFoodInflow"; value: number }
  | { type: "setDenseFoodFraction"; value: number }
  | { type: "setFoodCloudsEnabled"; value: boolean }
  | { type: "setFoodCloudActivationParticleCount"; value: number }
  | { type: "setVisibleFoodParticleBudget"; value: number }
  | { type: "setBottomSeepsEnabled"; value: boolean }
  | { type: "setBottomSeepOutput"; value: number }
  | { type: "setChemicalHazeEnabled"; value: boolean }
  | { type: "setChemicalHazeOpacity"; value: number }
  | { type: "setInnovationRate"; value: number }
  | { type: "setMutationRate"; value: number }
  | { type: "setPaused"; value: boolean }
  | { type: "setSimulationSpeed"; value: number }
  | { type: "setDayNightMode"; value: "sim" | "clock" | "off" }
  | { type: "setWorldSize"; width: number; height: number };
