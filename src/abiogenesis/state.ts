export type FoodKind = "floaty" | "dense";
export type FoodCloudKind = "plumeCloud" | "sedimentCloud" | "mixedCloud" | "bloomCloud";
export type FoodEmitterKind = "mainVent" | "sidePore" | "baseCrack" | "diffuseSeep" | "microStack";
export type BottomSeepKind = "crackSeep" | "diffuseSeepBand" | "microSeep";
export type UpgradeType = "movement" | "rhythmicBeating" | "carnivorous" | "cellWall" | "lyticBreach" | "parasitism";
export type MovementPulseMode = "synchronous" | "pattern";
export type CellFeatureKind =
  | "movement"
  | "carnivorous"
  | "rhythmicBeating"
  | "parasitism"
  | "holdfast"
  | "burrower"
  | "pathway"
  | "detox"
  | "controller"
  | "chemolith"
  | "photo"
  | "osmotroph";
export type SpeciesId = string;
export type HabitatZoneKind = "ventCore" | "plumeEdge" | "basin" | "shelter" | "channel" | "eddy" | "openWater";
export type EnvironmentVariantId =
  | "classic"
  | "deepSeaVentVisuals"
  | "imageBackground"
  | "basinVentMap"
  | "ecologyVentMap"
  | "cavernVentMap"
  | "strataVentMap"
  | "terrarium";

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
  /** Evolution v3: feeding pathways (0..1), terrain abilities and behaviour (0/1). */
  chemolith?: number;
  photo?: number;
  osmotroph?: number;
  holdfast?: number;
  burrower?: number;
  hasController?: number;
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
  /** Evolution v4 taxonomy (terrain worlds): genus, way of life and two-part name. */
  genusId?: string;
  family?: string;
  latinName?: string;
  /** Founded by this innovation; becomes its own genus if its lineage takes hold. */
  pendingInnovation?: string;
};

/** Evolution v4: population per species over time, for the lab's lineage chart (src/abiogenesis/lineage.ts). */
export type LineageHistory = {
  /** Ticks between samples (doubles each time the history is thinned). */
  every: number;
  /** Sample ticks, oldest first. */
  ticks: number[];
  /** Species ids the samples point into. */
  ids: string[];
  /** Per sample: flat [index into ids, cells, ...] pairs. */
  samples: number[][];
};

/** Evolution v4: a clade founded by an innovation. */
export type GenusRecord = {
  id: string;
  /** Latin genus name, e.g. "Heliomonas". */
  name: string;
  /** Way of life (taxonomyV4 FamilyKey). */
  family: string;
  founderSpeciesId: SpeciesId;
  parentGenusId?: string;
  /** What founded it: "founder", an innovation kind, or "way" (a change in how it feeds). */
  innovation: string;
  createdAtTimeYears: number;
  /** Genera that reached the same way of life independently (at founding). */
  convergentWith?: string[];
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
  /**
   * Escape by speed: share of attacks a prey cell twice as fast as its predator (burst speed from
   * its flagella, sprintOf) slips away from; a slower or equal prey gets none. 0 turns it off.
   */
  evasionStrength: number;
  /** Wall weight: each wall level divides a cell's flagellar thrust by (1 + wallDrag * level). 0 is weightless. */
  wallDrag: number;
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
  /** Terrain worlds: strength of the push between overlapping cells (0 = cells may stack). Missing = 0.22. */
  cellSpacingStrength?: number;
  /**
   * Ecology update: fraction of a drifting food particle's (or cloud's) energy that dissolves
   * into the water as organic carbon (C) per tick. Food is then rich near its sources and thin
   * far from them, and the dissolved part feeds osmotrophs. Missing = FOOD_DISSOLVE_RATE in terrain worlds, 0 in classic.
   */
  foodDissolveRate?: number;
  /** Ecology update: attempts per tick by a weakly engulfing grazer to swallow a much smaller cell (SCAVENGE). 0 = off. Missing = SCAVENGE.attemptRate. */
  scavengeRate?: number;
  /** Ecology update: a new feeding pathway starts tuned to the local water temperature. Missing = true. */
  localPathwayTuning?: boolean;
  /** Ecology update: specialist advantage, efficiency a feeding pathway loses per unit of the cell's other pathways (DEFAULT_SPECIALIZATION). 0 = no trade-off. */
  specialization?: number;
  /**
   * NR-1: shared pathway budget. Above 0, a cell's feeding pathways share one pool: past a total
   * strength of 1 each works at total^-pathwayBudget of its strength, and `specialization` is not
   * used. 0 (or missing) = the old cross-penalty. DEFAULT_PATHWAY_BUDGET.
   */
  pathwayBudget?: number;
  /**
   * Ecology update: food supply from vents, emitters and seeps (particles, clouds and haze),
   * separate from their chemistry (heat, reductant) and flow, which `ventOutput` drives.
   * Below 1, chemistry has to carry more of the food web. Missing = 1.
   */
  foodSupply?: number;
  /** Mat and stromatolite growth, times the normal rate (1 = as before). */
  matGrowth?: number;
  /**
   * Food web overhaul (docs/FOOD_WEB_HANDOFF.md, direction A). Above 0: founders and spontaneous
   * origins are weak chemical feeders (no grazing; it has to arise through the jump menu), vent,
   * seep and snow food shrink to a trickle of abiotic organics (PRODUCER.abioticFood x `foodSupply`),
   * and producers leak part of what they make into the water as dissolved carbon. 0 or missing = off.
   */
  producerFirst?: number;
  /**
   * Food web overhaul, direction B. Above 0: a cell needs biomass carbon as well as full energy to
   * divide (CARBON.quota x its size factor). Food, prey and dissolved carbon bring carbon with their
   * energy; chemistry and light bring none, so those cells fix carbon from CO2 at an energy cost.
   * 0 or missing = off.
   */
  carbonCurrency?: number;
  /**
   * Evolution v4 (docs/EVOLUTION_V4_PLAN.md). Each is on by default in terrain worlds and off
   * in classic; 0 turns it off. All v4 random draws come from state.evolution's own stream.
   * Gene duplication: share of new chemistry pathways (chemosynthesis, light, dissolved carbon)
   * that arise as a silent copy of the cell's strongest pathway instead of a weak working one.
   */
  geneDuplication?: number;
  /** Evolution v4: chance per division that a dormant pathway switches on. */
  dormantWakeRate?: number;
  /** Evolution v4: chance per division that a working pathway goes silent (cells with two or more). */
  geneSilenceRate?: number;
  /** Evolution v4: sd of the per-division change in a lineage's own mutation size (log scale). */
  stepSizeEvolution?: number;
  /** Evolution v4: chance per division that a cell with two or more working pathways gains a weak regulator. */
  switchingJumpRate?: number;
  /** Evolution v4 taxonomy: ranks (family, genus), a following species prototype and two-part names. 0 = off. */
  taxonomyRanks?: number;
  /** Evolution v4: stromatolites record which species laid down each layer (drawn as colour bands). 0 = off. */
  matBands?: number;
  /** Evolution v4 viruses: infection chance per tick per unit of matched virus density. 0 = off. */
  virusInfectivity?: number;
  /** Evolution v4 viruses: chance per tick that a new strain arises on the commonest receptor. */
  virusOriginRate?: number;
  /** Evolution v4 viruses: ticks from infection to burst. */
  virusLatentTicks?: number;
  /** Evolution v4 plasmids: chance per division that a working chemistry pathway is copied onto a plasmid. 0 = off. */
  plasmidJumpRate?: number;
  /** Evolution v4 plasmids: transfers per tick per unit of a plasmid's transfer trait (to a touching cell). */
  plasmidSpread?: number;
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
  | "burrow"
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
  /**
   * Evolution v4 banded stromatolites (terrain worlds, setting `matBands`): per bin, the layers
   * from the bottom up, each laid down by one species. Their thicknesses plus `pending` add up
   * to `matHeight`.
   */
  bands?: MatBand[][];
  /** Per bin: growth by a new builder that is not yet thick enough to be its own band. */
  pending?: (MatBand | null)[];
};

/** One stromatolite layer: who built it, their colour then (0xRRGGBB, -1 = unrecorded) and how thick (px). */
export type MatBand = { species: string; rgb: number; thickness: number };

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
  /**
   * Ids of this cell's last few ancestors, mother first (up to FAMILY_DEPTH); founders have none.
   * Predators never eat close family: cells that share any of them (features.ts areFamily).
   */
  ancestors?: number[];
  parasiteLevel: number;
  parasiteResistance: number;
  membrane: number[];
  morphology: ProtocellMorphology;
  features: CellFeatures;
  // Evolution v3 (bio/heredity.ts): the traits on this record are the heredity.
  // Daughters copy them with small mutations; derived fields are recomputed by deriveTraits.
  /** Per-tick upkeep of the cell's abilities beyond the founder baseline (derived). */
  geneUpkeep?: number;
  /** Size scaling of base metabolism, (baseSize / founder size) ^ exponent (derived). */
  sizeCostFactor?: number;
  /** WP-43: 16-bit surface identity (heritable; drifts a bit at a time). */
  receptor?: number;
  /** WP-43: 16-bit parasite attachment key (heritable). */
  parasiteKey?: number;
  /** WP-41: behaviour network weights (heritable; a rare jump, then nudged). */
  controller?: number[];
  /** WP-41: controller hidden state then outputs (persists so saves resume exactly). */
  ctl?: number[];
  /** WP-45: stickiness to kin and to surfaces (heritable). */
  adhesionKin?: number;
  adhesionSurface?: number;
  /** Digging ability 0..1 (heritable): how deep into soft sediment the cell can go. */
  burrow?: number;
  /** WP-45: members of one colony share this id; absent for free-living cells. */
  colonyId?: number;
  /** WP-45: number of members in this cell's colony (refreshed each tick). */
  colonySize?: number;
  /** Heritable efficiency of each feeding pathway (graze, chemolith, photo, engulf, osmotroph). */
  pathways?: number[];
  /** Effective efficiency per pathway: own pathways plus endosymbionts (derived; what metabolism reads). */
  enzymes?: number[];
  /** WP-42: thermal optimum per pathway (heritable). */
  enzymeTemp?: number[];
  /** Heritable oxygen detoxification; tolerance = 0.15 + detox. */
  detox?: number;
  /** Heritable mutation-rate multiplier (0.2..4): evolvability evolves. */
  mutator?: number;
  /** Evolution v4: silent (dormant) strength per pathway; 0 = none. Costs nothing, does nothing. */
  dormant?: number[];
  /** Evolution v4: thermal optimum of each dormant pathway. */
  dormantTemp?: number[];
  /** Evolution v4: heritable multiplier on small-step sizes (0.25..3). */
  stepScale?: number;
  /**
   * Evolution v4, switching on demand: heritable regulator strength (0..1). A cell with two or
   * more working pathways turns up whichever pays best where it is and turns the others down.
   */
  switching?: number;
  /**
   * Evolution v4 plasmid (heritable, and copied to touching cells): the pathway it carries (index),
   * its strength (the cell works that pathway at least this well) and how readily it spreads.
   */
  plasmidPathway?: number;
  plasmidStrength?: number;
  plasmidTransfer?: number;
  /** Runtime (inherited as the parent's state, not mutated): expression of each pathway (0.1..1). */
  expression?: number[];
  /** Runtime: grazing income since the last regulation step, and its running rate per unit grazing. */
  grazeAccum?: number;
  grazeRate?: number;
  /** Evolution v4 viruses (runtime): the infecting strain's id and ticks left until the cell bursts. */
  virusStrain?: number;
  virusTimer?: number;
  /** Heritable cost efficiency of the predator habit (0.3..1), used when engulfing makes the cell a predator. */
  predatorCost?: number;
  /** WP-42: O concentration tolerated without harm. */
  oxygenTolerance?: number;
  /** WP-46: endosymbionts kept alive inside the cell; inherited by both daughters. */
  symbionts?: Symbiont[];
  /** Food web overhaul (settings.carbonCurrency): biomass carbon gathered toward the next division, in food-energy units. */
  carbon?: number;
};

/**
 * The same cell as one object with every field present, in one fixed order.
 *
 * V8 gives objects that gained their keys in a different order (or have
 * different optional keys) different hidden classes. Cells used to come in 7+
 * shapes, which made every property read in the per-cell loop megamorphic.
 * Missing optional fields become `undefined`, which reads the same as a missing
 * key and is dropped by JSON.stringify, so saves are unchanged. Never `delete` a
 * cell field: assign `undefined` instead.
 */
export function shapeProtocell(c: Protocell): Protocell {
  return {
    id: c.id,
    x: c.x,
    y: c.y,
    vx: c.vx,
    vy: c.vy,
    orientation: c.orientation,
    angularVelocity: c.angularVelocity,
    size: c.size,
    baseSize: c.baseSize,
    buoyancy: c.buoyancy,
    energy: c.energy,
    maxEnergy: c.maxEnergy,
    energyUnitsConsumed: c.energyUnitsConsumed,
    foodCount: c.foodCount,
    foodEatenSinceDivision: c.foodEatenSinceDivision,
    generation: c.generation,
    lineageId: c.lineageId,
    speciesId: c.speciesId,
    colorGenome: c.colorGenome,
    parasiteLevel: c.parasiteLevel,
    parasiteResistance: c.parasiteResistance,
    membrane: c.membrane,
    morphology: c.morphology,
    features: c.features,
    geneUpkeep: c.geneUpkeep,
    sizeCostFactor: c.sizeCostFactor,
    receptor: c.receptor,
    parasiteKey: c.parasiteKey,
    controller: c.controller,
    ctl: c.ctl,
    adhesionKin: c.adhesionKin,
    adhesionSurface: c.adhesionSurface,
    burrow: c.burrow,
    colonyId: c.colonyId,
    colonySize: c.colonySize,
    pathways: c.pathways,
    enzymes: c.enzymes,
    enzymeTemp: c.enzymeTemp,
    detox: c.detox,
    mutator: c.mutator,
    dormant: c.dormant,
    dormantTemp: c.dormantTemp,
    stepScale: c.stepScale,
    predatorCost: c.predatorCost,
    oxygenTolerance: c.oxygenTolerance,
    symbionts: c.symbionts,
    switching: c.switching,
    expression: c.expression,
    grazeAccum: c.grazeAccum,
    grazeRate: c.grazeRate,
    virusStrain: c.virusStrain,
    virusTimer: c.virusTimer,
    plasmidPathway: c.plasmidPathway,
    plasmidStrength: c.plasmidStrength,
    plasmidTransfer: c.plasmidTransfer,
    ancestors: c.ancestors,
    carbon: c.carbon
  };
}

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
export type ProtocellDeathCause = "starvation" | "movementCost" | "predatorExhaustion" | "predation" | "driftedOff" | "oxygen" | "symbiosis" | "virus";

export type AbiogenesisCounters = {
  nextProtocellId: number;
  nextProtocellLineageId: number;
  nextChemicalParticleId: number;
  nextFoodCloudId: number;
  nextUpgradeParticleId: number;
  nextSpeciesIndex: number;
  nextGenusIndex?: number;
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
  /** Evolution v4: own random stream for every v4 draw (docs/EVOLUTION_V4_PLAN.md). */
  evolution?: { rng: number };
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
  /** Evolution v4: genera by id (terrain worlds). */
  genera?: Record<string, GenusRecord>;
  /** Evolution v4: lineage history for the lab's chart (terrain worlds). */
  lineage?: LineageHistory;
  /** Evolution v4: virus strains and their density fields (terrain worlds). */
  viruses?: import("./bio/virus").VirusState;
  /** Evolution v4: plasmid transfers so far. */
  plasmidTransfers?: number;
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
  /** Evolution v4: lineage history (in-process lab pane). */
  lineage?: LineageHistory;
  dominantSpeciesId?: SpeciesId;
  /** WP-30 live environment fields (shared typed arrays; read-only for renderers). */
  envFields?: import("./env/types").EnvironmentFieldsView;
};

export type AbiogenesisCommand =
  | { type: "setEnvironmentVariant"; value: EnvironmentVariantId }
  | { type: "setBackgroundImagePath"; value: string }
  | { type: "setBackgroundImageScale"; value: number }
  /**
   * `spot` (0..1, optional) picks where founders start when no x/y is given: which alkaline
   * pore in terrain worlds, where along the seabed in classic ones. The wallpaper passes a
   * random value so each new world starts somewhere new; without it the choice is fixed.
   */
  | { type: "seedProtocells"; count: number; x?: number; y?: number; spot?: number }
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
  | { type: "setWorldSize"; width: number; height: number }
  | { type: "setPopulationSoftCap"; value: number }
  /** Change one whitelisted setting while the world runs (see abiogenesis/liveSettings.ts). */
  | { type: "setSetting"; key: string; value: number };
