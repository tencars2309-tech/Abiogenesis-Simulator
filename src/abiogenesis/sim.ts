import {
  applyMovementPulse,
  addMovementFlagellum,
  activateRhythmicBeating,
  FAMILY_DEPTH,
  areSisters,
  familyOf,
  sprintOf,
  REFERENCE_SPRINT,
  wallThrust,
  canPredatorEat,
  carnivoryLevel,
  createInitialMovementTrait,
  ensureBodyOrientation,
  normalizeCarnivorousTrait,
  effectivePreySize,
  predationSuccessChance,
  updateBodyOrientation,
  type FeatureJumpResult
} from "./features";
import { SpatialGrid } from "./spatialGrid";
import { LIVE_SETTINGS, applyLiveSetting } from "./liveSettings";
import { BURROW_MIN, HOLDFAST_GRIP, expressGenome, keyDistance, normalizeGenome } from "./bio/genome";
import {
  ENZYME,
  copyHeritable,
  deriveTraits,
  featureKinds,
  founderTraits,
  mutateHeritable,
  transferTrait,
  type HeredityLimits, type V4Genetics, V4 } from "./bio/heredity";
import { METABOLISM, grazeEfficiency, metabolize, pathwayPotential } from "./bio/metabolism";
import { ENV_C, ENV_O, ENV_R, ENV_T } from "./env/fields";
import {
  MAT_BIN_WIDTH,
  MAT_MAX_HEIGHT,
  SEDIMENT_DECAY,
  SEDIMENT_CARBON,
  SEDIMENT_REDUCTANT,
  buildPoreIndex,
  createHabitatState,
  matBinCount,
  matHeightAt,
  normalizeMatBands,
  parseHexColour,
  poreAt,
  updateMats,
  type PoreIndex
} from "./env/habitat";
import { DAY_NIGHT_MODES, ambientTemperatureFor, createForcingState, dayFactorFor, stepForcing, type DayNightMode } from "./env/forcing";
import {
  ACT,
  CONTROLLER_INPUTS,
  CONTROLLER_PERIOD,
  CONTROLLER_STATE_SIZE,
  SENSE,
  controllerOutput,
  createControllerState,
  evaluateController
} from "./bio/controller";
import {
  CLASSIC_EDDY_ZONES as EDDY_ZONES,
  CLASSIC_TERRAIN_FEATURES as TERRAIN_FEATURES,
  CLASSIC_VENTS as DEFAULT_VENTS,
  type PoreSite
} from "../world/classicGeometry";
import {
  TERRARIUM_BOTTOM_SEEPS,
  TERRARIUM_EMITTERS,
  TERRARIUM_HABITAT_ZONES,
  TERRARIUM_VARIANT,
  TERRARIUM_VENTS
} from "../world/terrariumGeometry";
import {
  geometryChimneyPoint,
  geometryFloorY,
  geometryPoreSites,
  geometryTerrain,
  geometryVentBaseY,
  geometryVentChemistry,
  geometryVentMouthY,
  type Terrain,
  type TerrainProbe
} from "../world/worldGeometry";
import { mulberry32Next, mulberry32Value, random, withRandomSource } from "../runtime/rng";
import { EnvironmentFields } from "./env/fields";
import {
  EDDY_OP_STRIDE,
  TERRAIN_OP_CHANNEL,
  TERRAIN_OP_STATIC,
  TERRAIN_OP_STATIC_WAKE,
  TERRAIN_OP_STRIDE,
  buildCircleBuckets,
  buildStaticFlowGeometry,
  circleBucketIndex,
  staticFlowGeometryKey,
  type CircleBuckets,
  type StaticFlowGeometry
} from "./flowCache";
import {
  DEEP_SEA_VENT_VISUALS,
  type EnvironmentBottomSeepSpec,
  type EnvironmentFoodEmitterSpec,
  type EnvironmentVentSpec
} from "../variants/deepSeaVentVisuals/environment";
import {
  BASIN_VENT_MAP_ENVIRONMENT,
  CAVERN_VENT_MAP_ENVIRONMENT,
  ECOLOGY_VENT_MAP_ENVIRONMENT,
  IMAGE_BACKGROUND_ENVIRONMENT,
  STRATA_VENT_MAP_ENVIRONMENT,
  type ImageBackgroundEnvironmentDefinition
} from "../variants/imageBackgroundEnvironment/environment";
import {
  activeSpeciesCount,
  assignFounderSpecies,
  ensureTaxonomyState,
  extinctSpeciesCount,
  maybeAssignDaughterSpecies,
  recordArmsRaceEvent,
  recordSpeciesPredation,
  updateSpeciesStats
} from "./taxonomy";
import { speciesLabel } from "./taxonomyV4";
import { normalizeLineage } from "./lineage";
import { VIRUS, addStrain, commonestReceptor, createVirusState, deposit, exposure, normalizeVirusState, stepVirusFields, virusRandom, type VirusState } from "./bio/virus";
import { createMilestoneLog, updateMilestones } from "./milestones";
import type {
  HabitatState,
  Genome,
  MilestoneLog,
  AbiogenesisCommand,
  AbiogenesisCounters,
  AbiogenesisRenderSnapshot,
  AbiogenesisSettings,
  AbiogenesisState,
  AbiogenesisStats,
  BottomSeepEmitter,
  BottomSeepKind,
  CellFeatureKind,
  ColorGenome,
  ChemicalParticle,
  ChemicalHazeField,
  DepositCell,
  EnvironmentVariantId,
  FoodEmitter,
  FoodEmitterKind,
  FoodCloud,
  FoodCloudKind,
  FlowField,
  HabitatZone,
  HabitatZoneKind,
  Protocell,
  ProtocellDeathCause,
  ProtocellMorphology,
  SpeciesId,
  SpeciesRecord,
  TankHistoryEvent,
  TraitVector,
  UpgradeType,
  Vent, GenusRecord } from "./state";
import { shapeProtocell } from "./state";

const DEFAULT_SETTINGS: AbiogenesisSettings = {
  environmentVariant: "classic",
  backgroundImagePath: IMAGE_BACKGROUND_ENVIRONMENT.backgroundImagePath,
  backgroundImageScale: 1,
  worldWidth: 1280,
  worldHeight: 720,
  flowFieldWidth: 120,
  flowFieldHeight: 70,
  paused: false,
  simulationSpeedMultiplier: 1,
  maxSimStepsPerFrame: 25,
  ventOutput: 1,
  offscreenFoodInflow: 0,
  denseFoodFraction: 0.25,
  oceanSwell: 0.34,
  bottomCurrentStrength: 1,
  eddyStrength: 1,
  foodFlowCoupling: 1,
  cellFlowCoupling: 0.28,
  evolutionaryJumpRate: 0.008,
  baseMutationRate: 0.18,
  metabolicSizeExponent: 2.25,
  divisionSizeExponent: 2,
  // About once every half hour at normal speed (60 ticks/s); the founder cell is the one at the start.
  // Was 1 / 4000 (about once a minute), which kept new lineages popping up all the time.
  abiogenesisRate: 1 / 108_000,
  populationSoftCap: 2500,
  crowdingCostStrength: 1.5,
  parasiteKeyTolerance: 4,
  // Off in evolution v3 (owner's call, 2026-11-18): transfer handed whole flagella to
  // neighbours and short-cut the gradual filopodium-to-swimmer path. The lab can turn it on.
  horizontalTransferRate: 0,
  endosymbiosisChance: 0.0004,
  forcingEnabled: true,
  dayNightMode: "sim",
  dayLengthTicks: 216_000,
  ventDriftStrength: 0.35,
  marineSnowRate: 0.02,
  habitatEnabled: true,
  replicationFoodTarget: 10,
  founderProtocellEnergy: 40,
  maxProtocellEnergy: 100,
  passiveEnergyDecay: 0.0025,
  carnivoreEnergyDecayMultiplier: 2,
  startingProtocellEnergy: 40,
  baseMetabolicRate: 0.0025,
  foodEnergyValue: 12,
  foodToDivide: 10,
  minEnergyToDivide: 100,
  divisionEnergyCost: 20,
  flagellumMaintenanceCost: 0.0015,
  movementImpulseCostMultiplier: 0.8,
  movementMinImpulseCost: 0.05,
  predatorMetabolicMultiplier: 2,
  predatorFixedMaintenanceCost: 0.003,
  predatorAttackCost: 2,
  predatorDigestionEfficiency: 0.55,
  predatorMinEnergyGain: 1,
  predatorDivisionCostMultiplier: 1.5,
  maxPredatorLevel: 5,
  predatorLevelEnergyCostIncrease: 0.5,
  predatorMinCostMultiplier: 0.3,
  predatorCostEfficiencyMutationStep: 0.04,
  predatorLevelUpChance: 0.013333,
  predatorLevelDownChance: 0.04,
  maxCellWallLevel: 5,
  maxLyticBreachLevel: 5,
  cellWallDivisionCostPerLevel: 25,
  lyticBreachDivisionCostPerLevel: 25,
  cellWallMaintenanceCostPerLevel: 0.0015,
  lyticBreachMaintenanceCostPerLevel: 0.0015,
  armsRaceMinCostMultiplier: 0.7,
  armsRaceCostEfficiencyMutationStep: 0.04,
  cellWallInitialMutationChance: 0.002,
  cellWallLevelUpChance: 0.06,
  cellWallLevelDownChance: 0.06,
  lyticBreachInitialMutationChance: 0.002,
  // Arms race: a breach climbs as readily as a wall (was 0.02, three times likelier to drop a level
  // than gain one, so predators almost never answered walled prey and walls swept the prey).
  lyticBreachLevelUpChance: 0.06,
  lyticBreachLevelDownChance: 0.06,
  // Two ways for prey to survive a predator that cost against each other: armour (a wall, which
  // also weighs the cell down) and speed (escape from slower predators). See escapeFactor.
  evasionStrength: 0.6,
  wallDrag: 0.15,
  failedPredationEnergyCost: 0.5,
  maxParasiteLevel: 3,
  maxParasiteResistance: 3,
  parasiteMaintenanceCostPerLevel: 0.0035,
  parasiteResistanceMaintenanceCostPerLevel: 0.0012,
  parasiteDivisionCostPerLevel: 18,
  parasiteResistanceDivisionCostPerLevel: 8,
  parasiteSiphonRate: 0.035,
  parasiteSiphonEfficiency: 0.65,
  parasiteMinHostEnergy: 3,
  parasiteLevelUpChance: 0.025,
  parasiteLevelDownChance: 0.04,
  parasiteResistanceInitialMutationChance: 0.002,
  parasiteResistanceLevelUpChance: 0.05,
  parasiteResistanceLevelDownChance: 0.05,
  foodCloudsEnabled: true,
  foodCloudActivationParticleCount: 3000,
  foodCloudMergeThreshold: 30,
  foodCloudMaxRadius: 80,
  foodCloudAbsorptionRate: 0.035,
  foodCloudFlowCoupling: 0.25,
  foodCloudDamping: 0.96,
  foodCloudDiffusionRate: 0.002,
  foodCloudMinEnergy: 1,
  foodCloudVisualSpeckles: 18,
  visibleFoodParticleBudget: 5000,
  secondaryEmittersEnabled: true,
  secondaryEmitterOutputMultiplier: 1,
  bottomSeepsEnabled: true,
  bottomSeepOutput: 1,
  chemicalHazeEnabled: true,
  chemicalHazeAbsorptionRate: 0.015,
  chemicalHazeDecayRate: 0.001,
  chemicalHazeDiffusionRate: 0.05,
  chemicalHazeRenderOpacity: 0.18,
  chemicalHazeVentFraction: 0.5,
  chemicalHazeSeepFraction: 0.7,
  speciesDivergenceThreshold: 1.5,
  speciesExtinctionGraceTicks: 300,
  speciesStatsUpdateInterval: 60,
  maxHistoryEvents: 500,
  environmentFieldsEnabled: true
};

const DEFAULT_HABITAT_ZONES: HabitatZone[] = [
  {
    id: "central_vent_core",
    kind: "ventCore",
    x: 0.49,
    y: 0.68,
    radius: 0.13,
    flowMultiplier: 1.08,
    foodRetention: -0.08,
    depositBias: 0.78,
    turbulence: 0.22
  },
  {
    id: "central_plume_edge",
    kind: "plumeEdge",
    x: 0.54,
    y: 0.56,
    radius: 0.2,
    flowMultiplier: 0.96,
    foodRetention: 0.12,
    depositBias: 0.9,
    swirlStrength: 0.012,
    turbulence: 0.08
  },
  {
    id: "left_deposit_basin",
    kind: "basin",
    x: 0.2,
    y: 0.89,
    radius: 0.15,
    flowMultiplier: 0.66,
    foodRetention: 0.34,
    depositBias: 1.85
  },
  {
    id: "center_right_deposit_basin",
    kind: "basin",
    x: 0.6,
    y: 0.89,
    radius: 0.17,
    flowMultiplier: 0.7,
    foodRetention: 0.3,
    depositBias: 1.65
  },
  {
    id: "far_right_pocket",
    kind: "basin",
    x: 0.8,
    y: 0.9,
    radius: 0.13,
    flowMultiplier: 0.72,
    foodRetention: 0.24,
    depositBias: 1.45
  },
  {
    id: "left_sheltered_pocket",
    kind: "shelter",
    x: 0.28,
    y: 0.77,
    radius: 0.13,
    flowMultiplier: 0.5,
    foodRetention: 0.2,
    depositBias: 1.14
  },
  {
    id: "central_right_fast_channel",
    kind: "channel",
    x: 0.65,
    y: 0.76,
    radius: 0.14,
    flowMultiplier: 1.16,
    foodRetention: -0.24,
    depositBias: 0.55,
    channelDirection: -0.55,
    channelStrength: 0.048
  },
  {
    id: "midwater_particle_trap",
    kind: "eddy",
    x: 0.42,
    y: 0.62,
    radius: 0.17,
    flowMultiplier: 0.92,
    foodRetention: 0.24,
    depositBias: 1.16,
    swirlStrength: 0.03
  },
  {
    id: "upper_open_water_drift",
    kind: "openWater",
    x: 0.5,
    y: 0.32,
    radius: 0.38,
    flowMultiplier: 1.04,
    foodRetention: -0.12,
    depositBias: 0.82
  }
];

const DEFAULT_EMITTER_SPECS: EnvironmentFoodEmitterSpec[] = [
  { id: "microstack_left_cluster", kind: "microStack", x: 0.345, parentVentIndex: 3, output: 0.28, flowStrength: 0.38, direction: -Math.PI / 2 - 0.16, spread: 24, denseFraction: 0.32, activity: 0.72, pulseCoupling: 0.62 },
  { id: "microstack_central_base", kind: "microStack", x: 0.535, parentVentIndex: 1, output: 0.34, flowStrength: 0.44, direction: -Math.PI / 2 + 0.08, spread: 28, denseFraction: 0.3, activity: 0.78, pulseCoupling: 0.7 },
  { id: "microstack_right_cluster", kind: "microStack", x: 0.82, parentVentIndex: 7, output: 0.24, flowStrength: 0.34, direction: -Math.PI / 2 + 0.24, spread: 22, denseFraction: 0.34, activity: 0.64, pulseCoupling: 0.58 },
  { id: "left_basin_seep", kind: "diffuseSeep", x: 0.17, output: 0.06, flowStrength: 0.04, direction: -Math.PI / 2 - 0.06, spread: 42, denseFraction: 0.58, activity: 0.5, pulseCoupling: 0.12 },
  { id: "left_alcove_seep", kind: "diffuseSeep", x: 0.27, output: 0.04, flowStrength: 0.03, direction: -Math.PI / 2 + 0.18, spread: 38, denseFraction: 0.5, activity: 0.46, pulseCoupling: 0.1 },
  { id: "central_basin_seep", kind: "diffuseSeep", x: 0.49, output: 0.09, flowStrength: 0.06, direction: -Math.PI / 2, spread: 52, denseFraction: 0.62, activity: 0.58, pulseCoupling: 0.18 },
  { id: "center_right_basin_seep", kind: "diffuseSeep", x: 0.62, output: 0.07, flowStrength: 0.05, direction: -Math.PI / 2 + 0.12, spread: 46, denseFraction: 0.56, activity: 0.52, pulseCoupling: 0.16 },
  { id: "right_pocket_seep", kind: "diffuseSeep", x: 0.78, output: 0.06, flowStrength: 0.04, direction: -Math.PI / 2 - 0.1, spread: 44, denseFraction: 0.58, activity: 0.5, pulseCoupling: 0.14 },
  { id: "far_right_seep", kind: "diffuseSeep", x: 0.9, output: 0.04, flowStrength: 0.03, direction: -Math.PI / 2 + 0.06, spread: 34, denseFraction: 0.52, activity: 0.44, pulseCoupling: 0.1 }
];

const DEFAULT_BOTTOM_SEEP_SPECS: EnvironmentBottomSeepSpec[] = [
  { id: "left_basin_crack", kind: "crackSeep", x: 0.105, x2: 0.275, output: 0.15, spread: 36, flowStrength: 0.06, denseFraction: 0.64, floatyFraction: 0.12, hazeFraction: 0.24, activity: 0.72, pulsePhase: 0.4 },
  { id: "central_basin_crack", kind: "crackSeep", x: 0.405, x2: 0.585, output: 0.19, spread: 42, flowStrength: 0.075, denseFraction: 0.68, floatyFraction: 0.08, hazeFraction: 0.24, activity: 0.8, pulsePhase: 2.1 },
  { id: "central_foot_branch_crack", kind: "crackSeep", x: 0.535, x2: 0.69, output: 0.14, spread: 34, flowStrength: 0.055, denseFraction: 0.6, floatyFraction: 0.12, hazeFraction: 0.28, activity: 0.68, pulsePhase: 3.2 },
  { id: "right_pocket_crack", kind: "crackSeep", x: 0.735, x2: 0.91, output: 0.13, spread: 32, flowStrength: 0.05, denseFraction: 0.58, floatyFraction: 0.14, hazeFraction: 0.28, activity: 0.66, pulsePhase: 4.2 },
  { id: "left_shelf_diffuse_band", kind: "diffuseSeepBand", x: 0.21, x2: 0.34, output: 0.045, spread: 78, flowStrength: 0.02, denseFraction: 0.18, floatyFraction: 0.1, hazeFraction: 0.72, activity: 0.5, pulsePhase: 1.2 },
  { id: "center_right_diffuse_band", kind: "diffuseSeepBand", x: 0.58, x2: 0.72, output: 0.055, spread: 92, flowStrength: 0.024, denseFraction: 0.2, floatyFraction: 0.1, hazeFraction: 0.7, activity: 0.54, pulsePhase: 3.3 },
  { id: "far_right_diffuse_band", kind: "diffuseSeepBand", x: 0.84, x2: 0.95, output: 0.035, spread: 64, flowStrength: 0.018, denseFraction: 0.16, floatyFraction: 0.1, hazeFraction: 0.74, activity: 0.46, pulsePhase: 5.4 },
  { id: "vent_foot_micro_1", kind: "microSeep", x: 0.36, output: 0.08, spread: 15, flowStrength: 0.055, denseFraction: 0.36, floatyFraction: 0.3, hazeFraction: 0.34, activity: 0.62, pulsePhase: 0.9 },
  { id: "vent_foot_micro_2", kind: "microSeep", x: 0.47, output: 0.1, spread: 17, flowStrength: 0.065, denseFraction: 0.4, floatyFraction: 0.28, hazeFraction: 0.32, activity: 0.68, pulsePhase: 2.9 },
  { id: "vent_foot_micro_3", kind: "microSeep", x: 0.55, output: 0.09, spread: 16, flowStrength: 0.06, denseFraction: 0.38, floatyFraction: 0.3, hazeFraction: 0.32, activity: 0.62, pulsePhase: 4.7 },
  { id: "right_slope_micro_1", kind: "microSeep", x: 0.68, output: 0.065, spread: 13, flowStrength: 0.045, denseFraction: 0.34, floatyFraction: 0.32, hazeFraction: 0.34, activity: 0.56, pulsePhase: 1.8 },
  { id: "right_slope_micro_2", kind: "microSeep", x: 0.79, output: 0.055, spread: 12, flowStrength: 0.04, denseFraction: 0.32, floatyFraction: 0.32, hazeFraction: 0.36, activity: 0.52, pulsePhase: 3.9 },
  { id: "left_alcove_micro", kind: "microSeep", x: 0.27, output: 0.055, spread: 12, flowStrength: 0.038, denseFraction: 0.32, floatyFraction: 0.28, hazeFraction: 0.4, activity: 0.5, pulsePhase: 5.9 }
];

/** Where the smoker mound's plumes rise (fraction of the world width): the hub of the terrarium's circulation. */
const TERRARIUM_PLUME_CENTRE = 0.46;
/** The sediment holds about this fraction of the population cap before it is crowded. */
const MUD_SHARE_OF_CAP = 0.2;
const DEPOSIT_CELL_COUNT = 160;
const SETTLED_PARTICLE_COMPACTION_START = 700;
const FLOW_FIELD_UPDATE_INTERVAL_TICKS = 3;
const DEPOSIT_UPTAKE_RATE = 0.022;
const FRESH_FOOD_TICKS = 240;
/** Ecology update: default share of drifting food dissolving into organic carbon per tick (half-life ~580 ticks). */
export const FOOD_DISSOLVE_RATE = 0.0012;
/**
 * Ecology update: vent food in terrain worlds (classic keeps 1). At 1, chemosynthesizers that
 * evolve fade out (grazing on recycled and vent food pays more); at 0.35 they hold 3-5% of the
 * world, light-feeders still spread, and the population stays stable (runs K and inv2, 2026-11-19).
 */
export const TERRAIN_FOOD_SUPPLY = 0.35;
/** Food web overhaul, direction A (settings.producerFirst; docs/FOOD_WEB_HANDOFF.md). */
export const PRODUCER = {
  /** Vent, seep and snow food in a producer-first world, times `foodSupply`: scarce abiotic organics. */
  abioticFood: 0.05,
  /**
   * Ambient oxidant for chemosynthesis in a producer-first world (METABOLISM.chemolithAmbientOxidant
   * is 0.08). The first chemical feeders ran H2 against CO2, which Archean seawater held in excess,
   * so the reaction is limited by reductant: it pays at the pores and fades with the plume, and the
   * world's primary production is the vents' reductant flux.
   */
  ambientOxidant: 0.5,
  /**
   * Energy per tick for a perfect chemical feeder in ideal water in a producer-first world
   * (METABOLISM.chemolithRate is 0.25). On the terrace a cell sits in reductant of about 0.2, so at
   * 0.25 a founder (strength 0.3) doubled once per 10,000 ticks and one seed in three died out
   * (runs/fw/AB-s*, 2026-12-04). Each unit of reductant still yields the same energy, so the vents'
   * reductant flux caps the world's production.
   */
  chemolithRate: 1,
  /** Share of a producer's chemistry and light income leaked as dissolved carbon (when carbon is not a currency). */
  exudate: 0.15
} as const;
/** Food web overhaul, direction B (settings.carbonCurrency). Carbon is counted in food-energy units. */
export const CARBON = {
  /** Carbon a founder-sized cell must gather to divide (times its size factor). */
  quota: 40,
  /**
   * Carbon fixed per tick by a full-strength chemistry or light pathway (founder size). At 0.03 a
   * founder (strength 0.3) in good water filled its energy in 3,000 ticks and then waited 2,000
   * more for carbon; at 0.06 the two take about as long, and stronger producers are energy-limited.
   */
  fixRate: 0.06,
  /** Energy spent per unit of carbon fixed from CO2. */
  fixCost: 0.75,
  /** A cell only fixes carbon with energy above this share of its maximum. */
  reserve: 0.25,
  /** Share of fixed carbon that leaks into the water as dissolved organics. */
  exudate: 0.15
} as const;
/** Evolution v4 genetics defaults in terrain worlds (classic: all 0). See docs/EVOLUTION_V4_PLAN.md. */
/** Evolution v4 virus defaults in terrain worlds (classic: off). See src/abiogenesis/bio/virus.ts. */
export const VIRUS_DEFAULTS = {
  infectivity: 0.02,
  originRate: 1 / 15000,
  latentTicks: 300
} as const;
export const V4_DEFAULTS = {
  // Half of new chemistry pathways arise silent, half weak and working: with every one silent
  // (1), the old gradual climb was lost and the chemosynthesis waves it gave stopped (run L).
  geneDuplication: 0.5,
  dormantWakeRate: 0.01,
  // A woken gene makes a mixed feeder that pays only where its resource is rich; becoming a
  // specialist then needs grazing to go silent before selection removes the lineage (run L: at
  // 0.004 hundreds of cells carried silent light genes and none became light-feeders).
  geneSilenceRate: 0.01,
  stepSizeEvolution: 0.15,
  // Mixed feeders are few and short-lived, so a regulator must arise often to be tried at all.
  switchingJumpRate: 0.02,
  plasmidJumpRate: 0.002,
  plasmidSpread: 0.001
} as const;
/**
 * Ecology update, the road to predation: a grazer with a weak engulfing pathway (below the
 * predator threshold, 1 / maxPredatorLevel) can now and then swallow a much smaller neighbour.
 * The stronger its engulfing, the bigger the prey it can take and the likelier it succeeds, so
 * selection can push engulfing up step by step until the lineage becomes a true predator.
 */
export const SCAVENGE = {
  /** Engulfing below this does nothing. */
  minEngulf: 0.05,
  /** Attempts per tick (only for cells with weak engulfing; it costs a neighbour search). */
  attemptRate: 0.08,
  /** Prey must be smaller than the engulfer's size x (sizeBase + engulf x sizePerEngulf). */
  sizeBase: 0.5,
  sizePerEngulf: 1.5,
  /** Success chance at the predator threshold (scales linearly with engulfing below it). */
  successAtThreshold: 0.6,
  /** Energy lost on a failed attempt. */
  failCost: 0.25
} as const;
/** A particle that has dissolved below this energy is gone (the rest dissolves too). */
const FOOD_DISSOLVED_MIN = 0.05;
const FOOD_WEIGHT_TRANSITION_TICKS = 420;
const VOLCANIC_EVENT_DURATION = 250;
const MEMBRANE_POINT_COUNT = 16;
const FOUNDER_SIZE = 3.7;
const MIN_PROTOCELL_SIZE = 2.25;
const MAX_PROTOCELL_SIZE = 7.4;

/**
 * Energy income by source (diagnostics only: `sim.income`, cumulative cell energy gained,
 * after assimilation, before any clamp at a full store). Never saved, never read by the
 * sim, draws no random numbers, so it cannot change a run.
 */
export const INCOME = {
  particle: 0,
  cloud: 1,
  haze: 2,
  deposit: 3,
  prey: 4,
  parasite: 5,
  chemolith: 6,
  photo: 7,
  osmotroph: 8,
  /** Oxygen damage (a loss, stored positive). */
  oxygen: 9,
  count: 10
} as const;
export const INCOME_NAMES = ["particle", "cloud", "haze", "deposit", "prey", "parasite", "chemolith", "photo", "osmotroph", "oxygen"] as const;
const MOVEMENT_IMPULSE_SCALE = 18;
// WP-70: the most buoyant cells can be neutrally or slightly positively buoyant
// (gas vesicles, lipids), so plankton can evolve; before, every cell sank.
const MIN_SINK_RATE = -0.008;
const MAX_SINK_RATE = 0.21;
const STARVING_ENERGY_THRESHOLD = 20;
const FOUNDER_COLOR_GENOME: ColorGenome = { r: 255, g: 255, b: 255 };
const COLOR_CHANNEL_MUTATION_CHANCE = 0.16;
const COLOR_CHANNEL_MUTATION_STEP = 4;
const COLOR_INNOVATION_SHIFT_MULTIPLIER = 4;
const MIN_COLOR_CHANNEL = 45;
const MAX_COLOR_CHANNEL = 255;

type FlowSample = { vx: number; vy: number };
type HabitatSample = {
  kind: HabitatZoneKind;
  id: string;
  flowMultiplier: number;
  foodRetention: number;
  depositBias: number;
  turbulence: number;
  vx: number;
  vy: number;
};
type EmitterFlowInfluence = {
  kind: FoodEmitterKind | BottomSeepKind;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  spreadSq: number;
  rangeSq: number;
  strengthBase: number;
  sideSway: number;
};

type VentSpec = EnvironmentVentSpec;
type FoodEmitterSpec = EnvironmentFoodEmitterSpec;
type BottomSeepSpec = EnvironmentBottomSeepSpec;

export type EnvironmentSimulationPack = {
  id: EnvironmentVariantId;
  imageMapped: boolean;
  vents: readonly VentSpec[];
  emitterSpecs: readonly FoodEmitterSpec[];
  bottomSeepSpecs: readonly BottomSeepSpec[];
  habitatZones: readonly HabitatZone[];
  hazeOpacity: number;
  imageEnvironment?: ImageBackgroundEnvironmentDefinition;
};

function imageMappedSimulationPack(
  environment: ImageBackgroundEnvironmentDefinition
): EnvironmentSimulationPack {
  return {
    id: environment.id,
    imageMapped: true,
    vents: environment.vents,
    emitterSpecs: environment.emitterSpecs,
    bottomSeepSpecs: environment.bottomSeepSpecs,
    habitatZones: environment.habitatZones,
    hazeOpacity: environment.hazeOpacity,
    imageEnvironment: environment
  };
}

const ENVIRONMENT_SIMULATION_PACKS: Readonly<Record<EnvironmentVariantId, EnvironmentSimulationPack>> = {
  classic: {
    id: "classic",
    imageMapped: false,
    vents: DEFAULT_VENTS,
    emitterSpecs: DEFAULT_EMITTER_SPECS,
    bottomSeepSpecs: DEFAULT_BOTTOM_SEEP_SPECS,
    habitatZones: DEFAULT_HABITAT_ZONES,
    hazeOpacity: DEFAULT_SETTINGS.chemicalHazeRenderOpacity
  },
  deepSeaVentVisuals: {
    id: DEEP_SEA_VENT_VISUALS.id,
    imageMapped: false,
    vents: DEEP_SEA_VENT_VISUALS.vents,
    emitterSpecs: DEEP_SEA_VENT_VISUALS.emitterSpecs,
    bottomSeepSpecs: DEEP_SEA_VENT_VISUALS.bottomSeepSpecs,
    habitatZones: DEEP_SEA_VENT_VISUALS.habitatZones,
    hazeOpacity: DEEP_SEA_VENT_VISUALS.hazeOpacity
  },
  imageBackground: imageMappedSimulationPack(IMAGE_BACKGROUND_ENVIRONMENT),
  basinVentMap: imageMappedSimulationPack(BASIN_VENT_MAP_ENVIRONMENT),
  ecologyVentMap: imageMappedSimulationPack(ECOLOGY_VENT_MAP_ENVIRONMENT),
  cavernVentMap: imageMappedSimulationPack(CAVERN_VENT_MAP_ENVIRONMENT),
  strataVentMap: imageMappedSimulationPack(STRATA_VENT_MAP_ENVIRONMENT),
  // A vent field with solid relief: shelf, cave, smoker mound, trench, alkaline terrace.
  terrarium: {
    id: TERRARIUM_VARIANT,
    imageMapped: false,
    vents: TERRARIUM_VENTS,
    emitterSpecs: TERRARIUM_EMITTERS,
    bottomSeepSpecs: TERRARIUM_BOTTOM_SEEPS,
    habitatZones: TERRARIUM_HABITAT_ZONES,
    hazeOpacity: DEFAULT_SETTINGS.chemicalHazeRenderOpacity
  }
};

// A Map, not `PACKS[variant]`: a variant string read from a save (JSON.parse, structured
// clone) is not internalized, and V8 deoptimises any function that inlines a keyed
// property load with such a key, on every call. In a loaded world that made the
// per-cell flow sampler run unoptimised (about 2x slower per cell).
const ENVIRONMENT_SIMULATION_PACK_MAP = new Map<string, EnvironmentSimulationPack>(Object.entries(ENVIRONMENT_SIMULATION_PACKS));

export function resolveEnvironmentSimulationPack(
  variant: EnvironmentVariantId
): EnvironmentSimulationPack {
  return ENVIRONMENT_SIMULATION_PACK_MAP.get(variant) as EnvironmentSimulationPack;
}

export function isImageMappedEnvironmentVariant(variant: EnvironmentVariantId): boolean {
  return resolveEnvironmentSimulationPack(variant).imageMapped;
}

function usesImageMappedEnvironment(settings: AbiogenesisSettings): boolean {
  return isImageMappedEnvironmentVariant(settings.environmentVariant);
}

function isStrataVentMap(settings: AbiogenesisSettings): boolean {
  return settings.environmentVariant === "strataVentMap";
}

function imageEnvironmentFor(settings: AbiogenesisSettings): ImageBackgroundEnvironmentDefinition {
  return resolveEnvironmentSimulationPack(settings.environmentVariant).imageEnvironment ?? IMAGE_BACKGROUND_ENVIRONMENT;
}

function activeVentSpecs(settings: AbiogenesisSettings): readonly VentSpec[] {
  return resolveEnvironmentSimulationPack(settings.environmentVariant).vents;
}

function activeEmitterSpecs(settings: AbiogenesisSettings): readonly FoodEmitterSpec[] {
  return resolveEnvironmentSimulationPack(settings.environmentVariant).emitterSpecs;
}

function activeBottomSeepSpecs(settings: AbiogenesisSettings): readonly BottomSeepSpec[] {
  return resolveEnvironmentSimulationPack(settings.environmentVariant).bottomSeepSpecs;
}

function activeHabitatZones(settings: AbiogenesisSettings): readonly HabitatZone[] {
  return resolveEnvironmentSimulationPack(settings.environmentVariant).habitatZones;
}

export class AbiogenesisSim {
  state: AbiogenesisState;
  settings: AbiogenesisSettings;
  private readonly foodGrid = new SpatialGrid<ChemicalParticle>(24);
  private readonly foodCloudGrid = new SpatialGrid<FoodCloud>(96);
  private readonly cellGrid = new SpatialGrid<Protocell>(34);
  private readonly neighbourScratch: Protocell[] = [];
  private readonly foodFlowScratch: FlowSample = { vx: 0, vy: 0 };
  private readonly foodCloudMergeBuckets = new Map<number, ChemicalParticle[]>();
  private readonly foodCloudMergeBucketPool: ChemicalParticle[][] = [];
  private readonly foodCloudMergeScratch: ChemicalParticle[] = [];
  private ventSpecs: readonly VentSpec[] = DEFAULT_VENTS;
  private foodEmitBudgets: number[] = [];
  private secondaryEmitterBudgets: number[] = [];
  private bottomSeepBudgets: number[] = [];
  private chemicalHazeScratch: number[] = [];
  private ventTargetTimers: number[] = [];
  private offscreenFoodBudget = 0;
  private volcanicEventTimer = 0;
  private foodCloudMergeTimer = 0;
  private statsRefreshTimer = 0;
  private flowFieldUpdateAccumulator = 0;
  private flowFieldNeedsRefresh = true;
  private loggedImageSourceMapping = false;
  private staticFlowGeometry: StaticFlowGeometry | null = null;
  private ventLiftY = new Float64Array(0);
  private ventLiftMouthX = new Float64Array(0);
  private ventLiftDirection = new Float64Array(0);
  private ventLiftRadiusSpread = new Float64Array(0);
  private ventLiftActivity = new Float64Array(0);
  private ventLiftJet = new Float64Array(0);
  private ventLiftFlowScale = 1;
  private readonly protocellFlowScratch: FlowSample = { vx: 0, vy: 0 };
  private readonly protocellSwellScratch: FlowSample = { vx: 0, vy: 0 };
  private cellSwellGrid = { worldWidth: -1, worldHeight: -1, tick: -1, width: 0, height: 0, vx: new Float32Array(0), vy: new Float32Array(0) };
  private cellFloorTable = new Float32Array(0);
  private cellFloorKey = "";
  private cellFloorWidth = -1;
  private cellFloorHeight = -1;
  private cellFloorVariant = "";
  private poreSites: PoreSite[] = [];
  /** Pores where life can begin (the alkaline towers in the terrarium; every pore otherwise). */
  private originPores: PoreSite[] = [];
  private poreIndex: PoreIndex | null = null;
  private terrain: Terrain | null = null;
  private terrainWidth = -1;
  private terrainHeight = -1;
  private terrainVariant = "";
  private readonly terrainProbe: TerrainProbe = { d: 0, nx: 0, ny: -1 };
  private anchoredScratch = new Uint16Array(0);
  /** WP-42: graze efficiency of the cell currently feeding. */
  private grazeScale = 1;
  /** Energy income by source (INCOME), cumulative; diagnostics only. */
  readonly income = new Float64Array(INCOME.count);
  /**
   * Diagnostics only (probes set it; never saved, never read by the sim): when set, each cell's
   * income is added here by cell id, [grazing (particles, clouds, haze, deposit), chemolith,
   * photo, osmotroph, prey]. Adds nothing to cells, so runs are unchanged.
   */
  incomeByCell: Map<number, Float64Array> | undefined = undefined;
  private cellIncome(id: number): Float64Array {
    const byCell = this.incomeByCell!;
    let row = byCell.get(id);
    if (!row) byCell.set(id, (row = new Float64Array(5)));
    return row;
  }
  /** WP-56: render events since the last snapshot, flat [type, x, y, value] records (see SIM_EVENT). */
  private readonly eventBuffer: number[] = [];

  /** WP-56: record a visual event for the renderer (capped; oldest dropped first). */
  private emitEvent(type: number, x: number, y: number, value = 0): void {
    if (this.eventBuffer.length >= MAX_PENDING_EVENTS * 4) this.eventBuffer.splice(0, 4);
    this.eventBuffer.push(type, x, y, value);
  }
  private readonly milestoneEnv = {
    meanOxygen: (): number =>
      this.settings.environmentFieldsEnabled === false ? 0 : this.envFields.meanIn(ENV_O, 0, 0, this.settings.worldWidth, this.settings.worldHeight)
  };
  private readonly envGradientScratch = { x: 0, y: 0 };
  private readonly controllerInputs = new Float64Array(CONTROLLER_INPUTS);
  private readonly colonyScratch = new Map<number, { n: number; x: number; y: number; vx: number; vy: number; energy: number; size: number }>();
  private poreSiteKey = "";
  /** WP-44: crowding stress multiplier on upkeep, refreshed once per tick. */
  private crowdingMultiplier = 1;
  /** The jump (if any) of the daughter createInheritedCell made last. */
  private lastJump: FeatureJumpResult | null = null;
  /** Crowding stress for buried cells, from last tick's buried count against the sediment's share of the cap. */
  private mudCrowdingMultiplier = 1;
  private buriedThisTick = 0;
  private readonly randomSource = (): number => this.nextRandom();
  /** WP-30 chemistry fields (T, R, O, C, light). Read-only consumers of flow; see env/fields.ts. */
  envFields: EnvironmentFields;

  constructor(options: Partial<AbiogenesisSettings> = {}, randomSeed = createSimulationRandomSeed()) {
    this.settings = { ...DEFAULT_SETTINGS, ...options };
    this.ventSpecs = activeVentSpecs(this.settings);
    const seed = normalizeRandomWord(randomSeed, 1);
    const initialRandom = createSimulationRandomCursor(seed);
    this.state = withScopedMathRandom(
      initialRandom.next,
      () => createInitialState(this.settings, seed, initialRandom.state)
    );
    this.state.randomState = initialRandom.state;
    this.envFields = new EnvironmentFields(this.settings, this.state.flowField);
    this.withRandom(() => {
      this.resetVentRuntimeState();
      this.secondaryEmitterBudgets = this.state.foodEmitters.map(() => 0);
      this.bottomSeepBudgets = this.state.bottomSeeps.map(() => 0);
      this.chemicalHazeScratch = Array.from({ length: this.state.chemicalHaze.width * this.state.chemicalHaze.height }, () => 0);
      ensureTaxonomyState(this.state, this.settings);
      this.logImageSourceMappingOnce("constructor");
      this.captureRuntimeState();
    });
  }

  step(dt: number): void {
    this.withRandom(() => this.stepWithSimulationRandom(dt));
  }

  private stepWithSimulationRandom(dt: number): void {
    if (this.settings.paused || dt <= 0) return;

    this.state.elapsedTicks += dt;
    if (this.volcanicEventTimer > 0) this.volcanicEventTimer = Math.max(0, this.volcanicEventTimer - dt);
    this.applyForcing(dt);
    this.updateVents(dt);
    this.maybeUpdateFlowField(dt);
    this.envFields.step(this.state, this.settings, dt);
    this.spawnFood(dt);
    this.mergeDenseFoodIntoClouds(dt);
    this.updateFood(dt);
    this.decaySediment(dt);
    this.updateFoodClouds(dt);
    this.updateChemicalHaze(dt);
    this.rebuildSpatialGrids();
    this.updateUpgradeParticles(dt);
    this.updateProtocells(dt);
    this.stepViruses(dt);
    this.maybeSpontaneousOrigin(dt);
    for (const _milestone of updateMilestones(this.state, this.milestoneEnv)) this.emitEvent(SIM_EVENT.milestone, -1, -1, this.state.milestones?.log.length ?? 0);
    updateSpeciesStats(this.state, this.settings);
    this.statsRefreshTimer -= dt;
    if (this.statsRefreshTimer <= 0) {
      this.state.stats = this.getStats();
      this.statsRefreshTimer = 12;
    }
    this.captureRuntimeState();
  }

  getRenderSnapshot(): AbiogenesisRenderSnapshot {
    return {
      vents: this.state.vents,
      foodEmitters: this.state.foodEmitters,
      bottomSeeps: this.state.bottomSeeps,
      foodParticles: this.state.chemicalParticles,
      foodClouds: this.state.foodClouds,
      deposits: this.state.depositCells,
      protocells: this.state.protocells,
      upgradeParticles: this.state.upgradeParticles,
      habitatZones: this.state.habitatZones,
      chemicalHaze: this.state.chemicalHaze,
      flowField: this.state.flowField,
      stats: this.state.stats,
      settings: this.settings,
      time: this.state.elapsedTicks,
      species: this.state.species,
      historyEvents: this.state.historyEvents,
      milestones: this.state.milestones?.log,
      lineage: this.state.lineage,
      dominantSpeciesId: this.state.dominantSpeciesId,
      envFields: this.envFields,
      events: this.drainEvents()
    };
  }

  /** Events since the previous render snapshot (each snapshot drains them). */
  private drainEvents(): Float32Array {
    const events = Float32Array.from(this.eventBuffer);
    this.eventBuffer.length = 0;
    return events;
  }

  getSnapshot(): AbiogenesisRenderSnapshot {
    const state = cloneState(this.state);
    return {
      vents: state.vents,
      foodEmitters: state.foodEmitters,
      bottomSeeps: state.bottomSeeps,
      foodParticles: state.chemicalParticles,
      foodClouds: state.foodClouds,
      deposits: state.depositCells,
      protocells: state.protocells,
      upgradeParticles: state.upgradeParticles,
      habitatZones: state.habitatZones,
      chemicalHaze: state.chemicalHaze,
      flowField: state.flowField,
      stats: state.stats,
      settings: state.settings,
      time: state.elapsedTicks,
      species: state.species,
      historyEvents: state.historyEvents,
      dominantSpeciesId: state.dominantSpeciesId
    };
  }

  getStateSnapshot(): AbiogenesisState {
    this.captureRuntimeState();
    this.state.env = this.envFields.serialize();
    return cloneState(this.state);
  }

  getSerializableSnapshot(): AbiogenesisState {
    return this.getStateSnapshot();
  }

  ClearCurrentSimulation(): void {
    this.clearCurrentSimulation();
  }

  clearCurrentSimulation(): void {
    this.withRandom(() => {
      const { randomSeed, randomState } = this.state;
      this.state = createInitialState(this.settings, randomSeed, randomState);
      ensureTaxonomyState(this.state, this.settings);
      this.rebuildRuntimeFromState("clear");
    });
    this.envFields.reset(this.settings, this.state.flowField);
  }

  RebuildSimulationFromState(state: Partial<AbiogenesisState>): void {
    this.rebuildSimulationFromState(state);
  }

  rebuildSimulationFromState(state: Partial<AbiogenesisState>): void {
    assertLoadableStateShape(state);

    const candidateSettings = normalizeLoadedSettings(state.settings);
    const loadedRandom = normalizeLoadedRandomState(state);
    const randomCursor = createSimulationRandomCursor(loadedRandom.randomState);
    const candidateState = withScopedMathRandom(
      randomCursor.next,
      () => normalizeLoadedState(state, candidateSettings, loadedRandom.randomSeed, loadedRandom.randomState)
    );
    candidateState.randomState = randomCursor.state;

    // Build every derived/runtime structure against an isolated instance first.
    // Nothing on the live simulation is replaced unless the candidate is fully usable.
    const candidate = new AbiogenesisSim(candidateSettings, candidateState.randomSeed);
    candidate.settings = candidateSettings;
    candidate.state = candidateState;
    candidate.withRandom(() => {
      ensureTaxonomyState(candidate.state, candidate.settings);
      candidate.rebuildRuntimeFromState("load-validation", true);
    });
    candidate.envFields.restore(state.env, candidate.settings, candidate.state.flowField);
    // Load-time repairs may draw random numbers; they must not advance the saved
    // stream, or a resumed world would diverge from the one that was saved.
    candidate.state.randomState = loadedRandom.randomState;

    this.settings = candidate.settings;
    this.state = candidate.state;
    this.envFields = candidate.envFields;
    this.adoptRuntimeState(candidate);
  }

  private adoptRuntimeState(candidate: AbiogenesisSim): void {
    this.ventSpecs = candidate.ventSpecs;
    this.foodEmitBudgets = [...candidate.foodEmitBudgets];
    this.secondaryEmitterBudgets = [...candidate.secondaryEmitterBudgets];
    this.bottomSeepBudgets = [...candidate.bottomSeepBudgets];
    this.chemicalHazeScratch = [...candidate.chemicalHazeScratch];
    this.ventTargetTimers = [...candidate.ventTargetTimers];
    this.offscreenFoodBudget = candidate.offscreenFoodBudget;
    this.volcanicEventTimer = candidate.volcanicEventTimer;
    this.foodCloudMergeTimer = candidate.foodCloudMergeTimer;
    this.statsRefreshTimer = candidate.statsRefreshTimer;
    this.flowFieldUpdateAccumulator = candidate.flowFieldUpdateAccumulator;
    this.flowFieldNeedsRefresh = candidate.flowFieldNeedsRefresh;
    this.loggedImageSourceMapping = candidate.loggedImageSourceMapping;
    this.foodCloudMergeBuckets.clear();
    this.foodCloudMergeBucketPool.length = 0;
    this.foodCloudMergeScratch.length = 0;
    this.rebuildSpatialGrids();
    this.captureRuntimeState();
  }

  private nextRandom(): number {
    // Same sequence as advanceSimulationRandom, without allocating a result object.
    const state = mulberry32Next(this.state.randomState >>> 0);
    this.state.randomState = state;
    return mulberry32Value(state);
  }

  private withRandom<T>(operation: () => T): T {
    return withScopedMathRandom(this.randomSource, operation);
  }

  private captureRuntimeState(): void {
    const runtime = this.state.runtime;
    runtime.foodEmitBudgets = this.foodEmitBudgets;
    runtime.secondaryEmitterBudgets = this.secondaryEmitterBudgets;
    runtime.bottomSeepBudgets = this.bottomSeepBudgets;
    runtime.ventTargetTimers = this.ventTargetTimers;
    runtime.offscreenFoodBudget = this.offscreenFoodBudget;
    runtime.volcanicEventTimer = this.volcanicEventTimer;
    runtime.foodCloudMergeTimer = this.foodCloudMergeTimer;
    runtime.statsRefreshTimer = this.statsRefreshTimer;
    runtime.flowFieldUpdateAccumulator = this.flowFieldUpdateAccumulator;
    runtime.flowFieldNeedsRefresh = this.flowFieldNeedsRefresh;
  }

  private restoreRuntimeState(runtime: AbiogenesisState["runtime"]): void {
    this.foodEmitBudgets = restoreRuntimeArray(runtime.foodEmitBudgets, this.foodEmitBudgets);
    this.secondaryEmitterBudgets = restoreRuntimeArray(runtime.secondaryEmitterBudgets, this.secondaryEmitterBudgets);
    this.bottomSeepBudgets = restoreRuntimeArray(runtime.bottomSeepBudgets, this.bottomSeepBudgets);
    this.ventTargetTimers = restoreRuntimeArray(runtime.ventTargetTimers, this.ventTargetTimers);
    this.offscreenFoodBudget = finiteNumber(runtime.offscreenFoodBudget, 0, 0, 1_000_000);
    this.volcanicEventTimer = finiteNumber(runtime.volcanicEventTimer, 0, 0, 1_000_000_000);
    this.foodCloudMergeTimer = finiteNumber(runtime.foodCloudMergeTimer, 0, -1_000_000_000, 1_000_000);
    this.statsRefreshTimer = finiteNumber(runtime.statsRefreshTimer, 0, 0, 1_000_000);
    this.flowFieldUpdateAccumulator = finiteNumber(runtime.flowFieldUpdateAccumulator, 0, 0, 1_000_000);
    this.flowFieldNeedsRefresh = Boolean(runtime.flowFieldNeedsRefresh);
    this.captureRuntimeState();
  }

  getStats(): AbiogenesisStats {
    return this.withRandom(() => this.computeStats());
  }

  private computeStats(): AbiogenesisStats {
    let floatyFoodCount = 0;
    let denseFoodCount = 0;
    let settledFoodCount = 0;
    let activeFoodCount = 0;
    let totalFoodCloudEnergy = 0;
    let chemicalHazeEnergy = 0;
    let movementCellCount = 0;
    let rhythmicMovementCellCount = 0;
    let carnivorousCellCount = 0;
    let flagellaCount = 0;
    let movementForce = 0;
    let movementInterval = 0;
    let buoyancyTotal = 0;
    let minBuoyancy = 1;
    let maxBuoyancy = 0;
    let energyTotal = 0;
    let foodProgressTotal = 0;
    let starvingCellCount = 0;
    let predatorEnergyTotal = 0;
    let movementEnergyCostTotal = 0;
    let parasiteCellCount = 0;
    let parasiteLevelTotal = 0;
    let parasiteResistantCellCount = 0;
    let parasiteResistanceTotal = 0;

    for (const particle of this.state.chemicalParticles) {
      if (particle.kind === "dense") denseFoodCount += 1;
      else floatyFoodCount += 1;
      if (particle.settled) settledFoodCount += 1;
      else activeFoodCount += 1;
    }

    for (const cloud of this.state.foodClouds) totalFoodCloudEnergy += cloud.energy;
    for (const energy of this.state.chemicalHaze.energy) chemicalHazeEnergy += energy;

    for (const cell of this.state.protocells) {
      ensureEnergyFields(cell, this.settings);
      buoyancyTotal += cell.buoyancy;
      minBuoyancy = Math.min(minBuoyancy, cell.buoyancy);
      maxBuoyancy = Math.max(maxBuoyancy, cell.buoyancy);
      energyTotal += cell.energy;
      foodProgressTotal += cell.foodEatenSinceDivision;
      if (cell.energy < STARVING_ENERGY_THRESHOLD) starvingCellCount += 1;

      const movement = cell.features.movement;
      if (movement) {
        movementCellCount += 1;
        if (movement.rhythmicBeating?.enabled) rhythmicMovementCellCount += 1;
        flagellaCount += movement.flagella.length;
        movementInterval += movement.interval;
        const totalForce = movement.flagella.reduce((total, flagellum) => total + flagellum.force, 0);
        movementForce += totalForce;
        const impulseCostPerPulse = movement.flagella.reduce(
          (total, flagellum) =>
            total + Math.max(this.settings.movementMinImpulseCost, flagellum.force * this.settings.movementImpulseCostMultiplier),
          0
        );
        movementEnergyCostTotal +=
          this.settings.flagellumMaintenanceCost * movement.flagella.length +
          impulseCostPerPulse / Math.max(1, movement.interval);
      }

      if (cell.features.carnivorous) {
        carnivorousCellCount += 1;
        predatorEnergyTotal += cell.energy;
      }
      if (cell.parasiteLevel > 0) {
        parasiteCellCount += 1;
        parasiteLevelTotal += cell.parasiteLevel;
      }
      if (cell.parasiteResistance > 0) {
        parasiteResistantCellCount += 1;
        parasiteResistanceTotal += cell.parasiteResistance;
      }
    }

    const population = this.state.protocells.length;
    const movementDenominator = Math.max(1, movementCellCount);
    const depositedFoodAmount = this.state.depositCells.reduce((total, cell) => total + cell.amount, 0);
    const averageVentActivity =
      this.state.vents.reduce((total, vent) => total + vent.activity, 0) / Math.max(1, this.state.vents.length);

    return {
      protocellCount: population,
      foodParticleCount: this.state.chemicalParticles.length,
      floatyFoodCount,
      denseFoodCount,
      settledFoodCount,
      visibleRenderedFoodParticles: visibleFoodParticleCount(this.state.chemicalParticles.length, this.settings.visibleFoodParticleBudget),
      foodCloudCount: this.state.foodClouds.length,
      totalFoodCloudEnergy,
      foodCloudModeActive: this.settings.foodCloudsEnabled && activeFoodCount > this.foodCloudActivationThreshold(),
      foodEmitterCount: this.settings.secondaryEmittersEnabled ? this.state.foodEmitters.length : 0,
      bottomSeepCount: this.settings.bottomSeepsEnabled ? this.state.bottomSeeps.length : 0,
      chemicalHazeEnergy,
      depositedFoodAmount,
      upgradeParticleCount: this.state.upgradeParticles.length,
      births: this.state.counters.births,
      deaths: this.state.counters.deaths,
      predationEvents: this.state.counters.predationEvents,
      evolutionaryJumpEvents: this.state.counters.evolutionaryJumpEvents,
      featureGainEvents: this.state.counters.featureGainEvents,
      featureLossEvents: this.state.counters.featureLossEvents,
      movementCellCount,
      movementCellPercent: population ? movementCellCount / population : 0,
      rhythmicMovementCellCount,
      averageFlagellaCount: flagellaCount / movementDenominator,
      averageMovementForce: movementForce / movementDenominator,
      averageMovementInterval: movementInterval / movementDenominator,
      carnivorousCellCount,
      carnivorousCellPercent: population ? carnivorousCellCount / population : 0,
      parasiteCellCount,
      parasiteCellPercent: population ? parasiteCellCount / population : 0,
      averageParasiteLevel: parasiteCellCount ? parasiteLevelTotal / parasiteCellCount : 0,
      parasiteResistantCellCount,
      averageParasiteResistance: parasiteResistantCellCount ? parasiteResistanceTotal / parasiteResistantCellCount : 0,
      averageBuoyancy: population ? buoyancyTotal / population : 0,
      minBuoyancy: population ? minBuoyancy : 0,
      maxBuoyancy: population ? maxBuoyancy : 0,
      averageVentActivity,
      averageEnergy: population ? energyTotal / population : 0,
      averageFoodEatenSinceDivision: population ? foodProgressTotal / population : 0,
      starvingCellCount,
      averagePredatorEnergy: carnivorousCellCount ? predatorEnergyTotal / carnivorousCellCount : 0,
      averageMovementEnergyCost: movementCellCount ? movementEnergyCostTotal / movementCellCount : 0,
      activeSpeciesCount: activeSpeciesCount(this.state),
      extinctSpeciesCount: extinctSpeciesCount(this.state),
      dominantSpeciesId: this.state.dominantSpeciesId,
      dominantSpeciesName: this.state.dominantSpeciesId ? this.state.species[this.state.dominantSpeciesId]?.name ?? "none" : "none",
      habitatZoneCount: this.state.habitatZones.length
    };
  }

  applyCommand(command: AbiogenesisCommand): void {
    this.withRandom(() => this.applyCommandWithSimulationRandom(command));
  }

  private applyCommandWithSimulationRandom(command: AbiogenesisCommand): void {
    switch (command.type) {
      case "setEnvironmentVariant":
        this.resetEnvironmentForVariant(command.value);
        break;
      case "setBackgroundImagePath":
        this.settings.backgroundImagePath = command.value.trim() || (usesImageMappedEnvironment(this.settings) ? imageEnvironmentFor(this.settings).backgroundImagePath : IMAGE_BACKGROUND_ENVIRONMENT.backgroundImagePath);
        this.state.settings.backgroundImagePath = this.settings.backgroundImagePath;
        break;
      case "setBackgroundImageScale":
        this.settings.backgroundImageScale = clamp(command.value, 0.65, 1.65);
        this.state.settings.backgroundImageScale = this.settings.backgroundImageScale;
        if (usesImageMappedEnvironment(this.settings)) {
          this.resetEnvironmentForVariant(this.settings.environmentVariant, true);
        }
        break;
      case "seedProtocells":
        this.seedProtocells(command.count, command.x, command.y, command.spot);
        break;
      case "clearProtocells":
        this.state.protocells = [];
        break;
      case "clearFood":
        this.state.chemicalParticles = [];
        this.state.foodClouds = [];
        this.state.depositCells = createDepositCells();
        this.state.chemicalHaze.energy.fill(0);
        break;
      case "dropUpgrade":
        this.dropUpgrade(command.upgradeType, command.x, command.y);
        break;
      case "pulseVents":
        for (const vent of this.state.vents) {
          vent.pulseTimer = 120;
          vent.pulseStrength = 0.45 + random() * 0.45;
        }
        break;
      case "triggerVolcanicEvent":
        this.triggerVolcanicEvent();
        break;
      case "seedCarnivory":
        this.seedCarnivory();
        break;
      case "seedRhythmicMovement":
        this.seedRhythmicMovement();
        break;
      case "seedCellWall":
        this.seedCellWall();
        break;
      case "seedLyticBreach":
        this.seedLyticBreach();
        break;
      case "seedParasitism":
        this.seedParasitism();
        break;
      case "setDayNightMode":
        if (DAY_NIGHT_MODES.includes(command.value)) {
          this.settings.dayNightMode = command.value;
          this.state.settings.dayNightMode = command.value;
        }
        break;
      case "setVentOutput":
        this.settings.ventOutput = clamp(command.value, 0, 12);
        this.state.settings.ventOutput = this.settings.ventOutput;
        break;
      case "setOceanSwell":
        this.settings.oceanSwell = clamp(command.value, 0, 1);
        this.state.settings.oceanSwell = this.settings.oceanSwell;
        break;
      case "setBottomCurrentStrength":
        this.settings.bottomCurrentStrength = clamp(command.value, 0, 3);
        this.state.settings.bottomCurrentStrength = this.settings.bottomCurrentStrength;
        break;
      case "setEddyStrength":
        this.settings.eddyStrength = clamp(command.value, 0, 3);
        this.state.settings.eddyStrength = this.settings.eddyStrength;
        break;
      case "setFoodFlowCoupling":
        this.settings.foodFlowCoupling = clamp(command.value, 0.1, 2);
        this.state.settings.foodFlowCoupling = this.settings.foodFlowCoupling;
        break;
      case "setCellFlowCoupling":
        this.settings.cellFlowCoupling = clamp(command.value, 0.02, 1);
        this.state.settings.cellFlowCoupling = this.settings.cellFlowCoupling;
        break;
      case "setOffscreenFoodInflow":
        this.settings.offscreenFoodInflow = clamp(command.value, 0, 12);
        this.state.settings.offscreenFoodInflow = this.settings.offscreenFoodInflow;
        break;
      case "setDenseFoodFraction":
        this.settings.denseFoodFraction = clamp(command.value, 0, 0.75);
        this.state.settings.denseFoodFraction = this.settings.denseFoodFraction;
        break;
      case "setFoodCloudsEnabled":
        this.settings.foodCloudsEnabled = command.value;
        this.state.settings.foodCloudsEnabled = command.value;
        break;
      case "setFoodCloudActivationParticleCount":
        this.settings.foodCloudActivationParticleCount = Math.round(clamp(command.value, 0, 100_000));
        this.state.settings.foodCloudActivationParticleCount = this.settings.foodCloudActivationParticleCount;
        break;
      case "setVisibleFoodParticleBudget":
        this.settings.visibleFoodParticleBudget = Math.round(clamp(command.value, 250, 100_000));
        this.state.settings.visibleFoodParticleBudget = this.settings.visibleFoodParticleBudget;
        break;
      case "setBottomSeepsEnabled":
        this.settings.bottomSeepsEnabled = command.value;
        this.state.settings.bottomSeepsEnabled = command.value;
        break;
      case "setBottomSeepOutput":
        this.settings.bottomSeepOutput = clamp(command.value, 0, 4);
        this.state.settings.bottomSeepOutput = this.settings.bottomSeepOutput;
        break;
      case "setChemicalHazeEnabled":
        this.settings.chemicalHazeEnabled = command.value;
        this.state.settings.chemicalHazeEnabled = command.value;
        break;
      case "setChemicalHazeOpacity":
        this.settings.chemicalHazeRenderOpacity = clamp(command.value, 0, 0.5);
        this.state.settings.chemicalHazeRenderOpacity = this.settings.chemicalHazeRenderOpacity;
        break;
      case "setInnovationRate":
        this.settings.evolutionaryJumpRate = clamp(command.value, 0, 0.25);
        this.state.settings.evolutionaryJumpRate = this.settings.evolutionaryJumpRate;
        break;
      case "setMutationRate":
        this.settings.baseMutationRate = clamp(command.value, 0, 1);
        this.state.settings.baseMutationRate = this.settings.baseMutationRate;
        break;
      case "setPaused":
        this.settings.paused = command.value;
        this.state.settings.paused = command.value;
        break;
      case "setSimulationSpeed":
        this.settings.simulationSpeedMultiplier = clamp(command.value, 0.25, 25);
        this.state.settings.simulationSpeedMultiplier = this.settings.simulationSpeedMultiplier;
        break;
      case "setWorldSize":
        this.resizeWorld(command.width, command.height);
        break;
      case "setSetting":
        if (applyLiveSetting(this.settings, command.key, command.value)) applyLiveSetting(this.state.settings, command.key, command.value);
        break;
      case "setPopulationSoftCap":
        this.settings.populationSoftCap = clamp(Math.floor(command.value), 50, 100_000);
        this.state.settings.populationSoftCap = this.settings.populationSoftCap;
        break;
    }
    this.captureRuntimeState();
  }

  private resetVentRuntimeState(): void {
    this.ventSpecs = activeVentSpecs(this.settings);
    this.foodEmitBudgets = this.ventSpecs.map(() => 0);
    this.ventTargetTimers = this.ventSpecs.map((vent, index) => vent.pulseInterval * 0.45 + index * 37);
  }

  private rebuildRuntimeFromState(reason: string, restorePersistedRuntime = false): void {
    const persistedRuntime = restorePersistedRuntime
      ? {
          ...this.state.runtime,
          foodEmitBudgets: [...this.state.runtime.foodEmitBudgets],
          secondaryEmitterBudgets: [...this.state.runtime.secondaryEmitterBudgets],
          bottomSeepBudgets: [...this.state.runtime.bottomSeepBudgets],
          ventTargetTimers: [...this.state.runtime.ventTargetTimers]
        }
      : undefined;
    const persistedStats = restorePersistedRuntime ? { ...this.state.stats } : undefined;
    this.resetVentRuntimeState();
    this.remapLoadedImageEnvironmentStateIfStale();
    this.secondaryEmitterBudgets = this.state.foodEmitters.map(() => 0);
    this.bottomSeepBudgets = this.state.bottomSeeps.map(() => 0);
    this.chemicalHazeScratch = Array.from(
      { length: this.state.chemicalHaze.width * this.state.chemicalHaze.height },
      () => 0
    );
    this.foodCloudMergeTimer = 0;
    this.offscreenFoodBudget = 0;
    this.statsRefreshTimer = 0;
    this.volcanicEventTimer = 0;
    this.markFlowFieldDirty();
    this.rebuildSpatialGrids();
    const rebuiltStats = this.getStats();
    this.state.stats = persistedStats ?? rebuiltStats;
    if (persistedRuntime) this.restoreRuntimeState(persistedRuntime);
    else this.captureRuntimeState();
    this.loggedImageSourceMapping = false;
    this.logImageSourceMappingOnce(reason);
  }

  private remapLoadedImageEnvironmentStateIfStale(): void {
    if (this.settings.environmentVariant !== "strataVentMap") return;

    const imageEnvironment = imageEnvironmentFor(this.settings);
    const expectedVents = createDefaultVents(this.settings);
    const expectedEmitters = createDefaultFoodEmitters(this.settings, expectedVents);
    const expectedBottomSeeps = createDefaultBottomSeeps(this.settings);
    const expectedHabitatZones = createDefaultHabitatZones(this.settings);
    const stale =
      this.settings.backgroundImagePath !== imageEnvironment.backgroundImagePath ||
      this.state.settings.backgroundImagePath !== imageEnvironment.backgroundImagePath ||
      this.state.vents.length !== expectedVents.length ||
      this.state.foodEmitters.length !== expectedEmitters.length ||
      this.state.bottomSeeps.length !== expectedBottomSeeps.length ||
      this.state.habitatZones.length !== expectedHabitatZones.length ||
      this.state.vents.some((vent, index) => {
        const expected = expectedVents[index];
        return (
          !expected ||
          Math.abs(vent.x - expected.x) > 0.5 ||
          Math.abs(vent.y - expected.y) > 0.5 ||
          Math.abs(vent.radius - expected.radius) > 0.5 ||
          Math.abs(vent.direction - expected.direction) > 0.0001 ||
          Math.abs(vent.spread - expected.spread) > 0.0001 ||
          Math.abs(vent.jet - expected.jet) > 0.0001
        );
      }) ||
      this.state.foodEmitters.some((emitter, index) => {
        const expected = expectedEmitters[index];
        return (
          !expected ||
          emitter.id !== expected.id ||
          Math.abs(emitter.x - expected.x) > 0.5 ||
          Math.abs(emitter.y - expected.y) > 0.5 ||
          Math.abs(emitter.output - expected.output) > 0.0001 ||
          Math.abs(emitter.flowStrength - expected.flowStrength) > 0.0001 ||
          Math.abs(emitter.activity - expected.activity) > 0.0001 ||
          Math.abs(emitter.spread - expected.spread) > 0.5 ||
          Math.abs(emitter.denseFraction - expected.denseFraction) > 0.0001
        );
      }) ||
      this.state.bottomSeeps.some((seep, index) => {
        const expected = expectedBottomSeeps[index];
        return (
          !expected ||
          seep.id !== expected.id ||
          Math.abs(seep.x - expected.x) > 0.5 ||
          Math.abs(seep.y - expected.y) > 0.5 ||
          Math.abs((seep.x2 ?? seep.x) - (expected.x2 ?? expected.x)) > 0.5 ||
          Math.abs((seep.y2 ?? seep.y) - (expected.y2 ?? expected.y)) > 0.5 ||
          Math.abs(seep.output - expected.output) > 0.0001 ||
          Math.abs(seep.flowStrength - expected.flowStrength) > 0.0001 ||
          Math.abs(seep.activity - expected.activity) > 0.0001
        );
      }) ||
      this.state.habitatZones.some((zone, index) => {
        const expected = expectedHabitatZones[index];
        return (
          !expected ||
          zone.id !== expected.id ||
          zone.kind !== expected.kind ||
          Math.abs(zone.x - expected.x) > 0.0001 ||
          Math.abs(zone.y - expected.y) > 0.0001 ||
          Math.abs(zone.radius - expected.radius) > 0.0001 ||
          Math.abs((zone.flowMultiplier ?? 1) - (expected.flowMultiplier ?? 1)) > 0.0001 ||
          Math.abs((zone.foodRetention ?? 0) - (expected.foodRetention ?? 0)) > 0.0001 ||
          Math.abs((zone.depositBias ?? 1) - (expected.depositBias ?? 1)) > 0.0001 ||
          Math.abs((zone.turbulence ?? 0) - (expected.turbulence ?? 0)) > 0.0001 ||
          Math.abs((zone.swirlStrength ?? 0) - (expected.swirlStrength ?? 0)) > 0.0001 ||
          Math.abs((zone.channelDirection ?? 0) - (expected.channelDirection ?? 0)) > 0.0001 ||
          Math.abs((zone.channelStrength ?? 0) - (expected.channelStrength ?? 0)) > 0.0001
        );
      });

    if (!stale) return;

    this.resetEnvironmentForVariant("strataVentMap", true);
    this.state.chemicalParticles = [];
    this.state.foodClouds = [];
    this.state.chemicalHaze = createChemicalHazeField(this.settings);
    this.state.depositCells = createDepositCells();
    this.state.stats = this.getStats();
  }

  private resetEnvironmentForVariant(variant: AbiogenesisSettings["environmentVariant"], force = false): void {
    if (!force && this.settings.environmentVariant === variant) return;
    const remappingCurrentVariant = force && this.settings.environmentVariant === variant;

    this.settings.environmentVariant = variant;
    const environmentPack = resolveEnvironmentSimulationPack(variant);
    const imageEnvironment = environmentPack.imageEnvironment;
    this.settings.chemicalHazeRenderOpacity = environmentPack.hazeOpacity;
    if (imageEnvironment && variant !== "imageBackground") {
      this.settings.backgroundImagePath = imageEnvironment.backgroundImagePath;
    } else if (variant === "imageBackground" && !this.settings.backgroundImagePath) {
      this.settings.backgroundImagePath = IMAGE_BACKGROUND_ENVIRONMENT.backgroundImagePath;
    }
    this.state.settings.environmentVariant = variant;
    this.state.settings.chemicalHazeRenderOpacity = this.settings.chemicalHazeRenderOpacity;
    this.state.settings.backgroundImagePath = this.settings.backgroundImagePath;
    this.state.settings.backgroundImageScale = this.settings.backgroundImageScale;
    this.resetVentRuntimeState();

    this.state.vents = createDefaultVents(this.settings);
    this.state.foodEmitters = createDefaultFoodEmitters(this.settings, this.state.vents);
    this.state.bottomSeeps = createDefaultBottomSeeps(this.settings);
    this.state.habitatZones = createDefaultHabitatZones(this.settings);
    this.state.flowField = createFlowField(this.settings);
    this.markFlowFieldDirty();
    if (!remappingCurrentVariant) {
      // Mats grew on the old seabed.
      delete this.state.habitat;
      this.state.chemicalHaze = createChemicalHazeField(this.settings);
      this.state.chemicalParticles = [];
      this.state.foodClouds = [];
      this.state.depositCells = createDepositCells();
    }
    this.secondaryEmitterBudgets = this.state.foodEmitters.map(() => 0);
    this.bottomSeepBudgets = this.state.bottomSeeps.map(() => 0);
    if (!remappingCurrentVariant) {
      this.chemicalHazeScratch = Array.from({ length: this.state.chemicalHaze.width * this.state.chemicalHaze.height }, () => 0);
    }
    this.foodCloudMergeTimer = 0;
    this.offscreenFoodBudget = 0;
    this.state.stats = this.getStats();
    this.loggedImageSourceMapping = false;
    this.logImageSourceMappingOnce(force ? "environment-remap" : "environment-switch");
  }

  private ventSpec(index: number): VentSpec {
    return this.ventSpecs[index] ?? DEFAULT_VENTS[index % DEFAULT_VENTS.length] ?? DEFAULT_VENTS[0];
  }

  private logImageSourceMappingOnce(reason: string): void {
    if (!usesImageMappedEnvironment(this.settings) || this.loggedImageSourceMapping) return;
    this.loggedImageSourceMapping = true;
    const imageEnvironment = imageEnvironmentFor(this.settings);
    const fit = imageBackgroundFit(this.settings);
    const ventMappings = activeVentSpecs(this.settings).map((vent, index) => {
      const mouth = imageVentMouthPoint(vent, fit);
      return {
        id: `vent_${index + 1}`,
        normalizedX: Number(vent.x.toFixed(3)),
        normalizedY: Number((vent.baseY - vent.height).toFixed(3)),
        screenX: Number(mouth.x.toFixed(1)),
        screenY: Number(mouth.y.toFixed(1)),
        role: vent.role ?? "main"
      };
    });
    const emitterMappings = activeEmitterSpecs(this.settings).map((emitter) => {
      const point = imagePointToWorld(emitter.x, emitter.y ?? 0.84, fit);
      return {
        id: emitter.id,
        kind: emitter.kind,
        normalizedX: Number(emitter.x.toFixed(3)),
        normalizedY: Number((emitter.y ?? 0.84).toFixed(3)),
        screenX: Number(point.x.toFixed(1)),
        screenY: Number(point.y.toFixed(1))
      };
    });
    console.info("[Abiogenesis image environment] source mapping", {
      environment: this.settings.environmentVariant,
      reason,
      world: { width: this.settings.worldWidth, height: this.settings.worldHeight },
      imagePath: this.settings.backgroundImagePath || imageEnvironment.backgroundImagePath,
      imageNatural: {
        width: Math.round(imageEnvironment.backgroundImageAspectRatio * 1086),
        height: 1086
      },
      imageDrawRect: {
        x: Number(fit.x.toFixed(1)),
        y: Number(fit.y.toFixed(1)),
        width: Number(fit.width.toFixed(1)),
        height: Number(fit.height.toFixed(1))
      },
      vents: ventMappings,
      emitters: emitterMappings
    });
  }

  private updateVents(dt: number): void {
    const frame = this.state.elapsedTicks;
    for (const [index, vent] of this.state.vents.entries()) {
      const visual = this.ventSpec(index);
      const baseActivity = visual.activity;
      vent.phase += (0.012 + index * 0.001) * dt;
      this.ventTargetTimers[index] -= dt;

      if (this.ventTargetTimers[index] <= 0) {
        const variation = visual.jet > 0.9 ? 0.76 + random() * 0.72 : 0.66 + random() * 0.62;
        vent.targetActivity = clamp(baseActivity * variation, 0.22, 1.85);
        this.ventTargetTimers[index] = visual.pulseInterval * (0.65 + random() * 0.7);
      }

      if (vent.pulseTimer > 0) {
        vent.pulseTimer = Math.max(0, vent.pulseTimer - dt);
      } else if (random() < (0.0011 + visual.pulseStrength * 0.001) * dt) {
        vent.pulseTimer = 85 + random() * 85;
        vent.pulseStrength = visual.pulseStrength * (0.72 + random() * 0.5);
      }

      const slowDrift = Math.sin(frame * 0.015 + vent.phase) * 0.06;
      vent.activity += (vent.targetActivity + slowDrift - vent.activity) * 0.026 * dt;
    }
  }

  private maybeUpdateFlowField(dt: number): void {
    this.flowFieldUpdateAccumulator += dt;
    const interval = this.volcanicEventTimer > 0 ? 1 : FLOW_FIELD_UPDATE_INTERVAL_TICKS;
    if (!this.flowFieldNeedsRefresh && this.flowFieldUpdateAccumulator < interval) return;

    const elapsed = this.flowFieldUpdateAccumulator;
    this.flowFieldUpdateAccumulator = 0;
    this.flowFieldNeedsRefresh = false;
    this.updateFlowField(Math.max(dt, elapsed));
  }

  private markFlowFieldDirty(): void {
    this.flowFieldNeedsRefresh = true;
    this.flowFieldUpdateAccumulator = 0;
  }

  // WP-13: same math as the original per-point loop (see git history before
  // commit "Make classic flow and food physics fast"), evaluated once per update,
  // row, column or world size instead of at every grid point. Every expression
  // keeps its exact operand order; tests/golden-flow.ts proves bit-identity.
  // Do not "simplify" arithmetic here: reordering changes floating-point results.
  private updateFlowField(_dt: number): void {
    const field = this.state.flowField;
    const width = this.settings.worldWidth;
    const height = this.settings.worldHeight;
    const frame = this.state.elapsedTicks;
    const strataMap = isStrataVentMap(this.settings);
    const openWaterFlowScale = strataMap ? 1.05 : 1;
    const bottomFlowScale = strataMap ? 0.92 : 1;
    const plumeFlowScale = strataMap ? 0.58 : 1;
    const plumeSwirlScale = strataMap ? 0.78 : 1;
    const oceanSwell = this.settings.oceanSwell;
    const bottomCurrentStrength = this.settings.bottomCurrentStrength;
    const emitterInfluences = this.createEmitterFlowInfluences();
    const imageMappedEnvironment = usesImageMappedEnvironment(this.settings);
    const terrain = this.terrainFor();
    // The classic ridge/channel flow features describe the classic seabed; solid terrain shapes its own flow.
    const geometry = this.staticFlowGeometryFor(field.width, field.height, width, height, !imageMappedEnvironment && !terrain);
    const gridWidth = field.width;
    const gridHeight = field.height;

    // ---- Per-update constants -------------------------------------------------
    const swellPhase = frame * (0.0038 + oceanSwell * 0.0042);
    const bottomSwayBase = Math.sin(frame * 0.001 + swellPhase * 0.7) * oceanSwell * bottomCurrentStrength * 0.034;
    // ambientCurrent(): time and phase (= swellPhase) are per update.
    const ambientTime = frame * 0.004;
    const verticalSwayAmplitude = 0.0014 + oceanSwell * 0.0018;
    const basinReturnAmplitude = 0.0022 + oceanSwell * 0.004;

    // ---- Per-column terms ----------------------------------------------------
    const colBottomDrift = new Float64Array(gridWidth);
    const colSwellCos = new Float64Array(gridWidth);
    const colEdgeLift = new Float64Array(gridWidth);
    const colAmbientB = new Float64Array(gridWidth);
    const colAmbientSway = new Float64Array(gridWidth);
    const colAmbientBasin = new Float64Array(gridWidth);
    const colAmbientVy = new Float64Array(gridWidth);
    for (let gx = 0; gx < gridWidth; gx += 1) {
      const nx = geometry.nxs[gx];
      colBottomDrift[gx] = (0.5 - nx) * 0.015 * bottomCurrentStrength * bottomFlowScale;
      colSwellCos[gx] = Math.cos(swellPhase * 0.8 + frame * 0.0017 + nx * 5.2) * oceanSwell;
      colEdgeLift[gx] = (Math.max(0, 0.09 - nx) / 0.09 + Math.max(0, nx - 0.91) / 0.09) * 0.011 * openWaterFlowScale;
      colAmbientB[gx] = Math.sin(ambientTime * 0.63 + nx * 7.1) * 0.0018;
      colAmbientSway[gx] = ambientTime * 0.78 + nx * 5.6;
      colAmbientBasin[gx] = Math.sin(ambientTime * 0.9 + nx * 8.5 + swellPhase) * basinReturnAmplitude;
      colAmbientVy[gx] = Math.sin(ambientTime * 0.52 + nx * 3.8) * 0.0008;
    }

    // ---- Per-vent constants --------------------------------------------------
    const vents = this.state.vents;
    const ventCount = vents.length;
    const outputFlow = ventFlowScale(this.settings.ventOutput);
    const plumeRiseFraction = strataMap ? 0.36 : 0.62;
    const plumeEdgeKick = 0.0055 + this.settings.ventOutput * 0.0009;
    const ventMouthXs = new Float64Array(ventCount);
    const ventActivity = new Float64Array(ventCount);
    const ventDirection = new Float64Array(ventCount);
    const ventRadiusSpread = new Float64Array(ventCount);
    const ventSpread = new Float64Array(ventCount);
    const ventPowExponent = new Float64Array(ventCount);
    const ventSideKick = new Float64Array(ventCount);
    const ventLift = new Float64Array(ventCount);
    const ventEdgeLift = new Float64Array(ventCount);
    for (let v = 0; v < ventCount; v += 1) {
      const vent = vents[v];
      const visual = this.ventSpec(vent.id - 1);
      const activity = effectiveActivity(vent);
      ventMouthXs[v] = ventMouthX(vent, this.settings.worldWidth, this.ventSpecs, this.settings);
      ventActivity[v] = activity;
      ventDirection[v] = visual.direction;
      ventRadiusSpread[v] = visual.radius * visual.spread * 1.45;
      ventSpread[v] = visual.spread;
      ventPowExponent[v] = 1.1 + visual.spread * 0.22;
      ventSideKick[v] = visual.direction * 0.016 * activity * outputFlow;
      ventLift[v] = (strataMap ? 0.014 : 0.024) * visual.jet * activity * outputFlow;
      ventEdgeLift[v] = 0.003 * activity;
    }
    // Per-row plume geometry for the vents whose plume reaches that row.
    const rowVentIndex = new Int32Array(ventCount);
    const rowAxisX = new Float64Array(ventCount);
    const rowSpreadSq = new Float64Array(ventCount);
    const rowSpread = new Float64Array(ventCount);
    const rowPow = new Float64Array(ventCount);
    const rowSwirlBase = new Float64Array(ventCount);

    // ---- Per-emitter constants -----------------------------------------------
    const emitterCount = emitterInfluences.length;
    const emitterDirX = new Float64Array(emitterCount);
    const emitterDirY = new Float64Array(emitterCount);
    const emitterSway = new Float64Array(emitterCount);
    const emitterSeep = new Uint8Array(emitterCount);
    for (let e = 0; e < emitterCount; e += 1) {
      const emitter = emitterInfluences[e];
      emitterDirX[e] = emitter.dirX * 0.018;
      emitterDirY[e] = emitter.dirY * 0.018;
      emitterSway[e] = Math.sin(frame * 0.008 + emitter.sideSway) * 0.003;
      emitterSeep[e] =
        emitter.kind === "baseCrack" ||
        emitter.kind === "diffuseSeep" ||
        emitter.kind === "crackSeep" ||
        emitter.kind === "diffuseSeepBand" ||
        emitter.kind === "microSeep"
          ? 1
          : 0;
    }
    const rowEmitters = new Int32Array(emitterCount);

    // ---- Per-update terrain and eddy dynamics (classic only) -----------------
    const terrainChannelX = new Float64Array(TERRAIN_FEATURES.length);
    const terrainChannelY = new Float64Array(TERRAIN_FEATURES.length);
    const terrainEddySpin = new Float64Array(TERRAIN_FEATURES.length);
    for (let f = 0; f < TERRAIN_FEATURES.length; f += 1) {
      const feature = TERRAIN_FEATURES[f];
      terrainChannelX[f] = Math.sin(feature.angle) * (0.03 + oceanSwell * 0.014) * feature.strength;
      terrainChannelY[f] = Math.cos(feature.angle) * (0.037 + oceanSwell * 0.01) * feature.strength;
      terrainEddySpin[f] = 0.012 + oceanSwell * 0.009 + Math.sin(frame * 0.01 + feature.x * 18) * 0.003;
    }
    const eddyZoneSpin = new Float64Array(EDDY_ZONES.length);
    const eddyPhase = frame * (0.0038 + oceanSwell * 0.0042);
    const eddySwellFactor = 0.014 + oceanSwell * 0.018;
    for (let z = 0; z < EDDY_ZONES.length; z += 1) {
      const eddy = EDDY_ZONES[z];
      const pulse = 0.72 + Math.sin(frame * 0.006 + eddy.phase + eddyPhase * 0.25) * 0.28;
      eddyZoneSpin[z] = eddy.strength * this.settings.eddyStrength * pulse;
    }
    const terrainOps = geometry.terrainOps;
    const terrainStart = geometry.terrainStart;
    const eddyOps = geometry.eddyOps;
    const eddyStart = geometry.eddyStart;
    // Classic plumes push water outward from their axis (factor 1: multiplying by 1 is exact, so the
    // golden flow is untouched). With solid terrain a plume would then act as a wall across the whole
    // water column; real plumes entrain instead, so there the sideways terms pull inward.
    const plumeSpreading = terrain ? -0.15 : 1;
    const vxMin = strataMap ? -0.5 : -0.42;
    const vxMax = strataMap ? 0.5 : 0.42;
    const vyMin = strataMap ? -0.28 : -0.72;
    const vyMax = strataMap ? 0.24 : 0.18;

    for (let gy = 0; gy < gridHeight; gy += 1) {
      const y = geometry.ys[gy];
      const ny = geometry.nys[gy];

      // ---- Per-row terms -----------------------------------------------------
      const bottomFactor = smoothstep(0.55, 0.95, ny);
      const swellWave = Math.sin(swellPhase + frame * 0.0025 + ny * 2.4);
      const crossCurrent = swellWave * oceanSwell * (0.012 + Math.sin(ny * Math.PI) * 0.034);
      const rowWaveDrift = Math.sin(frame * 0.009 + y * 0.012) * 0.0018 * openWaterFlowScale;
      const rowBand = ny < 0.32 ? 0 : ny > 0.72 ? 1 : 2;
      const rowCross = crossCurrent * openWaterFlowScale;
      const rowBottomSway = bottomSwayBase * bottomFactor * bottomFlowScale;
      const rowSwellVyFactor = 0.004 + bottomFactor * 0.006;
      const rowAmbientA = Math.sin(ambientTime + ny * 4.2) * 0.0032;
      const rowAmbientC = Math.sin(swellPhase * 0.9 + ny * 3.6) * oceanSwell * 0.009;
      const rowAmbientSway = ny * 2.4;
      const rowHasBasinReturn = ny > 0.62;

      let rowVentCount = 0;
      for (let v = 0; v < ventCount; v += 1) {
        const rise = vents[v].y - y;
        if (rise < -height * 0.025 || rise > height * plumeRiseFraction) continue;
        const t = clamp(rise / (height * plumeRiseFraction), 0, 1);
        const spread = width * (ventRadiusSpread[v] + t * 0.1 * ventSpread[v]);
        rowVentIndex[rowVentCount] = v;
        rowAxisX[rowVentCount] =
          ventMouthXs[v] + ventDirection[v] * width * t * 0.23 + Math.sin(frame * 0.012 + vents[v].phase + t * 4) * width * 0.012 * t;
        rowSpreadSq[rowVentCount] = Math.max(1, spread * spread);
        rowSpread[rowVentCount] = Math.max(1, spread);
        rowPow[rowVentCount] = (1 - t) ** ventPowExponent[v];
        rowSwirlBase[rowVentCount] = frame * 0.018 + vents[v].phase + t * 7;
        rowVentCount += 1;
      }

      // An emitter whose vertical distance alone exceeds its range can never reach
      // this row (dx*dx >= 0), so skipping it here matches the per-point test.
      let rowEmitterCount = 0;
      for (let e = 0; e < emitterCount; e += 1) {
        const dy = y - emitterInfluences[e].y;
        if (dy * dy > emitterInfluences[e].rangeSq) continue;
        rowEmitters[rowEmitterCount] = e;
        rowEmitterCount += 1;
      }

      for (let gx = 0; gx < gridWidth; gx += 1) {
        const index = gy * gridWidth + gx;
        const x = geometry.xs[gx];

        let vx = field.vx[index] * 0.96;
        let vy = field.vy[index] * 0.96;
        vx += rowWaveDrift;
        vx += rowBand === 0 ? 0.004 * openWaterFlowScale : rowBand === 1 ? colBottomDrift[gx] : 0;
        vx += rowCross;
        vx += rowBottomSway;
        const ambientVx = rowAmbientA + colAmbientB[gx] + rowAmbientC + (rowHasBasinReturn ? colAmbientBasin[gx] : 0);
        const ambientVy = Math.cos(colAmbientSway[gx] + rowAmbientSway) * verticalSwayAmplitude + colAmbientVy[gx];
        vx += ambientVx * openWaterFlowScale;
        vy += colSwellCos[gx] * rowSwellVyFactor * openWaterFlowScale;
        vy += ambientVy * openWaterFlowScale;
        vy += colEdgeLift[gx];

        for (let r = 0; r < rowVentCount; r += 1) {
          const v = rowVentIndex[r];
          const activity = ventActivity[v];
          const dx = x - rowAxisX[r];
          const falloff = Math.exp(-(dx * dx) / rowSpreadSq[r]) * rowPow[r];
          const plumeEdge = Math.abs(dx) / rowSpread[r];
          const swirl = Math.sin(rowSwirlBase[r] + dx * 0.015) * 0.015 * activity * falloff * (0.3 + plumeEdge) * plumeSwirlScale;
          vx += (ventSideKick[v] * falloff + swirl * outputFlow + (dx / rowSpread[r]) * 0.006 * activity * outputFlow * falloff * plumeSpreading) * plumeFlowScale;
          vy -= ventLift[v] * falloff * plumeFlowScale;

          if (plumeEdge > 0.55 && plumeEdge < 1.4) {
            vx += Math.sign(dx) * plumeEdgeKick * activity * falloff * plumeSwirlScale * plumeSpreading;
            vy += ventEdgeLift[v] * falloff * plumeSwirlScale;
          }
        }

        for (let r = 0; r < rowEmitterCount; r += 1) {
          const e = rowEmitters[r];
          const emitter = emitterInfluences[e];
          const dx = x - emitter.x;
          const dy = y - emitter.y;
          const distanceSq = dx * dx + dy * dy;
          if (distanceSq > emitter.rangeSq) continue;
          const rawFalloff = 1 - distanceSq / emitter.rangeSq;
          const falloff = rawFalloff * rawFalloff * (3 - 2 * rawFalloff);
          const strength = emitter.strengthBase * falloff;
          vx += emitterDirX[e] * strength;
          vy += emitterDirY[e] * strength;
          if (emitterSeep[e] === 1) {
            vy -= 0.0035 * strength;
            vx += emitterSway[e] * strength;
          }
        }

        if (imageMappedEnvironment) {
          const shaped = applyImageMappedTerrainFlow(x, y, vx, vy, this.settings, this.state.habitatZones, frame);
          vx = shaped.vx;
          vy = shaped.vy;
        } else {
          // applyTerrainFlow(), replayed from precomputed per-point records.
          for (let op = terrainStart[index], end = terrainStart[index + 1]; op < end; op += 1) {
            const base = op * TERRAIN_OP_STRIDE;
            const code = terrainOps[base];
            const feature = terrainOps[base + 1];
            if (code === TERRAIN_OP_STATIC || code === TERRAIN_OP_STATIC_WAKE) {
              vx *= terrainOps[base + 2];
              vy *= terrainOps[base + 3];
              vx += terrainOps[base + 4];
              vy += terrainOps[base + 5];
              if (code === TERRAIN_OP_STATIC_WAKE) {
                vx += terrainOps[base + 6];
                vy += terrainOps[base + 7];
              }
            } else if (code === TERRAIN_OP_CHANNEL) {
              const channel = terrainOps[base + 4];
              vx += terrainChannelX[feature] * channel;
              vy -= terrainChannelY[feature] * channel;
            } else {
              const spin = terrainOps[base + 4] * terrainEddySpin[feature];
              vx += -terrainOps[base + 6] * spin;
              vy += terrainOps[base + 5] * spin;
            }
          }
          // applyEddyZones(), replayed the same way.
          for (let op = eddyStart[index], end = eddyStart[index + 1]; op < end; op += 1) {
            const base = op * EDDY_OP_STRIDE;
            const influence = eddyOps[base + 1];
            const localX = eddyOps[base + 2];
            const localY = eddyOps[base + 3];
            const pocket = eddyOps[base + 4];
            const spin = eddyZoneSpin[eddyOps[base]] * influence * eddySwellFactor;
            vx += -localY * spin - localX * pocket;
            vy += localX * spin * 0.82 - localY * pocket * 0.7;
          }
        }
        field.vx[index] = clamp(vx, vxMin, vxMax);
        field.vy[index] = clamp(vy, vyMin, vyMax);
      }
    }

    if (terrain) {
      // Bend the field around rock: nothing flows inside it, the part heading into
      // a wall turns along it, and a boundary layer slows the rest. The field keeps
      // 96% of itself each update, so a steady ratio r needs the factor 25r / (1 + 24r).
      const mask = terrain.flowMaskFor(gridWidth, gridHeight);
      // Large-scale water movement, which is what lets life spread from the terrace:
      //   entrainment  rising smoker plumes draw deep water in toward the mound from both sides;
      //   prevailing   the upper water drifts steadily from the terrace side toward the shelf
      //                (real vent fields sit in a prevailing bottom current that bends their
      //                plumes downstream), slowing and sinking as it reaches the shelf.
      // A drifting cell is drawn to the mound, lifted by a plume, carried over to the shelf side
      // and dropped there. (This replaces the classic one-way surface drift.)
      const entrainment = 0.0035 * Math.min(1.5, Math.max(0, this.settings.ventOutput));
      const prevailing = 0.0045 * Math.min(1.5, Math.max(0, this.settings.bottomCurrentStrength));
      for (let gy = 0; gy < gridHeight; gy += 1) {
        const ny = geometry.nys[gy];
        const deep = smoothstep(0.42, 0.55, ny) * (1 - smoothstep(0.82, 0.92, ny));
        const upper = 1 - smoothstep(0.38, 0.48, ny);
        const surfaceDrift = ny < 0.32 ? 0.004 : 0;
        for (let gx = 0; gx < gridWidth; gx += 1) {
          const nx = geometry.nxs[gx];
          const side = clamp((nx - TERRARIUM_PLUME_CENTRE) / 0.18, -1, 1);
          const index = gy * gridWidth + gx;
          field.vx[index] -= side * deep * entrainment + upper * prevailing * smoothstep(0.02, 0.2, nx) + surfaceDrift;
          field.vy[index] += upper * (1 - smoothstep(0.05, 0.3, nx)) * prevailing * 0.5;
        }
      }
      for (let index = 0, count = gridWidth * gridHeight; index < count; index += 1) {
        const wall = mask.wall[index];
        if (wall <= 0) continue;
        const ratio = mask.scale[index];
        if (ratio <= 0) {
          field.vx[index] = 0;
          field.vy[index] = 0;
          continue;
        }
        let vx = field.vx[index];
        let vy = field.vy[index];
        const into = vx * mask.nx[index] + vy * mask.ny[index];
        if (into < 0) {
          vx -= mask.nx[index] * into * wall;
          vy -= mask.ny[index] * into * wall;
        }
        const keep = (25 * ratio) / (1 + 24 * ratio);
        field.vx[index] = vx * keep;
        field.vy[index] = vy * keep;
      }
    }
  }

  private staticFlowGeometryFor(
    gridWidth: number,
    gridHeight: number,
    worldWidth: number,
    worldHeight: number,
    includeTerrain: boolean
  ): StaticFlowGeometry {
    const key = staticFlowGeometryKey(gridWidth, gridHeight, worldWidth, worldHeight, includeTerrain);
    if (this.staticFlowGeometry?.key !== key) {
      this.staticFlowGeometry = buildStaticFlowGeometry(
        gridWidth,
        gridHeight,
        worldWidth,
        worldHeight,
        includeTerrain ? TERRAIN_FEATURES : null,
        EDDY_ZONES
      );
    }
    return this.staticFlowGeometry;
  }

  private createEmitterFlowInfluences(): EmitterFlowInfluence[] {
    const influences: EmitterFlowInfluence[] = [];
    const strataMap = isStrataVentMap(this.settings);

    if (this.settings.secondaryEmittersEnabled && this.state.foodEmitters.length > 0) {
      const outputScale = this.settings.secondaryEmitterOutputMultiplier * ventFlowScale(this.settings.ventOutput);
      if (outputScale > 0) {
        for (const emitter of this.state.foodEmitters) {
          // Side pores are numerous visual/food seep sources. Letting every tiny pore
          // influence every flow-grid cell made the whole sim expensive for little
          // ecological payoff, so only larger secondary sources shape the global field.
          if (emitter.kind === "sidePore") continue;

          const activity = this.effectiveEmitterActivity(emitter);
          const strataScale =
            !strataMap ? 1 : emitter.kind === "microStack" ? 0.82 : emitter.kind === "diffuseSeep" || emitter.kind === "baseCrack" ? 0.74 : 0.62;
          const strengthBase = emitter.flowStrength * activity * outputScale * strataScale;
          if (strengthBase < 0.002) continue;

          const spread = Math.max(6, emitter.spread);
          const range = spread * (strataMap ? 2.65 : 3);
          influences.push({
            kind: emitter.kind,
            x: emitter.x,
            y: emitter.y,
            dirX: Math.cos(emitter.direction),
            dirY: Math.sin(emitter.direction),
            spreadSq: spread * spread,
            rangeSq: range * range,
            strengthBase,
            sideSway: emitter.x * 0.03
          });
        }
      }
    }

    if (this.settings.bottomSeepsEnabled && this.state.bottomSeeps.length > 0 && this.settings.bottomSeepOutput > 0) {
      const seepScale = this.settings.bottomSeepOutput * (strataMap ? 0.52 : 0.68);
      for (const seep of this.state.bottomSeeps) {
        const activity = this.effectiveBottomSeepActivity(seep);
        const strengthBase = seep.flowStrength * activity * seepScale;
        if (strengthBase < 0.0015) continue;

        const origin = this.bottomSeepPoint(seep, hashStringToUnit(seep.id));
        const direction = -Math.PI / 2 + Math.sin(this.state.elapsedTicks * 0.006 + seep.pulsePhase) * 0.16;
        const spread = Math.max(8, seep.spread);
        const range = seep.kind === "diffuseSeepBand" ? spread * (strataMap ? 2.1 : 2.4) : spread * (strataMap ? 2.35 : 2.8);
        influences.push({
          kind: seep.kind,
          x: origin.x,
          y: origin.y,
          dirX: Math.cos(direction),
          dirY: Math.sin(direction),
          spreadSq: spread * spread,
          rangeSq: range * range,
          strengthBase,
          sideSway: seep.pulsePhase
        });
      }
    }
    return influences;
  }

  /**
   * settings.foodSupply: scales food particles, clouds and haze from sources, not their chemistry.
   * Missing: TERRAIN_FOOD_SUPPLY in terrain worlds, 1 in classic.
   */
  private foodSupply(): number {
    const value = this.settings.foodSupply;
    const scale = this.producerFirst() ? PRODUCER.abioticFood : 1;
    if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value) * scale;
    return (this.terrainFor() ? TERRAIN_FOOD_SUPPLY : 1) * scale;
  }

  /** Food web overhaul, direction A: producer-first world (settings.producerFirst). */
  private producerFirst(): boolean {
    const value = this.settings.producerFirst;
    return typeof value === "number" && value > 0;
  }

  /** Food web overhaul, direction B: carbon as a second currency (settings.carbonCurrency). */
  private carbonOn(): boolean {
    const value = this.settings.carbonCurrency;
    return typeof value === "number" && value > 0;
  }

  /** Carbon a cell must hold to divide. */
  private carbonQuota(cell: Protocell): number {
    const scale = cell.baseSize / FOUNDER_SIZE;
    return CARBON.quota * scale * scale;
  }

  /** Carbon that comes with organic food, prey or dissolved organics worth `energy` (carbon currency only). */
  private gainCarbon(cell: Protocell, energy: number): void {
    if (energy > 0) cell.carbon = Math.min(this.carbonQuota(cell) * 2, (cell.carbon ?? 0) + energy);
  }

  private spawnFood(dt: number): void {
    const output = this.settings.ventOutput;
    const foodSupply = this.foodSupply();
    const volcanicBoost = volcanicEventIntensity(this.volcanicEventTimer);
    const sourceCloudFraction = this.sourceCloudFraction();
    for (const [index, vent] of this.state.vents.entries()) {
      const visual = this.ventSpec(index);
      const activity = effectiveActivity(vent);
      const pulseBoost = vent.pulseTimer > 0 ? 0.055 + vent.pulseStrength * 0.075 : 0;
      const steadyTrickle = (0.026 + visual.openings * 0.004 + visual.jet * 0.006) * Math.max(0.4, output);
      const emissionRate =
        (steadyTrickle +
          (activity * (0.02 + visual.jet * 0.01) + pulseBoost) * output +
          volcanicBoost * (0.34 + visual.jet * 0.18) * Math.max(1, output * 0.75)) *
        dt *
        foodSupply;
      this.foodEmitBudgets[index] += emissionRate;
      let spawnCount = Math.floor(this.foodEmitBudgets[index]);
      this.foodEmitBudgets[index] -= spawnCount;
      if (random() < this.foodEmitBudgets[index]) {
        spawnCount += 1;
        this.foodEmitBudgets[index] = Math.max(0, this.foodEmitBudgets[index] - 1);
      }

      spawnCount = Math.min(
        spawnCount,
        Math.ceil((volcanicBoost > 0.08 ? 26 : vent.pulseTimer > 0 ? 7 : 4) + output * (volcanicBoost > 0.08 ? 5 : 3.2))
      );
      const aggregateCount = sourceCloudFraction > 0 ? Math.floor(spawnCount * sourceCloudFraction) : 0;
      const tracerCount = spawnCount - aggregateCount;
      if (aggregateCount > 0) this.addVentSourceCloud(vent, activity, volcanicBoost, aggregateCount);
      for (let i = 0; i < tracerCount; i += 1) {
        this.state.chemicalParticles.push(this.createVentFoodParticle(vent, activity, volcanicBoost));
      }

      if (this.settings.chemicalHazeEnabled && this.settings.chemicalHazeVentFraction > 0) {
        const mouthX = ventMouthX(vent, this.settings.worldWidth, this.ventSpecs, this.settings);
        const hazeRadius = vent.radius * visual.spread * 1.8 + this.settings.worldWidth * 0.018;
        const hazeAmount =
          (0.1 + activity * 0.09 + volcanicBoost * 0.42) *
          Math.max(0.35, output) *
          this.settings.chemicalHazeVentFraction *
          dt *
          foodSupply;
        this.addChemicalHaze(mouthX, vent.y + 4, hazeAmount, hazeRadius);
      }
    }

    this.spawnSecondaryEmitterFood(dt, sourceCloudFraction);
    this.spawnBottomSeepEnergy(dt, sourceCloudFraction);

    if (!usesImageMappedEnvironment(this.settings) && this.settings.offscreenFoodInflow > 0) {
      const currentBoost = 0.85 + this.settings.oceanSwell * 0.72 + this.settings.bottomCurrentStrength * 0.24 + this.settings.eddyStrength * 0.1;
      this.offscreenFoodBudget += this.settings.offscreenFoodInflow * (0.22 + this.settings.offscreenFoodInflow * 0.035) * currentBoost * dt;
      let spawnCount = Math.floor(this.offscreenFoodBudget);
      this.offscreenFoodBudget -= spawnCount;
      if (random() < this.offscreenFoodBudget) {
        spawnCount += 1;
        this.offscreenFoodBudget = Math.max(0, this.offscreenFoodBudget - 1);
      }

      spawnCount = Math.min(spawnCount, Math.ceil(6 + this.settings.offscreenFoodInflow * 4.4));
      const aggregateCount = sourceCloudFraction > 0 ? Math.floor(spawnCount * sourceCloudFraction * 0.72) : 0;
      const tracerCount = spawnCount - aggregateCount;
      if (aggregateCount > 0) this.addOffscreenSourceCloud(aggregateCount);
      for (let i = 0; i < tracerCount; i += 1) this.state.chemicalParticles.push(this.createOffscreenFoodParticle());
    }
  }

  private sourceCloudFraction(): number {
    if (!this.settings.foodCloudsEnabled) return 0;
    const active = this.activeFoodParticleCount();
    const threshold = this.foodCloudActivationThreshold();
    if (active <= threshold) return 0;
    const overload = active / threshold;
    return isStrataVentMap(this.settings)
      ? clamp(0.16 + (overload - 1) * 0.12, 0.16, 0.58)
      : clamp(0.32 + (overload - 1) * 0.28, 0.32, 0.9);
  }

  private foodCloudActivationThreshold(): number {
    return Math.max(
      1,
      isStrataVentMap(this.settings)
        ? Math.max(this.settings.foodCloudActivationParticleCount, 9000)
        : this.settings.foodCloudActivationParticleCount
    );
  }

  private activeFoodParticleCount(): number {
    let active = 0;
    for (const particle of this.state.chemicalParticles) {
      if (!particle.settled) active += 1;
    }
    return active;
  }

  private spawnSecondaryEmitterFood(dt: number, sourceCloudFraction: number): void {
    if (!this.settings.secondaryEmittersEnabled || this.state.foodEmitters.length === 0) return;
    if (this.secondaryEmitterBudgets.length !== this.state.foodEmitters.length) {
      this.secondaryEmitterBudgets = this.state.foodEmitters.map(() => 0);
    }

    const outputScale = Math.max(0, this.settings.ventOutput);
    const multiplier = Math.max(0, this.settings.secondaryEmitterOutputMultiplier) * this.foodSupply();
    const volcanicBoost = volcanicEventIntensity(this.volcanicEventTimer);

    for (const [index, emitter] of this.state.foodEmitters.entries()) {
      const activity = this.effectiveEmitterActivity(emitter);
      const pulseBoost = this.parentEmitterPulse(emitter) * emitter.pulseCoupling;
      if (this.settings.chemicalHazeEnabled && this.settings.chemicalHazeSeepFraction > 0) {
        const kindHazeScale =
          emitter.kind === "sidePore" ? 0.035 : emitter.kind === "baseCrack" || emitter.kind === "diffuseSeep" ? 0.08 : 0.055;
        this.addChemicalHaze(
          emitter.x,
          emitter.y,
          emitter.output * multiplier * activity * kindHazeScale * this.settings.chemicalHazeSeepFraction * dt,
          Math.max(8, emitter.spread * (emitter.kind === "sidePore" ? 1.4 : 2.1))
        );
      }
      const emissionRate =
        emitter.output *
        multiplier *
        (0.022 + activity * 0.024 + pulseBoost * 0.028 + volcanicBoost * emitter.pulseCoupling * 0.05) *
        Math.max(0.35, outputScale) *
        dt;
      this.secondaryEmitterBudgets[index] += emissionRate;
      let spawnCount = Math.floor(this.secondaryEmitterBudgets[index]);
      this.secondaryEmitterBudgets[index] -= spawnCount;
      if (random() < this.secondaryEmitterBudgets[index]) {
        spawnCount += 1;
        this.secondaryEmitterBudgets[index] = Math.max(0, this.secondaryEmitterBudgets[index] - 1);
      }

      spawnCount = Math.min(spawnCount, emitter.kind === "diffuseSeep" ? 2 : emitter.kind === "microStack" ? 5 : 3);
      const aggregateCount = sourceCloudFraction > 0 ? Math.floor(spawnCount * sourceCloudFraction * (emitter.kind === "microStack" ? 0.68 : 0.52)) : 0;
      const tracerCount = spawnCount - aggregateCount;
      if (aggregateCount > 0) this.addEmitterSourceCloud(emitter, aggregateCount, activity);
      for (let particle = 0; particle < tracerCount; particle += 1) {
        this.state.chemicalParticles.push(this.createEmitterFoodParticle(emitter, activity));
      }
    }
  }

  private spawnBottomSeepEnergy(dt: number, sourceCloudFraction: number): void {
    if (!this.settings.bottomSeepsEnabled || this.state.bottomSeeps.length === 0 || this.settings.bottomSeepOutput <= 0) return;
    if (this.bottomSeepBudgets.length !== this.state.bottomSeeps.length) {
      this.bottomSeepBudgets = this.state.bottomSeeps.map(() => 0);
    }

    const outputScale = this.settings.bottomSeepOutput * Math.max(0.25, this.settings.ventOutput * 0.45) * this.foodSupply();
    for (const [index, seep] of this.state.bottomSeeps.entries()) {
      const activity = this.effectiveBottomSeepActivity(seep);
      const particleFraction = clamp(seep.denseFraction + seep.floatyFraction, 0, 1);
      const particleRate = seep.output * outputScale * activity * particleFraction * 0.026 * dt;
      this.bottomSeepBudgets[index] += particleRate;
      let spawnCount = Math.floor(this.bottomSeepBudgets[index]);
      this.bottomSeepBudgets[index] -= spawnCount;
      if (random() < this.bottomSeepBudgets[index]) {
        spawnCount += 1;
        this.bottomSeepBudgets[index] = Math.max(0, this.bottomSeepBudgets[index] - 1);
      }

      spawnCount = Math.min(spawnCount, seep.kind === "diffuseSeepBand" ? 1 : seep.kind === "crackSeep" ? 2 : 3);
      const aggregateCount = sourceCloudFraction > 0 ? Math.floor(spawnCount * sourceCloudFraction * (seep.kind === "crackSeep" ? 0.68 : 0.46)) : 0;
      const tracerCount = spawnCount - aggregateCount;
      if (aggregateCount > 0) this.addBottomSeepSourceCloud(seep, aggregateCount, activity);
      for (let particle = 0; particle < tracerCount; particle += 1) {
        this.state.chemicalParticles.push(this.createBottomSeepFoodParticle(seep, activity));
      }

      if (this.settings.chemicalHazeEnabled && seep.hazeFraction > 0) {
        const origin = this.bottomSeepPoint(seep, 0.5 + Math.sin(this.state.elapsedTicks * 0.003 + seep.pulsePhase) * 0.18);
        const hazeAmount =
          seep.output *
          outputScale *
          activity *
          seep.hazeFraction *
          this.settings.chemicalHazeSeepFraction *
          0.56 *
          dt;
        this.addChemicalHaze(origin.x, origin.y, hazeAmount, Math.max(10, seep.spread * (seep.kind === "diffuseSeepBand" ? 1.15 : 1.8)));
      }
    }
  }

  private addBottomSeepSourceCloud(seep: BottomSeepEmitter, count: number, activity: number): void {
    if (count <= 0) return;
    const strataMap = isStrataVentMap(this.settings);
    const origin = this.bottomSeepPoint(seep, random());
    const energy = count * (0.3 + activity * 0.11 + seep.output * 0.16);
    const radius = clamp(8 + Math.sqrt(energy) * 2.2 + seep.spread * 0.14, 10, this.settings.foodCloudMaxRadius * 0.56);
    const cloud: FoodCloud = {
      id: this.state.counters.nextFoodCloudId++,
      x: origin.x + randomBetween(-0.5, 0.5) * seep.spread * 0.22,
      y: origin.y - randomBetween(0, 1) * seep.spread * 0.12,
      vx: randomBetween(-0.014, 0.014) * (strataMap ? 0.9 : 1),
      vy: strataMap ? (seep.kind === "diffuseSeepBand" ? 0.002 : -0.004) : seep.kind === "crackSeep" ? 0.016 : seep.kind === "microSeep" ? -0.006 : 0.008,
      radius,
      energy,
      density: 0,
      age: 0,
      kind: seep.denseFraction > 0.55 ? "sedimentCloud" : seep.denseFraction > 0.32 ? "mixedCloud" : "plumeCloud"
    };
    updateFoodCloudDensity(cloud);
    this.addOrMergeFoodCloud(cloud);
  }

  private createBottomSeepFoodParticle(seep: BottomSeepEmitter, activity: number): ChemicalParticle {
    const strataMap = isStrataVentMap(this.settings);
    const particleShare = Math.max(0.001, seep.denseFraction + seep.floatyFraction);
    const kind = random() < seep.denseFraction / particleShare ? "dense" : "floaty";
    const profile = foodProfile(kind);
    const origin = this.bottomSeepPoint(seep, random());
    const direction = -Math.PI / 2 + Math.sin(this.state.elapsedTicks * 0.006 + seep.pulsePhase) * 0.24 + randomBetween(-0.18, 0.18);
    const spread = Math.max(6, seep.spread);
    const lateral = randomBetween(-0.5, 0.5) * spread * (seep.kind === "diffuseSeepBand" ? 0.42 : 0.22);
    const dirX = Math.cos(direction);
    const dirY = Math.sin(direction);
    const nx = -dirY;
    const ny = dirX;

    return {
      id: this.state.counters.nextChemicalParticleId++,
      x: origin.x + nx * lateral,
      y: origin.y + ny * lateral * 0.14,
      vx: dirX * seep.flowStrength * (strataMap ? 0.11 + activity * 0.035 : 0.12 + activity * 0.05) + randomBetween(-0.5, 0.5) * (strataMap ? 0.032 : 0.035),
      vy:
        dirY * seep.flowStrength * (strataMap ? 0.1 + activity * 0.035 : 0.12 + activity * 0.05) +
        profile.initialVy * (kind === "dense" ? 0.7 : 0.55) +
        (kind === "dense" ? profile.settlingSpeed * (strataMap ? 0.34 : 0.55) : strataMap ? -0.006 : 0.004) +
        randomBetween(strataMap ? -0.012 : -0.01, strataMap ? 0.01 : 0.012),
      age: FRESH_FOOD_TICKS * (0.4 + random() * 0.8),
      energy: clamp(0.3 + activity * 0.12 + random() * 0.2, 0.24, 0.7),
      size: profile.size * (0.78 + random() * 0.48),
      kind,
      buoyancy: kind === "dense" ? clamp(profile.buoyancy * (strataMap ? 0.78 : 0.8), 0.02, 0.24) : clamp(profile.buoyancy * (strataMap ? 0.92 : 0.72), 0.48, 0.94),
      settlingSpeed: profile.settlingSpeed * (kind === "dense" ? (strataMap ? 0.9 : 1.18) : strataMap ? 0.58 : 1.02),
      flowCoupling: profile.flowCoupling * (kind === "dense" ? (strataMap ? 0.78 : 0.72) : strataMap ? 0.96 : 0.86),
      settled: false
    };
  }

  private effectiveBottomSeepActivity(seep: BottomSeepEmitter): number {
    const slowPulse = 0.86 + Math.sin(this.state.elapsedTicks * 0.006 + seep.pulsePhase) * 0.14;
    const microPulse = seep.kind === "microSeep" ? intermittentEmitterPulse(seep.id, this.state.elapsedTicks) * 0.22 : 0;
    return clamp(seep.activity * slowPulse + microPulse, 0.08, 1.45);
  }

  private bottomSeepPoint(seep: BottomSeepEmitter, t: number): { x: number; y: number } {
    const x2 = seep.x2 ?? seep.x;
    const y2 = seep.y2 ?? seep.y;
    const clamped = clamp(t, 0, 1);
    return {
      x: lerp(seep.x, x2, clamped),
      y: lerp(seep.y, y2, clamped)
    };
  }

  private addVentSourceCloud(vent: Vent, activity: number, volcanicBoost: number, count: number): void {
    if (count <= 0) return;
    const strataMap = isStrataVentMap(this.settings);
    const visual = this.ventSpec(vent.id - 1);
    const denseShare = clamp(this.settings.denseFoodFraction * 0.82 + (visual.jet < 0.7 ? 0.08 : 0), 0, 0.8);
    const energy = count * (0.58 + activity * 0.14 + volcanicBoost * 0.16);
    const mouthX = ventMouthX(vent, this.settings.worldWidth, this.ventSpecs, this.settings);
    const radius = clamp(10 + Math.sqrt(energy) * 2.7 + vent.radius * visual.spread * 0.42, 14, this.settings.foodCloudMaxRadius * 0.82);
    const cloud: FoodCloud = {
      id: this.state.counters.nextFoodCloudId++,
      x: mouthX + randomBetween(-0.5, 0.5) * radius * 0.25,
      y: vent.y + randomBetween(0, 8),
      vx: visual.direction * (strataMap ? 0.095 + activity * 0.04 : 0.09 + activity * 0.04) + visual.lean * (strataMap ? 0.48 : 0.42) + randomBetween(-0.035, 0.035) * (strataMap ? 1.2 : 1),
      vy: strataMap ? -0.02 - activity * visual.jet * 0.014 - volcanicBoost * 0.032 : -0.055 - activity * visual.jet * 0.035 - volcanicBoost * 0.08,
      radius,
      energy,
      density: 0,
      age: 0,
      kind: denseShare > 0.5 ? "mixedCloud" : "plumeCloud"
    };
    updateFoodCloudDensity(cloud);
    this.addOrMergeFoodCloud(cloud);
  }

  private addOffscreenSourceCloud(count: number): void {
    if (count <= 0) return;
    const denseShare = this.settings.denseFoodFraction;
    const energy = count * (0.36 + denseShare * 0.26);
    const fromLeft = random() < 0.5;
    const y = this.settings.worldHeight * (0.18 + random() * 0.62);
    const x = fromLeft ? -18 : this.settings.worldWidth + 18;
    const radius = clamp(12 + Math.sqrt(energy) * 2.5, 14, this.settings.foodCloudMaxRadius * 0.72);
    const cloud: FoodCloud = {
      id: this.state.counters.nextFoodCloudId++,
      x,
      y,
      vx: (fromLeft ? 0.12 : -0.12) + randomBetween(-0.025, 0.025),
      vy: denseShare > 0.35 ? 0.035 : 0.004,
      radius,
      energy,
      density: 0,
      age: 0,
      kind: denseShare > 0.55 ? "sedimentCloud" : denseShare > 0.24 ? "mixedCloud" : "plumeCloud"
    };
    updateFoodCloudDensity(cloud);
    this.addOrMergeFoodCloud(cloud);
  }

  private addEmitterSourceCloud(emitter: FoodEmitter, count: number, activity: number): void {
    const strataMap = isStrataVentMap(this.settings);
    const energy = count * (0.36 + activity * 0.14 + emitter.output * 0.08);
    const radius = clamp(8 + Math.sqrt(energy) * 2.35 + emitter.spread * 0.16, 10, this.settings.foodCloudMaxRadius * 0.62);
    const cloud: FoodCloud = {
      id: this.state.counters.nextFoodCloudId++,
      x: emitter.x + randomBetween(-0.5, 0.5) * emitter.spread * 0.4,
      y: emitter.y + randomBetween(-0.5, 0.5) * emitter.spread * 0.2,
      vx: Math.cos(emitter.direction) * emitter.flowStrength * (strataMap ? 0.16 : 0.12) + randomBetween(-0.015, 0.015) * (strataMap ? 1.25 : 1),
      vy: Math.sin(emitter.direction) * emitter.flowStrength * (strataMap ? 0.055 : 0.12) + (strataMap ? (emitter.kind === "microStack" || emitter.kind === "sidePore" ? -0.008 : 0.002) : emitter.kind === "baseCrack" || emitter.kind === "diffuseSeep" ? 0.016 : -0.02),
      radius,
      energy,
      density: 0,
      age: 0,
      kind: emitterFoodCloudKind(emitter)
    };
    updateFoodCloudDensity(cloud);
    this.addOrMergeFoodCloud(cloud);
  }

  private createEmitterFoodParticle(emitter: FoodEmitter, activity: number): ChemicalParticle {
    const strataMap = isStrataVentMap(this.settings);
    const kind = random() < emitter.denseFraction ? "dense" : "floaty";
    const profile = foodProfile(kind);
    const spread = Math.max(4, emitter.spread);
    const lateralScale =
      emitter.kind === "baseCrack" ? 0.58 : emitter.kind === "diffuseSeep" ? 0.55 : emitter.kind === "sidePore" ? 0.12 : 0.25;
    const alongScale = emitter.kind === "baseCrack" ? 0.05 : emitter.kind === "sidePore" ? 0.08 : 0.12;
    const lateral = randomBetween(-0.5, 0.5) * spread * lateralScale;
    const along = randomBetween(0, 1) * spread * alongScale;
    const dirX = Math.cos(emitter.direction);
    const dirY = Math.sin(emitter.direction);

    return {
      id: this.state.counters.nextChemicalParticleId++,
      x: emitter.x + lateral - dirY * along,
      y: emitter.y + randomBetween(-0.5, 0.5) * spread * 0.12 + dirY * along,
      vx: dirX * emitter.flowStrength * (strataMap ? 0.2 + activity * 0.07 : 0.18 + activity * 0.08) + randomBetween(-0.5, 0.5) * (strataMap ? 0.082 : 0.08),
      vy:
        dirY * emitter.flowStrength * (strataMap ? 0.065 + activity * 0.025 : 0.18 + activity * 0.08) +
        profile.initialVy +
        (kind === "dense" ? profile.settlingSpeed * (strataMap ? 0.38 : 0.6) : strataMap ? -0.002 : 0) +
        randomBetween(strataMap ? -0.008 : -0.015, strataMap ? 0.014 : 0.015),
      age: emitter.kind === "diffuseSeep" || emitter.kind === "baseCrack" ? FRESH_FOOD_TICKS * random() * 0.5 : 0,
      energy: clamp(0.38 + activity * 0.12 + random() * 0.24, 0.28, 0.8),
      size: profile.size * (0.82 + random() * 0.56),
      kind,
      buoyancy: clamp((profile.buoyancy + activity * profile.activityBuoyancy * emitter.pulseCoupling) * (strataMap ? (kind === "dense" ? 0.94 : 1.04) : 1), 0, 1),
      settlingSpeed: profile.settlingSpeed * (emitter.kind === "baseCrack" || emitter.kind === "diffuseSeep" ? (strataMap ? 0.78 : 1.12) : strataMap ? 0.68 : 1),
      flowCoupling: profile.flowCoupling * (emitter.kind === "baseCrack" || emitter.kind === "diffuseSeep" ? (strataMap ? 0.86 : 0.82) : strataMap ? 1.05 : 1),
      settled: false
    };
  }

  private effectiveEmitterActivity(emitter: FoodEmitter): number {
    const parentPulse = this.parentEmitterPulse(emitter);
    const parentActivity = this.parentEmitterActivity(emitter);
    const sidePorePulse = emitter.kind === "sidePore" ? intermittentEmitterPulse(emitter.id, this.state.elapsedTicks) * 0.32 : 0;
    return clamp(emitter.activity * (0.82 + parentActivity * 0.18) + parentPulse * emitter.pulseCoupling + sidePorePulse, 0.08, 2.2);
  }

  private parentEmitterActivity(emitter: FoodEmitter): number {
    if (!emitter.parentVentId) return 1;
    const parentId = Number(emitter.parentVentId.replace("vent_", ""));
    const parent = this.state.vents.find((vent) => vent.id === parentId);
    return parent ? effectiveActivity(parent) : 1;
  }

  private parentEmitterPulse(emitter: FoodEmitter): number {
    if (!emitter.parentVentId) return 0;
    const parentId = Number(emitter.parentVentId.replace("vent_", ""));
    const parent = this.state.vents.find((vent) => vent.id === parentId);
    if (!parent || parent.pulseTimer <= 0) return 0;
    return clamp(parent.pulseStrength * parent.pulseTimer / 120, 0, 1.8);
  }

  private createVentFoodParticle(vent: Vent, activity: number, volcanicBoost = 0): ChemicalParticle {
    const strataMap = isStrataVentMap(this.settings);
    const visual = this.ventSpec(vent.id - 1);
    const kind = pickFoodKind(this.settings.denseFoodFraction);
    const profile = foodProfile(kind);
    const openingIndex = Math.floor(random() * visual.openings);
    const mouthRadius = Math.max(4, vent.radius);
    const openingOffset = (openingIndex - (visual.openings - 1) / 2) * mouthRadius * 0.42;
    const mouthX = ventMouthX(vent, this.settings.worldWidth, this.ventSpecs, this.settings);
    return {
      id: this.state.counters.nextChemicalParticleId++,
      x: mouthX + openingOffset + randomBetween(-0.5, 0.5) * mouthRadius * visual.spread * 0.5,
      y: vent.y + random() * 7,
      vx:
        visual.direction * (strataMap ? 0.105 + activity * 0.05 : 0.13 + activity * 0.07 + this.settings.ventOutput * 0.012) +
        visual.lean * (strataMap ? 0.46 : 0.55) +
        volcanicBoost * (strataMap ? 0.06 : 0.12) +
        randomBetween(-0.5, 0.5) * (strataMap ? 0.07 + volcanicBoost * 0.05 : 0.14 + volcanicBoost * 0.12 + this.settings.ventOutput * 0.01),
      vy:
        (strataMap ? -0.004 : -0.1) -
        activity * visual.jet * (strataMap ? 0.006 + this.settings.ventOutput * 0.0015 : 0.08 + this.settings.ventOutput * 0.012) * (kind === "dense" ? 0.38 : 1) +
        -volcanicBoost * (strataMap ? 0.018 + visual.jet * 0.018 : 0.11 + visual.jet * 0.12) * (kind === "dense" ? 0.45 : 1) +
        profile.initialVy +
        randomBetween(strataMap ? -0.004 : -0.02, strataMap ? 0.014 : 0.02),
      age: 0,
      energy: clamp(0.58 + activity * 0.17 + volcanicBoost * 0.12 + random() * 0.28, 0.42, 1),
      size: profile.size * (0.9 + random() * (0.7 + visual.spread * 0.14)),
      kind,
      buoyancy: clamp(
        profile.buoyancy +
          activity * profile.activityBuoyancy * (strataMap ? 0.55 : 1) +
          volcanicBoost * profile.eventBuoyancy +
          Math.min(profile.outputBuoyancy, this.settings.ventOutput * (strataMap ? 0.003 : 0.006)),
        0,
        1
      ),
      settlingSpeed: profile.settlingSpeed * (strataMap ? (kind === "dense" ? 0.78 : 0.62) : 1),
      flowCoupling: profile.flowCoupling * (strataMap ? 1.08 : 1),
      settled: false
    };
  }

  private createOffscreenFoodParticle(): ChemicalParticle {
    const kind = pickFoodKind(this.settings.denseFoodFraction);
    const profile = foodProfile(kind);
    const marineSnow = kind === "dense" && random() < 0.42;
    const lowerBias = random() ** (kind === "dense" ? 0.92 : 0.72);
    const y = marineSnow ? -18 - random() * 36 : this.settings.worldHeight * (0.12 + lowerBias * (kind === "dense" ? 0.62 : 0.74));
    const probeX = marineSnow ? this.settings.worldWidth * (0.34 + random() * 0.32) : this.settings.worldWidth * (0.44 + random() * 0.24);
    const flow = this.sampleFlow(probeX, y);
    const side = Math.abs(flow.vx) < 0.012 ? (random() < 0.5 ? -1 : 1) : flow.vx > 0 ? -1 : 1;
    const x = marineSnow ? probeX : side < 0 ? -28 - random() * 32 : this.settings.worldWidth + 28 + random() * 32;
    const inboundSpeed = marineSnow ? randomBetween(-0.03, 0.03) : 0.13 + this.settings.offscreenFoodInflow * 0.024 + Math.abs(flow.vx) * 1.35;
    const age = kind === "dense" ? FRESH_FOOD_TICKS * (0.8 + random() * 1.35) : FRESH_FOOD_TICKS * (0.08 + random() * 0.65);

    return {
      id: this.state.counters.nextChemicalParticleId++,
      x,
      y,
      vx: marineSnow ? inboundSpeed + flow.vx * 0.22 : side < 0 ? inboundSpeed : -inboundSpeed,
      vy: flow.vy * profile.flowCoupling * 0.7 + profile.initialVy + (marineSnow ? profile.settlingSpeed * 2.6 : 0.004) + randomBetween(-0.02, 0.02),
      age,
      energy: clamp(0.36 + random() * 0.46, 0.28, 0.9),
      size: profile.size * (0.9 + random() * 0.7),
      kind,
      buoyancy: profile.buoyancy,
      settlingSpeed: profile.settlingSpeed,
      flowCoupling: profile.flowCoupling,
      settled: false
    };
  }

  private updateFood(dt: number): void {
    const width = this.settings.worldWidth;
    const height = this.settings.worldHeight;
    const strataMap = isStrataVentMap(this.settings);
    const particleCount = this.state.chemicalParticles.length;
    const compactionStart = strataMap ? Math.max(SETTLED_PARTICLE_COMPACTION_START, 950) : SETTLED_PARTICLE_COMPACTION_START;
    const compactSettledParticles = particleCount > compactionStart;
    const settledCompactionPressure = clamp(
      (particleCount - compactionStart) / compactionStart,
      0,
      12
    );
    const nextParticles: ChemicalParticle[] = [];
    const habitatBuckets = habitatZoneBucketsFor(this.state.habitatZones, width, height);
    this.prepareVentLift();
    const terrain = this.terrainFor();
    const rock = this.terrainProbe;

    const dissolveRate = this.foodDissolveRate();
    const dissolveKeep = dissolveRate > 0 ? Math.pow(1 - Math.min(0.5, dissolveRate), dt) : 1;
    const carbonPerUnit = this.settings.environmentFieldsEnabled === false ? 0 : this.settings.foodEnergyValue * METABOLISM.dissolvedFoodCarbon;
    for (const particle of this.state.chemicalParticles) {
      if (particle.energy <= 0) continue;
      particle.age += dt;
      if (dissolveKeep < 1 && !particle.settled) {
        // Drifting food dissolves into organic carbon (ecology update). Settled food is left to the deposit.
        const kept = particle.energy * dissolveKeep;
        const gone = kept < FOOD_DISSOLVED_MIN ? particle.energy : particle.energy - kept;
        if (carbonPerUnit > 0) this.envFields.deposit(ENV_C, particle.x, particle.y, gone * carbonPerUnit);
        particle.energy -= gone;
        if (particle.energy <= 0) continue;
      }
      if (terrain) {
        // Rock is solid: a particle that drifted into a wall or a ceiling is put back outside and slides along it.
        terrain.probe(particle.x, particle.y, rock);
        if (rock.d < 0) {
          particle.x += rock.nx * (0.5 - rock.d);
          particle.y += rock.ny * (0.5 - rock.d);
          const into = particle.vx * rock.nx + particle.vy * rock.ny;
          if (into < 0) {
            particle.vx -= rock.nx * into;
            particle.vy -= rock.ny * into;
          }
        }
      }
      // Ledges catch sinking food, so the ground is whatever lies below the particle.
      const bottomY =
        (terrain ? terrain.groundBelow(particle.x, particle.y - 2) : substrateSurfaceY(particle.x, width, height, this.settings)) - particle.size * 0.6;
      const weight = foodWeightFactor(particle);
      if (shouldPrecompactSettledParticle(particle, compactSettledParticles, settledCompactionPressure, weight, bottomY)) {
        this.addFoodDeposit(particle.x, particle.energy);
        continue;
      }

      const ventLift = this.estimateVentLift(particle.x, particle.y);
      const habitat = sampleHabitatZones(this.state.habitatZones, particle.x, particle.y, width, height, this.state.elapsedTicks, habitatBuckets);
      const retention = habitat.foodRetention;
      const depositBias = habitat.depositBias;
      const inVentCore = habitat.kind === "ventCore";
      const denseFactor = particle.kind === "dense" ? 1 : 0;
      let flowVx = 0;
      let flowVy = 0;
      let flowStrength = 0;
      let upwardFlow = false;

      if (!particle.settled || particle.kind === "dense" || ventLift > 0.08 || strataMap) {
        const flow = this.sampleFlowWithHabitat(particle.x, particle.y, habitat, this.foodFlowScratch);
        flowVx = flow.vx;
        flowVy = flow.vy;
        flowStrength = Math.hypot(flowVx, flowVy);
        upwardFlow = strataMap
          ? (inVentCore || habitat.kind === "channel" || habitat.kind === "eddy") &&
            (ventLift > 0.05 || habitat.kind !== "basin") &&
            flowVy < (particle.kind === "dense" ? -0.08 : -0.04) &&
            flowStrength > (particle.kind === "dense" ? 0.1 : 0.06)
          : flowVy < (particle.kind === "dense" ? -0.09 : -0.045) && flowStrength > (particle.kind === "dense" ? 0.17 : 0.075);
      }

      if (particle.settled && upwardFlow && (!strataMap || inVentCore || habitat.kind === "channel" || particle.buoyancy > 0.5)) {
        particle.settled = false;
        particle.buoyancy = Math.max(particle.buoyancy, (0.18 + flowStrength * 0.7) * (1 - weight * 0.46) * (1 - denseFactor * 0.38));
        particle.vy -= flowStrength * (1.6 - weight * 0.68) * (1 - denseFactor * 0.48);
      }

      if (particle.settled) {
        const creepCoupling = (particle.kind === "dense" ? 0.18 : 0.08) * clamp(1 - retention * 0.52, 0.48, 1.34) * (strataMap ? 0.78 : 1);
        particle.vx += flowVx * creepCoupling * particle.flowCoupling + randomBetween(-0.5, 0.5) * (0.0012 - weight * 0.0005);
        particle.vy +=
          Math.max(0, flowVy) * (strataMap ? 0.012 : 0.018) +
          particle.settlingSpeed * (strataMap ? 0.1 : 0.18 + Math.max(0, depositBias - 1) * 0.035) +
          weight * 0.0025;
        particle.x += particle.vx * dt;
        particle.y = Math.min(bottomY, particle.y + particle.vy * dt);
        const settledXDrag = clamp((particle.kind === "dense" ? 0.74 - weight * 0.1 : 0.66 - weight * 0.14) - retention * 0.09, 0.45, 0.9);
        const settledYDrag = clamp((particle.kind === "dense" ? 0.42 - weight * 0.08 : 0.32 - weight * 0.08) - retention * 0.06, 0.22, 0.76);
        particle.vx *= Math.pow(settledXDrag, dt);
        particle.vy *= Math.pow(settledYDrag, dt);

        if (shouldDepositParticle(particle, compactSettledParticles, ventLift, depositBias, settledCompactionPressure, weight, strataMap ? 2.4 : 1)) {
          this.addFoodDeposit(particle.x, particle.energy);
          continue;
        }
      } else {
        particle.buoyancy = clamp(
          particle.buoyancy -
            (particle.kind === "dense"
              ? (strataMap ? 0.0022 + weight * 0.0026 : 0.0042 + weight * 0.0046)
              : (strataMap ? 0.00018 + weight * 0.0012 : 0.00062 + weight * 0.0024)) *
              dt,
          0,
          1
        );
        const habitatFlowPull = clamp(1 - Math.max(0, retention) * 0.2 + Math.max(0, -retention) * 0.16, 0.72, 1.22);
        const habitatSettling = clamp(1 + Math.max(0, depositBias - 1) * 0.2 - Math.max(0, 1 - depositBias) * 0.18, 0.78, 1.34);
        const distanceToFloor = bottomY - particle.y;
        const strataWaterColumn = strataMap ? clamp(distanceToFloor / Math.max(1, height * 0.38), 0, 1) : 0;
        if (strataMap) {
          const particlePhase = this.state.elapsedTicks * 0.011 + particle.id * 0.173;
          const layerShear =
            (Math.sin(particlePhase * 0.47 + particle.y * 0.013) * 0.018 +
              Math.sin(particlePhase * 0.31 + particle.x * 0.008) * 0.014) *
            (0.35 + strataWaterColumn * 0.85) *
            this.settings.oceanSwell;
          const smallEddy = Math.sin(particlePhase + particle.x * 0.011 + particle.y * 0.007) * (0.004 + strataWaterColumn * 0.006);
          flowVx += layerShear;
          flowVy = flowVy * (1 - strataWaterColumn * 0.42) + smallEddy;
        }
        const flowPull =
          (0.36 + particle.buoyancy * 0.82) *
          (1 - weight * 0.22) *
          this.settings.foodFlowCoupling *
          particle.flowCoupling *
          habitatFlowPull;
        const settling =
          (particle.settlingSpeed * (strataMap && particle.kind === "floaty" ? 0.55 : 1) +
            (1 - particle.buoyancy) * (particle.kind === "dense" ? (strataMap ? 0.075 : 0.12) : (strataMap ? 0.024 : 0.044)) +
            weight * (particle.kind === "dense" ? (strataMap ? 0.075 : 0.12) : (strataMap ? 0.025 : 0.052))) *
          habitatSettling;
        const jitter =
          (0.008 + particle.buoyancy * 0.012) *
          (1 - weight * 0.34) *
          (particle.kind === "dense" ? 0.64 : 1) *
          (1 + habitat.turbulence * 1.8) *
          (strataMap ? 1.35 + strataWaterColumn * 0.9 : 1);
        const landingInfluence = strataMap && (particle.kind === "dense" || weight > 0.68)
          ? smoothstep(height * 0.045, Math.max(5, particle.size * 2.2), distanceToFloor)
          : 0;
        const landingBrake = landingInfluence * clamp(0.46 + retention * 0.42 + Math.max(0, depositBias - 1) * 0.2, 0.26, 0.78);
        particle.vx += flowVx * flowPull * (strataMap ? 1.2 : 1) * dt + randomBetween(-0.5, 0.5) * jitter * (strataMap ? 1.15 : 1) * dt;
        particle.vy +=
          (flowVy * (flowPull + 0.12 - weight * 0.035) * (strataMap ? 0.78 : 1) -
            particle.buoyancy * (particle.kind === "dense" ? (strataMap ? 0.008 : 0.004) : (strataMap ? 0.022 : 0.015) - weight * 0.006) +
            settling +
            landingInfluence * (strataMap ? 0.004 + Math.max(0, depositBias - 1) * 0.006 : 0.012 + Math.max(0, depositBias - 1) * 0.01)) *
            dt +
          randomBetween(-0.004, 0.004) * (strataMap ? 1.15 : 1) * dt;
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        if (landingBrake > 0) {
          particle.vx *= Math.pow(clamp(1 - landingBrake, 0.2, 0.96), dt);
          particle.vy = Math.max(particle.vy, 0);
        }
        const activeXDrag = clamp((particle.kind === "dense" ? 0.86 - weight * 0.05 : 0.9 - weight * 0.06) - retention * 0.045, 0.72, 0.96);
        const activeYDrag = clamp((particle.kind === "dense" ? 0.88 - weight * 0.035 : 0.9 - weight * 0.04) - retention * 0.035, 0.72, 0.96);
        particle.vx *= Math.pow(activeXDrag, dt);
        particle.vy *= Math.pow(activeYDrag, dt);

        if (particle.y >= bottomY) {
          particle.y = bottomY;
          particle.vy = Math.min(0, particle.vy) * 0.18;
          const sweptChannel = !strataMap && depositBias < 0.75 && Math.abs(flowVx) > 0.025 && random() < 0.45;
          const strongVentLift = strataMap && (inVentCore || habitat.kind === "channel") && ventLift > 0.1 && particle.buoyancy > 0.5;
          if ((particle.kind === "dense" || !upwardFlow || particle.buoyancy < 0.3 || weight > 0.72) && !sweptChannel && !strongVentLift) {
            particle.settled = true;
            particle.vx *= strataMap ? (particle.kind === "dense" ? 0.58 : 0.46) : particle.kind === "dense" ? 0.62 : 0.4;
          } else if (strataMap) {
            particle.vy -= (0.014 + Math.max(0, -flowVy) * 0.22) * (particle.kind === "floaty" ? 1 : 0.45);
            particle.vx += flowVx * 0.16;
          }
        }
      }

      const wallMargin = width * 0.024;
      if (particle.x < wallMargin) {
        particle.vx += ((wallMargin - particle.x) / wallMargin) * 0.018 * dt;
      } else if (particle.x > width - wallMargin) {
        particle.vx -= ((particle.x - (width - wallMargin)) / wallMargin) * 0.018 * dt;
      }

      if (particle.y > -90 && particle.y < height + 90 && particle.x > -60 && particle.x < width + 60) nextParticles.push(particle);
    }

    this.state.chemicalParticles = nextParticles;
  }

  /** Per-vent values for estimateVentLift(); call once per updateFood() pass, after vents update. */
  private prepareVentLift(): void {
    const vents = this.state.vents;
    const count = vents.length;
    if (this.ventLiftY.length !== count) {
      this.ventLiftY = new Float64Array(count);
      this.ventLiftMouthX = new Float64Array(count);
      this.ventLiftDirection = new Float64Array(count);
      this.ventLiftRadiusSpread = new Float64Array(count);
      this.ventLiftActivity = new Float64Array(count);
      this.ventLiftJet = new Float64Array(count);
    }
    for (let index = 0; index < count; index += 1) {
      const vent = vents[index];
      const visual = this.ventSpec(vent.id - 1);
      this.ventLiftY[index] = vent.y;
      this.ventLiftMouthX[index] = ventMouthX(vent, this.settings.worldWidth, this.ventSpecs, this.settings);
      this.ventLiftDirection[index] = visual.direction;
      this.ventLiftRadiusSpread[index] = visual.radius * visual.spread * 1.7;
      this.ventLiftActivity[index] = effectiveActivity(vent);
      this.ventLiftJet[index] = visual.jet;
    }
    this.ventLiftFlowScale = ventFlowScale(this.settings.ventOutput);
  }

  private estimateVentLift(x: number, y: number): number {
    const width = this.settings.worldWidth;
    const height = this.settings.worldHeight;
    let lift = 0;
    for (let index = 0; index < this.ventLiftY.length; index += 1) {
      const upDistance = this.ventLiftY[index] - y;
      if (upDistance < -height * 0.03 || upDistance > height * 0.18) continue;
      const t = clamp(upDistance / (height * 0.18), 0, 1);
      const plumeX = this.ventLiftMouthX[index] + this.ventLiftDirection[index] * width * t * 0.12;
      const spread = width * (this.ventLiftRadiusSpread[index] + t * 0.055);
      const dx = x - plumeX;
      const falloff = Math.exp(-(dx * dx) / Math.max(1, spread * spread));
      lift = Math.max(lift, falloff * this.ventLiftActivity[index] * this.ventLiftJet[index] * this.ventLiftFlowScale);
    }
    return lift;
  }

  private addFoodDeposit(x: number, amount: number): void {
    const index = depositIndexForX(x, this.settings.worldWidth, this.state.depositCells.length);
    this.state.depositCells[index].amount += amount;
  }

  private updateFoodClouds(dt: number): void {
    if (this.state.foodClouds.length === 0) return;

    const nextClouds: FoodCloud[] = [];
    const strataMap = isStrataVentMap(this.settings);
    const dissolveRate = this.foodDissolveRate();
    const dissolveKeep = dissolveRate > 0 ? Math.pow(1 - Math.min(0.5, dissolveRate), dt) : 1;
    const carbonPerUnit = this.settings.environmentFieldsEnabled === false ? 0 : this.settings.foodEnergyValue * METABOLISM.dissolvedFoodCarbon;
    for (const cloud of this.state.foodClouds) {
      cloud.age += dt;
      if (dissolveKeep < 1) {
        const gone = cloud.energy * (1 - dissolveKeep);
        if (carbonPerUnit > 0) this.envFields.deposit(ENV_C, cloud.x, cloud.y, gone * carbonPerUnit);
        cloud.energy -= gone;
      }
      const flow = this.sampleFlow(cloud.x, cloud.y);
      const kindFlow = foodCloudKindFlowMultiplier(cloud.kind);
      const settling = foodCloudKindSettling(cloud.kind);

      const strataFlowScale = strataMap ? 0.94 : 1;
      cloud.vx += flow.vx * this.settings.foodCloudFlowCoupling * kindFlow * strataFlowScale * dt;
      cloud.vy += (flow.vy * this.settings.foodCloudFlowCoupling * kindFlow * strataFlowScale + settling * (strataMap ? 0.72 : 1)) * dt;
      cloud.x += cloud.vx * dt;
      cloud.y += cloud.vy * dt;
      cloud.vx *= Math.pow(this.settings.foodCloudDamping, dt);
      cloud.vy *= Math.pow(this.settings.foodCloudDamping, dt);
      cloud.radius = clamp(
        cloud.radius + (0.08 + cloud.radius * this.settings.foodCloudDiffusionRate) * dt,
        8,
        this.settings.foodCloudMaxRadius
      );

      const bottomY = substrateSurfaceY(cloud.x, this.settings.worldWidth, this.settings.worldHeight, this.settings);
      if (cloud.y + cloud.radius * 0.38 >= bottomY && (cloud.kind === "sedimentCloud" || cloud.kind === "mixedCloud")) {
        cloud.y = Math.min(cloud.y, bottomY - cloud.radius * 0.32);
        cloud.vx *= Math.pow(cloud.kind === "sedimentCloud" ? 0.84 : 0.9, dt);
        cloud.vy *= Math.pow(0.52, dt);
        const conversionRate = (cloud.kind === "sedimentCloud" ? 0.0018 : 0.0007) * (1 + cloud.density * 0.16) * (strataMap ? 0.8 : 1);
        const converted = Math.min(cloud.energy, cloud.energy * conversionRate * dt);
        if (converted > 0) {
          this.addFoodDeposit(cloud.x, converted);
          cloud.energy -= converted;
        }
      }

      updateFoodCloudDensity(cloud);
      if (
        cloud.energy >= this.settings.foodCloudMinEnergy &&
        cloud.x > -cloud.radius * 2 &&
        cloud.x < this.settings.worldWidth + cloud.radius * 2 &&
        cloud.y > -cloud.radius * 2 &&
        cloud.y < this.settings.worldHeight + cloud.radius * 2
      ) {
        nextClouds.push(cloud);
      }
    }

    this.state.foodClouds = nextClouds;
  }

  private addChemicalHaze(x: number, y: number, amount: number, radius: number): void {
    const field = this.state.chemicalHaze;
    if (!this.settings.chemicalHazeEnabled || amount <= 0 || radius <= 0 || field.width <= 0 || field.height <= 0) return;

    const gx = clamp((x / Math.max(1, this.settings.worldWidth)) * (field.width - 1), 0, field.width - 1);
    const gy = clamp((y / Math.max(1, this.settings.worldHeight)) * (field.height - 1), 0, field.height - 1);
    const cellRadius = Math.max(
      1,
      (radius / Math.max(1, this.settings.worldWidth)) * field.width,
      (radius / Math.max(1, this.settings.worldHeight)) * field.height
    );
    const minX = Math.max(0, Math.floor(gx - cellRadius));
    const maxX = Math.min(field.width - 1, Math.ceil(gx + cellRadius));
    const minY = Math.max(0, Math.floor(gy - cellRadius));
    const maxY = Math.min(field.height - 1, Math.ceil(gy + cellRadius));
    const normalizedAmount = amount / Math.max(1, cellRadius * cellRadius * 0.8);

    for (let yy = minY; yy <= maxY; yy += 1) {
      for (let xx = minX; xx <= maxX; xx += 1) {
        const dx = (xx - gx) / cellRadius;
        const dy = (yy - gy) / cellRadius;
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq > 1) continue;
        const falloff = (1 - distanceSq) ** 2;
        const index = yy * field.width + xx;
        field.energy[index] = Math.min(24, field.energy[index] + normalizedAmount * falloff);
      }
    }
  }

  private updateChemicalHaze(dt: number): void {
    const field = this.state.chemicalHaze;
    const length = field.width * field.height;
    if (length === 0) return;
    if (this.chemicalHazeScratch.length !== length) {
      this.chemicalHazeScratch = Array.from({ length }, () => 0);
    }

    const diffusion = this.settings.chemicalHazeEnabled ? clamp(this.settings.chemicalHazeDiffusionRate * dt, 0, 0.24) : 0;
    const decay = clamp((this.settings.chemicalHazeEnabled ? this.settings.chemicalHazeDecayRate : this.settings.chemicalHazeDecayRate * 8) * dt, 0, 0.4);
    const upwardBias = this.settings.chemicalHazeEnabled ? 0.018 * dt : 0;

    for (let y = 0; y < field.height; y += 1) {
      for (let x = 0; x < field.width; x += 1) {
        const index = y * field.width + x;
        const rawCurrent = field.energy[index];
        if (rawCurrent <= 0.00001) {
          this.chemicalHazeScratch[index] = 0;
          continue;
        }

        const flowVx = this.state.flowField.vx[index] ?? 0;
        const flowVy = this.state.flowField.vy[index] ?? 0;
        const sourceX = clamp(x - flowVx * 12 * dt, 0, field.width - 1);
        const sourceY = clamp(y - flowVy * 10 * dt, 0, field.height - 1);
        const sx0 = Math.floor(sourceX);
        const sy0 = Math.floor(sourceY);
        const sx1 = Math.min(field.width - 1, sx0 + 1);
        const sy1 = Math.min(field.height - 1, sy0 + 1);
        const stx = sourceX - sx0;
        const sty = sourceY - sy0;
        const si00 = sy0 * field.width + sx0;
        const si10 = sy0 * field.width + sx1;
        const si01 = sy1 * field.width + sx0;
        const si11 = sy1 * field.width + sx1;
        const sourceTop = lerp(field.energy[si00], field.energy[si10], stx);
        const sourceBottom = lerp(field.energy[si01], field.energy[si11], stx);
        const current = lerp(rawCurrent, lerp(sourceTop, sourceBottom, sty), 0.42);

        const left = field.energy[y * field.width + Math.max(0, x - 1)];
        const right = field.energy[y * field.width + Math.min(field.width - 1, x + 1)];
        const up = field.energy[Math.max(0, y - 1) * field.width + x];
        const down = field.energy[Math.min(field.height - 1, y + 1) * field.width + x];
        const neighborAverage = (left + right + up + down) * 0.25;
        this.chemicalHazeScratch[index] = Math.max(0, (current + (neighborAverage - current) * diffusion) * (1 - decay));

        if (upwardBias > 0 && y > 0 && current > 0.02) {
          this.chemicalHazeScratch[index] = Math.max(0, this.chemicalHazeScratch[index] - current * upwardBias);
          this.chemicalHazeScratch[(y - 1) * field.width + x] += current * upwardBias * 0.75;
        }
      }
    }

    for (let index = 0; index < length; index += 1) {
      field.energy[index] = Math.min(24, this.chemicalHazeScratch[index]);
      this.chemicalHazeScratch[index] = 0;
    }
  }

  private mergeDenseFoodIntoClouds(dt: number): void {
    this.foodCloudMergeTimer -= dt;
    if (this.foodCloudMergeTimer > 0) return;
    if (!this.settings.foodCloudsEnabled) return;

    const cellSize = clamp(this.settings.foodCloudMaxRadius * 0.62, 38, 62);
    this.clearFoodCloudMergeBuckets();
    let activeFoodCount = 0;
    for (const particle of this.state.chemicalParticles) {
      if (particle.settled || particle.energy <= 0) continue;
      activeFoodCount += 1;
      const key = Math.floor(particle.x / cellSize) * 1_000_000 + Math.floor(particle.y / cellSize);
      let bucket = this.foodCloudMergeBuckets.get(key);
      if (!bucket) {
        bucket = this.foodCloudMergeBucketPool.pop() ?? [];
        this.foodCloudMergeBuckets.set(key, bucket);
      }
      bucket.push(particle);
    }

    const activationThreshold = this.foodCloudActivationThreshold();
    if (activeFoodCount <= activationThreshold) {
      this.clearFoodCloudMergeBuckets();
      return;
    }
    const overload = activeFoodCount / Math.max(1, activationThreshold);
    this.foodCloudMergeTimer = overload > 2 ? 1 : overload > 1.3 ? 2 : 4;

    const mergeThreshold = Math.max(6, Math.round(this.settings.foodCloudMergeThreshold / clamp(overload, 1, 4)));

    const mergedIds = new Set<number>();
    for (const bucket of this.foodCloudMergeBuckets.values()) {
      const particles = this.foodCloudMergeScratch;
      particles.length = 0;
      for (const particle of bucket) {
        if (!mergedIds.has(particle.id)) particles.push(particle);
      }
      if (particles.length < mergeThreshold) continue;
      const cloud = this.createFoodCloudFromParticles(particles);
      this.addOrMergeFoodCloud(cloud);
      for (const particle of particles) mergedIds.add(particle.id);
    }
    this.foodCloudMergeScratch.length = 0;

    if (mergedIds.size > 0) {
      let write = 0;
      for (let read = 0; read < this.state.chemicalParticles.length; read += 1) {
        const particle = this.state.chemicalParticles[read];
        if (mergedIds.has(particle.id)) continue;
        this.state.chemicalParticles[write] = particle;
        write += 1;
      }
      this.state.chemicalParticles.length = write;
    }
    this.clearFoodCloudMergeBuckets();
  }

  private clearFoodCloudMergeBuckets(): void {
    for (const bucket of this.foodCloudMergeBuckets.values()) {
      bucket.length = 0;
      this.foodCloudMergeBucketPool.push(bucket);
    }
    this.foodCloudMergeBuckets.clear();
  }

  private createFoodCloudFromParticles(particles: ChemicalParticle[]): FoodCloud {
    let energy = 0;
    let weightedX = 0;
    let weightedY = 0;
    let vx = 0;
    let vy = 0;
    let denseEnergy = 0;
    let floatyEnergy = 0;
    let settledLikeEnergy = 0;

    for (const particle of particles) {
      const particleEnergy = Math.max(0.01, particle.energy);
      energy += particleEnergy;
      weightedX += particle.x * particleEnergy;
      weightedY += particle.y * particleEnergy;
      vx += particle.vx * particleEnergy;
      vy += particle.vy * particleEnergy;
      if (particle.kind === "dense") denseEnergy += particleEnergy;
      else floatyEnergy += particleEnergy;
      if (particle.kind === "dense" || particle.y > this.settings.worldHeight * 0.68) settledLikeEnergy += particleEnergy;
    }

    const x = weightedX / Math.max(0.0001, energy);
    const y = weightedY / Math.max(0.0001, energy);
    vx /= Math.max(0.0001, energy);
    vy /= Math.max(0.0001, energy);

    let spreadSq = 0;
    for (const particle of particles) {
      const dx = particle.x - x;
      const dy = particle.y - y;
      spreadSq += (dx * dx + dy * dy) * Math.max(0.01, particle.energy);
    }
    const spread = Math.sqrt(spreadSq / Math.max(0.0001, energy));
    const radius = clamp(Math.sqrt(energy) * 3.2 + spread * 0.42, 12, this.settings.foodCloudMaxRadius);
    const kind = foodCloudKindFromEnergy(floatyEnergy, denseEnergy, settledLikeEnergy);
    const cloud: FoodCloud = {
      id: this.state.counters.nextFoodCloudId++,
      x,
      y,
      vx,
      vy,
      radius,
      energy,
      density: 0,
      age: 0,
      kind
    };
    updateFoodCloudDensity(cloud);
    return cloud;
  }

  private addOrMergeFoodCloud(cloud: FoodCloud): void {
    for (const existing of this.state.foodClouds) {
      const dx = existing.x - cloud.x;
      const dy = existing.y - cloud.y;
      const mergeRadius = (existing.radius + cloud.radius) * 0.56;
      if (dx * dx + dy * dy > mergeRadius * mergeRadius) continue;
      mergeFoodClouds(existing, cloud, this.settings.foodCloudMaxRadius);
      return;
    }

    this.state.foodClouds.push(cloud);
  }

  private triggerVolcanicEvent(): void {
    if (this.settings.forcingEnabled) {
      const forcing = (this.state.forcing ??= createForcingState(this.state.randomSeed, this.state.vents.length));
      forcing.baseOceanSwell ??= this.settings.oceanSwell;
    }
    this.volcanicEventTimer = VOLCANIC_EVENT_DURATION - 20;
    this.emitEvent(SIM_EVENT.volcanic, -1, -1, VOLCANIC_EVENT_DURATION);
    this.settings.oceanSwell = Math.max(this.settings.oceanSwell, 0.62);
    this.state.settings.oceanSwell = this.settings.oceanSwell;

    for (const vent of this.state.vents) {
      const visual = this.ventSpec(vent.id - 1);
      vent.pulseTimer = 120;
      vent.pulseStrength = 1 + visual.jet * 0.36 + random() * 0.32;
      vent.targetActivity = clamp(Math.max(vent.targetActivity, visual.activity + 0.58), 0.32, 2.15);

      const burstCount = Math.round((24 + visual.jet * 20 + visual.openings * 5 + random() * 12) * Math.max(1, this.settings.ventOutput * 0.55));
      for (let index = 0; index < burstCount; index += 1) {
        this.state.chemicalParticles.push(this.createVentFoodParticle(vent, effectiveActivity(vent), volcanicEventIntensity(this.volcanicEventTimer)));
      }
      this.addChemicalHaze(
        ventMouthX(vent, this.settings.worldWidth, this.ventSpecs, this.settings),
        vent.y + 3,
        (0.8 + visual.jet * 0.35) * this.settings.chemicalHazeVentFraction,
        vent.radius * 2.8 + this.settings.worldWidth * 0.03
      );
    }
  }

  private rebuildSpatialGrids(): void {
    this.foodGrid.clear();
    for (const particle of this.state.chemicalParticles) this.foodGrid.insert(particle);

    this.foodCloudGrid.clear();
    for (const cloud of this.state.foodClouds) this.foodCloudGrid.insert(cloud);

    this.cellGrid.clear();
    for (const cell of this.state.protocells) this.cellGrid.insert(cell);
  }

  private updateUpgradeParticles(dt: number): void {
    for (const upgrade of this.state.upgradeParticles) {
      const flow = this.sampleFlow(upgrade.x, upgrade.y);
      upgrade.vx += flow.vx * 0.025 * dt;
      upgrade.vy += (0.035 + flow.vy * 0.012) * dt;
      upgrade.x += upgrade.vx * dt;
      upgrade.y += upgrade.vy * dt;
      const floorY = substrateSurfaceY(upgrade.x, this.settings.worldWidth, this.settings.worldHeight, this.settings) - upgrade.radius - 2;
      if (upgrade.y > floorY) {
        upgrade.y = floorY;
        upgrade.vx *= 0.7;
        upgrade.vy = Math.min(0, upgrade.vy) * 0.16;
      }

      this.cellGrid.forEachRadius(upgrade.x, upgrade.y, upgrade.radius + 12, (cell) => {
        const dx = cell.x - upgrade.x;
        const dy = cell.y - upgrade.y;
        if (dx * dx + dy * dy <= (cell.size + upgrade.radius) ** 2) {
          if (this.applyDirectedUpgradeToCell(cell, upgrade.type)) {
            upgrade.claimed = true;
            return false;
          }
        }
        return undefined;
      });
    }

    this.state.upgradeParticles = this.state.upgradeParticles.filter(
      (upgrade) => !upgrade.claimed && upgrade.y < this.settings.worldHeight + 80
    );
  }

  private updateProtocells(dt: number): void {
    const width = this.settings.worldWidth;
    const scavengeRate = finiteNumber(this.settings.scavengeRate, SCAVENGE.attemptRate, 0, 1);
    const carbonOn = this.carbonOn();
    const producerFirst = this.producerFirst();
    // Evolution v4: viruses (terrain worlds by default; null when off).
    const virusSettings = this.virusSettings();
    const viruses = virusSettings ? this.virusState() : null;
    const virusInfectivity = virusSettings?.infectivity ?? 0;
    const virusLatent = virusSettings?.latentTicks ?? VIRUS_DEFAULTS.latentTicks;
    const plasmidSpread = this.plasmidSpread();
    const deadIds = new Set<number>();
    const retiredIds = new Set<number>();
    const eatenFoodIds = new Set<number>();
    const nextCells: Protocell[] = [];
    // WP-44: smooth density stress so the tank cannot balloon past what a wallpaper can afford.
    this.updateColonies(dt);
    const habitatOn = this.settings.habitatEnabled && !usesImageMappedEnvironment(this.settings);
    const pores = habitatOn ? this.poreIndexFor() : null;
    if (pores) pores.occupancy.fill(0);
    const habitat = habitatOn ? this.habitatFor() : null;
    const anchored = habitat ? this.anchoredScratchFor(habitat.matHeight.length) : null;
    const builders = anchored && this.matBandsOn() ? this.buildersScratchFor(anchored.length) : null;
    const terrain = this.terrainFor();
    const rock = this.terrainProbe;
    const spacingStrength = this.settings.cellSpacingStrength ?? 0.22;
    const crowding = this.state.protocells.length / Math.max(1, this.settings.populationSoftCap);
    this.crowdingMultiplier = 1 + this.settings.crowdingCostStrength * crowding * crowding * crowding * crowding;
    const mudCrowding = this.buriedThisTick / Math.max(1, this.settings.populationSoftCap * MUD_SHARE_OF_CAP);
    this.mudCrowdingMultiplier = 1 + this.settings.crowdingCostStrength * mudCrowding * mudCrowding * mudCrowding * mudCrowding;
    this.buriedThisTick = 0;

    for (const cell of this.state.protocells) {
      // A predator earlier in iteration order may already have consumed this cell.
      if (deadIds.has(cell.id)) continue;

      // Full field validation is staggered (traits only change at birth and lab edits);
      // every tick just keeps energy in range.
      if ((this.state.elapsedTicks + cell.id) % 30 === 0) ensureEnergyFields(cell, this.settings);
      else if (cell.energy > cell.maxEnergy) cell.energy = cell.maxEnergy;
      const isCarnivore = Boolean(cell.features.carnivorous);
      cell.energy -= this.cellMetabolicCost(cell) * dt;
      if (cell.energy <= 0) {
        this.recordCellDeath(cell.id, deadIds, "starvation");
        this.releaseDetritus(cell.x, cell.y, bodyBiomass(cell));
        continue;
      }

      // Dedicated scratch: nothing else in this iteration samples into it.
      const flow = this.sampleCellFlow(cell.x, cell.y, this.protocellFlowScratch);
      // WP-31: inside a chimney pore the current barely reaches.
      if (pores) {
        const pore = poreAt(pores, cell.x, cell.y);
        if (pore >= 0) {
          flow.vx *= 0.15;
          flow.vy *= 0.15;
          pores.occupancy[pore] = Math.min(65535, pores.occupancy[pore] + 1);
        }
      }
      const flowStrength = Math.hypot(flow.vx, flow.vy);
      const sinkRate = protocellSinkRate(cell);
      const massFactor = 1 / (1 + cell.size * 0.62);
      const coupling = cell.morphology.flowCoupling + this.settings.cellFlowCoupling * massFactor;
      const verticalCoupling = coupling * 0.16;
      const upwardLift = flow.vy < 0 ? smoothstep(0.16, 0.42, flowStrength) : 1;
      const jitter = (0.001 + (1 - cell.morphology.stability) * 0.0025) * (1 + flowStrength * 0.7);
      cell.vx += (flow.vx * coupling + randomBetween(-0.5, 0.5) * jitter) * dt;
      cell.vy += (flow.vy * verticalCoupling * upwardLift + sinkRate + randomBetween(-0.5, 0.5) * jitter * 0.7) * dt;

      // Crowding: with solid terrain, sinking cells collect in corners (the foot of a
      // chimney, the back of a cave). Cells cannot share a spot, so a pile spreads
      // into a carpet instead of collapsing into one point.
      // Each cell is pushed every other tick, at twice the strength (half the neighbour queries).
      if (terrain && spacingStrength > 0 && ((this.state.elapsedTicks + cell.id) & 1) === 0) {
        let pushX = 0;
        let pushY = 0;
        const reach = cell.size + MAX_PROTOCELL_SIZE;
        // Inline loop over a gathered list (same neighbours, same order as forEachRadius).
        const near = this.neighbourScratch;
        const count = this.cellGrid.gatherRadius(cell.x, cell.y, reach, near);
        for (let k = 0; k < count; k += 1) {
          const other = near[k];
          if (other.id === cell.id) continue;
          const dx = cell.x - other.x;
          const dy = cell.y - other.y;
          const spacing = (cell.size + other.size) * 0.9;
          const distanceSq = dx * dx + dy * dy;
          if (distanceSq >= spacing * spacing) continue;
          if (distanceSq < 1e-6) {
            // Exactly coincident (two daughters, two founders at one pore): part them by id, no randomness.
            const angle = (cell.id * 2.399963) % 6.283185;
            pushX += Math.cos(angle) * 0.5;
            pushY += Math.sin(angle) * 0.5;
            continue;
          }
          const distance = Math.sqrt(distanceSq);
          const overlap = (spacing - distance) / spacing;
          pushX += (dx / distance) * overlap;
          pushY += (dy / distance) * overlap;
        }
        cell.vx += clamp(pushX, -1.5, 1.5) * spacingStrength * 2 * dt;
        cell.vy += clamp(pushY, -1.5, 1.5) * spacingStrength * 2 * dt;
      }

      // WP-41: evolved behaviour. The controller only modulates abilities the cell
      // already has (flagella force, steering, buoyancy, attacking).
      let thrustGate = 1;
      if (cell.controller && cell.ctl) {
        if ((this.state.elapsedTicks + cell.id) % CONTROLLER_PERIOD === 0) {
          this.senseForController(cell, flow);
          evaluateController(cell.controller, this.controllerInputs, cell.ctl);
        }
        thrustGate = 0.25 + 0.625 * (controllerOutput(cell.ctl, ACT.thrust) + 1);
        cell.angularVelocity = clamp(cell.angularVelocity + controllerOutput(cell.ctl, ACT.turn) * 0.03 * dt, -0.45, 0.45);
        cell.vy += controllerOutput(cell.ctl, ACT.buoyancy) * 0.006 * dt;
      }

      updateBodyOrientation(cell, dt);
      applyMovementPulse(
        cell,
        dt,
        MOVEMENT_IMPULSE_SCALE * thrustGate * wallThrust(cell, this.settings.wallDrag),
        this.settings.movementImpulseCostMultiplier * thrustGate,
        this.settings.movementMinImpulseCost
      );
      if (cell.energy <= 0) {
        this.recordCellDeath(cell.id, deadIds, "movementCost");
        this.releaseDetritus(cell.x, cell.y, bodyBiomass(cell));
        continue;
      }
      const movementSlip = clamp(((cell.features.movement?.impulseFlash ?? 0) - 0.45) / 0.55, 0, 1);

      cell.x += cell.vx * dt;
      cell.y += cell.vy * dt;
      cell.vx *= Math.pow(clamp(0.9 - cell.morphology.drag * 0.2 + movementSlip * 0.05, 0.66, 0.93), dt);
      cell.vy *= Math.pow(clamp(0.9 - cell.morphology.drag * 0.2 + movementSlip * 0.05, 0.66, 0.93), dt);

      const collisionRadius = cell.size * 1.25;
      // Solid rock (cliffs, ledges, chimneys): push the cell out along the surface
      // and stop it moving into the wall. Rough rock drags on a cell sliding over it.
      let touchingRock = false;
      let rockNx = 0;
      let rockNy = -1;
      let rockGap = 0;
      // Burrowing (the burrow gene): soft sediment lets a burrower sink below the
      // seabed surface, as deep as its gene allows and the sediment goes. Anything
      // without the gene stays on top.
      let dig = 0;
      if (terrain && (cell.burrow ?? 0) >= BURROW_MIN && cell.y > terrain.floorY(cell.x) - collisionRadius - 6) {
        dig = Math.min(terrain.sedimentDepth(cell.x), (cell.burrow ?? 0) * terrain.maxDig);
      }
      if (terrain) {
        for (let pass = 0; pass < 3; pass += 1) {
          terrain.probe(cell.x, cell.y, rock);
          // Only the seabed (an upward-facing surface) is soft.
          const limit = rock.ny < -0.5 ? collisionRadius - dig : collisionRadius;
          if (rock.d >= limit + 1.8) break;
          touchingRock = true;
          rockNx = rock.nx;
          rockNy = rock.ny;
          rockGap = Math.max(0, rock.d - limit);
          if (rock.d >= limit) break;
          const push = limit - rock.d;
          cell.x += rock.nx * push;
          cell.y += rock.ny * push;
          rockGap = 0;
          const into = cell.vx * rock.nx + cell.vy * rock.ny;
          if (into < 0) {
            cell.vx -= rock.nx * into;
            cell.vy -= rock.ny * into;
            const drag = 0.92 - 0.3 * Math.max(0, -rock.ny);
            cell.vx *= drag;
            cell.vy *= drag;
          }
        }
      }
      const surfaceY = this.cellFloorY(cell.x) - (habitat ? matHeightAt(habitat, cell.x) : 0) - collisionRadius - 2;
      const floorY = surfaceY + dig;
      // Mud is thick: a buried cell moves slowly and the current cannot reach it.
      const buried = dig > 0 && cell.y > surfaceY + 1;
      if (buried) {
        const mud = Math.pow(0.8, dt);
        cell.vx *= mud;
        cell.vy *= mud;
      }
      let touchingSubstrate = false;
      const offscreenMargin = Math.max(32, collisionRadius * 3);
      if (cell.x < -offscreenMargin || cell.x > width + offscreenMargin || cell.y < -offscreenMargin) {
        this.recordCellDeath(cell.id, deadIds, "driftedOff");
        continue;
      }

      if (cell.y > floorY) {
        cell.y = floorY;
        touchingSubstrate = true;
        cell.vx *= 0.58 + movementSlip * 0.32;
        const upwardVelocity = Math.min(0, cell.vy) * (0.04 + movementSlip * 0.38);
        cell.vy = flow.vy < -0.32 && flowStrength > 0.42 ? flow.vy * (0.04 + movementSlip * 0.08) : upwardVelocity;
      } else if (Math.abs(cell.y - floorY) < 1.8 && cell.vy > -0.05) {
        touchingSubstrate = true;
      }
      // WP-45: surface-sticky cells anchor to the floor (the beginning of a mat),
      // unless an evolved controller chooses to let go.
      const surfaceGrip = cell.adhesionSurface ?? 0;
      const gripping = surfaceGrip >= HOLDFAST_GRIP && (!cell.ctl || controllerOutput(cell.ctl, ACT.adhere) > -0.3);
      if (terrain && touchingRock && gripping && !touchingSubstrate) {
        // A holdfast (the adhesion gene) lets a cell cling to walls and ceilings,
        // where anything without one slides off or sinks. How hard it grips sets
        // the fastest current it can stay in: a weak new holdfast only holds in
        // slack water; a tuned one can sit in a vent's outflow.
        const holdLimit = 0.05 + (surfaceGrip - HOLDFAST_GRIP) * 0.6;
        if (flowStrength <= holdLimit) {
          cell.x -= rockNx * rockGap;
          cell.y -= rockNy * rockGap;
          const hold = 0.55 + surfaceGrip * 0.4;
          cell.vx *= 1 - hold;
          cell.vy *= 1 - hold;
        }
      }
      if (touchingSubstrate && gripping) {
        cell.vx *= 1 - surfaceGrip * 0.85;
        cell.vy = Math.min(cell.vy, 0) * (1 - surfaceGrip);
        if (anchored) {
          const bin = Math.max(0, Math.min(anchored.length - 1, Math.floor(cell.x / MAT_BIN_WIDTH)));
          anchored[bin] += 1;
          if (builders) {
            // Majority vote (Boyer-Moore): the bin's builder is its majority species, if it has one.
            const votes = this.builderVotes;
            if (votes[bin] === 0) {
              builders[bin] = cell.speciesId;
              votes[bin] = 1;
            } else if (builders[bin] === cell.speciesId) votes[bin] += 1;
            else votes[bin] -= 1;
          }
        }
      }

      if (isCarnivore) {
        // A predator with an evolved controller only strikes when it "decides" to.
        if (!cell.ctl || controllerOutput(cell.ctl, ACT.engulf) > -0.2) this.tryPredation(cell, deadIds, retiredIds);
      } else if (cell.parasiteLevel > 0) {
        this.tryParasitism(cell, dt, deadIds, retiredIds);
      } else if ((cell.pathways?.[ENZYME.engulf] ?? 0) >= SCAVENGE.minEngulf && scavengeRate > 0 && random() < scavengeRate * dt) {
        this.tryScavenge(cell, deadIds, retiredIds);
      }
      // WP-42: diet is continuous. Anyone with a grazing enzyme grazes, at its
      // efficiency (predators pay a specialisation penalty); the unassimilated
      // part of grazed food leaks into the water as dissolved carbon.
      this.grazeScale = grazeEfficiency(cell.enzymes ? { enzymes: cell.enzymes } : undefined);
      if (this.grazeScale > 0.02) {
        const income = this.income;
        const grazeStart = cell.energy;
        let before = cell.energy;
        this.absorbFood(cell, eatenFoodIds);
        income[INCOME.particle] += cell.energy - before;
        before = cell.energy;
        this.absorbFoodClouds(cell, dt);
        income[INCOME.cloud] += cell.energy - before;
        before = cell.energy;
        this.absorbChemicalHaze(cell, dt);
        income[INCOME.haze] += cell.energy - before;
        // Buried cells live inside the deposit they feed on.
        // Detritus that settles on mud is worked into it. A cell on the surface only reaches the
        // top film; a buried cell lives inside the deposit. (On bare rock nothing changes.)
        if ((touchingSubstrate || buried) && cell.energy < cell.maxEnergy) {
          before = cell.energy;
          this.absorbDeposit(cell, buried ? 2.5 : terrain && terrain.sedimentDepth(cell.x) > 0 ? 0.6 : 1);
          income[INCOME.deposit] += cell.energy - before;
        }
        if (cell.grazeAccum !== undefined) cell.grazeAccum += cell.energy - grazeStart;
        if (this.incomeByCell) this.cellIncome(cell.id)[0] += cell.energy - grazeStart;
        if (carbonOn) this.gainCarbon(cell, cell.energy - grazeStart);
      }
      // WP-42: chemistry-driven metabolism (chemosynthesis, light, dissolved carbon, oxygen stress).
      if (cell.enzymes && this.settings.environmentFieldsEnabled !== false) {
        const metabolic = metabolize(
          { enzymes: cell.enzymes, enzymeTemp: cell.enzymeTemp ?? DEFAULT_ENZYME_TEMPS, oxygenTolerance: cell.oxygenTolerance ?? 0.15 },
          cell.x,
          cell.y,
          (cell.baseSize / FOUNDER_SIZE) ** 2,
          dt,
          this.envFields,
          producerFirst ? PRODUCER.ambientOxidant : METABOLISM.chemolithAmbientOxidant,
          producerFirst ? PRODUCER.chemolithRate : METABOLISM.chemolithRate,
          producerFirst
        );
        if (metabolic.energy !== 0) cell.energy = clamp(cell.energy + metabolic.energy, 0, cell.maxEnergy);
        this.income[INCOME.chemolith] += metabolic.chemolith;
        this.income[INCOME.photo] += metabolic.photo;
        this.income[INCOME.osmotroph] += metabolic.osmotroph;
        this.income[INCOME.oxygen] += metabolic.oxygenDamage;
        if (this.incomeByCell) {
          const row = this.cellIncome(cell.id);
          row[1] += metabolic.chemolith;
          row[2] += metabolic.photo;
          row[3] += metabolic.osmotroph;
        }
        if (carbonOn) {
          // Dissolved organics carry carbon; chemistry and light do not, so those cells build
          // biomass from CO2, paying energy for it and leaking a share into the water.
          this.gainCarbon(cell, metabolic.osmotroph);
          const quota = this.carbonQuota(cell);
          const held = cell.carbon ?? 0;
          const spare = cell.energy - cell.maxEnergy * CARBON.reserve;
          if (held < quota && spare > 0) {
            const scale = cell.baseSize / FOUNDER_SIZE;
            const capacity = ((cell.enzymes[ENZYME.chemolith] ?? 0) + (cell.enzymes[ENZYME.photo] ?? 0)) * CARBON.fixRate * scale * scale * dt;
            const fixed = Math.min(capacity, (quota - held) / (1 - CARBON.exudate), spare / CARBON.fixCost);
            if (fixed > 0) {
              cell.energy -= fixed * CARBON.fixCost;
              cell.carbon = held + fixed * (1 - CARBON.exudate);
              this.envFields.deposit(ENV_C, cell.x, cell.y, (fixed * CARBON.exudate) / METABOLISM.osmotrophYield);
              this.carbonFixed += fixed;
            }
          }
        } else if (producerFirst) {
          const made = metabolic.chemolith + metabolic.photo;
          if (made > 0) this.envFields.deposit(ENV_C, cell.x, cell.y, (made * PRODUCER.exudate) / METABOLISM.osmotrophYield);
        }
        if (metabolic.oxygenDamage > 0 && cell.energy <= 0) {
          this.recordCellDeath(cell.id, deadIds, "oxygen");
          this.releaseDetritus(cell.x, cell.y, bodyBiomass(cell));
          continue;
        }
      }
      // Evolution v4: an infected cell counts down to its burst; others may catch a virus here.
      if (cell.virusTimer !== undefined) {
        cell.virusTimer -= dt;
        if (cell.virusTimer <= 0) {
          this.burstCell(cell, deadIds);
          continue;
        }
      } else if (viruses && virusInfectivity > 0 && (Math.floor(this.state.elapsedTicks) + cell.id) % VIRUS.checkEvery === 0) {
        const exposed = exposure(viruses, cell.x, cell.y, cell.receptor ?? 0);
        if (exposed.weight > 0 && virusRandom(viruses) < virusInfectivity * exposed.weight * VIRUS.checkEvery * dt) {
          cell.virusStrain = viruses.strains[exposed.slot]!.id;
          cell.virusTimer = virusLatent;
        }
      }
      // Evolution v4: a plasmid now and then crosses to a touching cell.
      if (cell.plasmidPathway !== undefined && plasmidSpread > 0 && this.evolutionRandom() < (cell.plasmidTransfer ?? 0) * plasmidSpread * dt) this.tryPlasmidTransfer(cell, deadIds);
      // Evolution v4: regulated cells re-tune which pathway they run (staggered by id).
      if (cell.expression !== undefined && (Math.floor(this.state.elapsedTicks) + cell.id) % V4.regulateEvery === 0) this.regulateExpression(cell);

      // Failed attacks and other interactions can exhaust a cell. It must not
      // continue into visual growth or division after dying during the tick.
      // Only carnivores can lose energy here (attack / failed-attack costs);
      // feeding and parasitism only add energy. recordCellDeath is idempotent.
      if (deadIds.has(cell.id) || cell.energy <= 0) {
        if (this.recordCellDeath(cell.id, deadIds, "predatorExhaustion")) this.releaseDetritus(cell.x, cell.y, bodyBiomass(cell));
        continue;
      }

      // WP-43: occasional horizontal gene transfer from a touching neighbour.
      if (this.settings.horizontalTransferRate > 0 && random() < this.settings.horizontalTransferRate * dt) {
        this.tryGeneTransfer(cell, deadIds);
      }

      updateVisualGrowthSize(cell, this.settings);
      if (this.canDivide(cell)) {
        const daughters = this.splitCell(cell);
        retiredIds.add(cell.id);
        nextCells.push(...daughters);
      } else {
        nextCells.push(cell);
      }
    }

    if (habitat && anchored) {
      const growth = this.settings.matGrowth;
      const rate = typeof growth === "number" && Number.isFinite(growth) ? Math.max(0, growth) : 1;
      if (builders) updateMats(habitat, anchored, dt, builders, this.speciesColour, rate);
      else updateMats(habitat, anchored, dt, undefined, undefined, rate);
    }

    if (deadIds.size) {
      this.state.protocells = nextCells.filter((cell) => !deadIds.has(cell.id));
    } else {
      this.state.protocells = nextCells;
    }

    if (eatenFoodIds.size) {
      this.state.chemicalParticles = this.state.chemicalParticles.filter((particle) => !eatenFoodIds.has(particle.id));
    }
    if (this.state.foodClouds.length > 0) {
      this.state.foodClouds = this.state.foodClouds.filter((cloud) => cloud.energy >= this.settings.foodCloudMinEnergy);
    }
  }

  /**
   * The single place a protocell death is counted. Every removal path in
   * updateProtocells goes through here exactly once per cell (deadIds guards
   * repeats). Parent retirement on division is not a death, and the lab's
   * clearProtocells command is deliberately not counted.
   */
  /**
   * WP-43: dead cells lyse. Their biomass returns to the water as sinking detritus
   * (dense food particles), feeding scavengers and the floor deposits. Energy units
   * are converted at the food energy value, at most a few particles per death.
   */
  /**
   * WP-46: very rarely an engulfed cell is not digested but kept alive inside its
   * predator. The host permanently gains the symbiont's best non-predatory
   * metabolism (at 80% efficiency), and both daughters inherit it. Prey with a
   * chemistry the host lacks are far likelier to be kept (a photosynthesizer
   * inside a predator is how chloroplasts began). At most three per cell.
   */
  private tryEndosymbiosis(predator: Protocell, prey: Protocell, deadIds: Set<number>): boolean {
    if (!(this.settings.endosymbiosisChance > 0) || (predator.symbionts?.length ?? 0) >= 3) return false;
    // The prey's own pathway strengths, not its diluted ones: a kept symbiont is a whole cell
    // working for its host, free of the prey's other machinery (the specialist trade-off).
    const preyEnzymes = prey.pathways ?? prey.enzymes ?? [1, 0, 0, 0, 0];
    // Keep whatever the prey does that the host does worst (the most novel pathway).
    let pathway = 0;
    let novelty = -Infinity;
    for (const candidate of [0, 1, 2, 4]) {
      const gain = (preyEnzymes[candidate] ?? 0) - (predator.enzymes?.[candidate] ?? 0);
      if (gain > novelty) {
        novelty = gain;
        pathway = candidate;
      }
    }
    const efficiency = preyEnzymes[pathway] ?? 0;
    novelty = Math.max(0, novelty);
    const chance = this.settings.endosymbiosisChance * (1 + 10 * Math.max(preyEnzymes[1] ?? 0, preyEnzymes[2] ?? 0, preyEnzymes[4] ?? 0)) * (0.2 + novelty);
    if (random() >= chance) return false;
    predator.symbionts = [...(predator.symbionts ?? []), { pathway, efficiency: efficiency * 0.8, lineageId: prey.lineageId, acquiredAt: this.state.elapsedTicks }];
    deriveTraits(predator, this.settings, GENOME_LIMITS);
    // The host gains only a little energy: the prey is kept, not eaten.
    predator.energy = clamp(predator.energy + Math.max(0, prey.energy) * 0.15, 0, predator.maxEnergy);
    this.recordCellDeath(prey.id, deadIds, "symbiosis");
    this.emitEvent(SIM_EVENT.speciation, predator.x, predator.y, predator.size);
    return true;
  }

  /**
   * WP-32: deep-time forcing. Runs first in the tick so vents carry their drift
   * before anything reads them. Off (and fully inert) in the golden flow test.
   */
  private applyForcing(dt: number): void {
    if (!this.settings.forcingEnabled) {
      for (const vent of this.state.vents) if (vent.drift !== undefined) delete vent.drift;
      return;
    }
    const forcing = (this.state.forcing ??= createForcingState(this.state.randomSeed, this.state.vents.length));
    const spawns = stepForcing(forcing, this.settings, this.state.elapsedTicks, dt, this.state.vents.length);
    this.state.vents.forEach((vent, index) => {
      vent.drift = forcing.ventDrift[index] ?? 1;
    });
    const params = this.envFields.params;
    params.dayFactor = dayFactorFor(
      this.settings.dayNightMode,
      this.state.elapsedTicks,
      this.settings.dayLengthTicks,
      this.settings.dayNightMode === "clock" ? new Date() : null
    );
    params.ambientTemperature = ambientTemperatureFor(this.state.elapsedTicks);
    for (const spawn of spawns) {
      // Marine snow: organic detritus sinking from the surface (no sim randomness used).
      this.state.chemicalParticles.push({
        id: this.state.counters.nextChemicalParticleId++,
        x: spawn.x,
        y: spawn.y,
        vx: 0,
        vy: 0.08,
        age: 0,
        energy: this.producerFirst() ? spawn.energy * PRODUCER.abioticFood : spawn.energy,
        size: 1.6,
        kind: "dense",
        buoyancy: 0.12,
        settlingSpeed: 0.11,
        flowCoupling: 0.5,
        settled: false
      });
    }
    // Volcanic recovery: ocean swell relaxes back to its pre-event value.
    if (this.volcanicEventTimer <= 0 && forcing.baseOceanSwell !== undefined) {
      const base = forcing.baseOceanSwell;
      this.settings.oceanSwell += (base - this.settings.oceanSwell) * Math.min(1, 0.0004 * dt);
      if (Math.abs(this.settings.oceanSwell - base) < 0.001) {
        this.settings.oceanSwell = base;
        delete forcing.baseOceanSwell;
      }
      this.state.settings.oceanSwell = this.settings.oceanSwell;
    }
  }

  // ---- WP-31 habitat ---------------------------------------------------------

  private poreIndexFor(): PoreIndex {
    const key = `${this.settings.worldWidth}x${this.settings.worldHeight}:${this.state.randomSeed}:${this.settings.environmentVariant}`;
    if (this.poreIndex?.buckets.key !== key) this.poreIndex = buildPoreIndex(this.poreSitesForWorld(), this.settings.worldWidth, this.settings.worldHeight, key);
    return this.poreIndex;
  }

  /** Pore occupancy this tick (for the renderer), or null when habitat is off. */
  getPoreOccupancy(): { sites: PoreSite[]; occupancy: Uint16Array } | null {
    return this.poreIndex ? { sites: this.poreIndex.sites, occupancy: this.poreIndex.occupancy } : null;
  }

  private habitatFor(): HabitatState {
    const bins = matBinCount(this.settings.worldWidth);
    const habitat = (this.state.habitat ??= createHabitatState(this.settings.worldWidth));
    if (habitat.matHeight.length !== bins) {
      // World resized: resample the mats onto the new bins.
      const old = habitat.matHeight;
      habitat.matHeight = Array.from({ length: bins }, (_, bin) => old[Math.min(old.length - 1, Math.floor((bin / Math.max(1, bins - 1)) * (old.length - 1)))] ?? 0);
      // The layer record is per bin; after a resize it restarts as one unrecorded layer per bin.
      habitat.bands = undefined;
      habitat.pending = undefined;
    }
    return habitat;
  }

  /** Evolution v4 banded stromatolites: on by default in terrain worlds (setting `matBands`). */
  private matBandsOn(): boolean {
    const value = this.settings.matBands;
    if (typeof value === "number" && Number.isFinite(value)) return value > 0;
    return this.terrainFor() !== null;
  }

  private buildersScratch: (string | undefined)[] = [];

  private builderVotes = new Uint16Array(0);

  private buildersScratchFor(length: number): (string | undefined)[] {
    if (this.buildersScratch.length !== length) this.buildersScratch = new Array<string | undefined>(length).fill(undefined);
    else this.buildersScratch.fill(undefined);
    if (this.builderVotes.length !== length) this.builderVotes = new Uint16Array(length);
    else this.builderVotes.fill(0);
    return this.buildersScratch;
  }

  /** A species' colour as 0xRRGGBB (read only when a stromatolite layer starts). */
  private readonly speciesColour = (species: string): number => parseHexColour(this.state.species[species]?.color);

  private anchoredScratchFor(length: number): Uint16Array {
    if (this.anchoredScratch.length !== length) this.anchoredScratch = new Uint16Array(length);
    else this.anchoredScratch.fill(0);
    return this.anchoredScratch;
  }

  /** True when prey hides in a pore too small for this predator. */
  private sheltered(prey: Protocell, predator: Protocell): boolean {
    const terrain = this.terrainFor();
    if (terrain && (prey.burrow ?? 0) >= BURROW_MIN) {
      // A buried cell is out of reach of any predator that cannot dig as deep.
      const depth = prey.y - (terrain.floorY(prey.x) - prey.size * 1.25 - 2);
      if (depth > 3 && terrain.sedimentDepth(prey.x) > 0 && (predator.burrow ?? 0) * terrain.maxDig < depth) return true;
    }
    if (!this.poreIndex || !this.settings.habitatEnabled) return false;
    const pore = poreAt(this.poreIndex, prey.x, prey.y);
    return pore >= 0 && predator.size > this.poreIndex.sites[pore].radius * 1.2;
  }

  /** Floor deposits decay into dissolved carbon, and into reductant where the water is anoxic. */
  private decaySediment(dt: number): void {
    if (!this.settings.habitatEnabled) return;
    const fieldsOn = this.settings.environmentFieldsEnabled !== false;
    const terrain = this.terrainFor();
    const cells = this.state.depositCells;
    const width = this.settings.worldWidth;
    const height = this.settings.worldHeight;
    for (let index = 0; index < cells.length; index += 1) {
      const amount = cells[index].amount;
      if (amount <= 0) continue;
      const decayed = amount * SEDIMENT_DECAY * dt;
      cells[index].amount = amount - decayed;
      if (!fieldsOn) continue;
      const x = ((index + 0.5) / cells.length) * width;
      // Deposits rot inside the sediment where there is some (its porewater turns reducing), else just above the floor.
      const mud = terrain ? terrain.sedimentDepth(x) : 0;
      const y = substrateSurfaceY(x, width, height, this.settings) + (mud > 0 ? mud * 0.4 : -6);
      this.envFields.deposit(ENV_C, x, y, decayed * SEDIMENT_CARBON);
      const oxygen = this.envFields.sample(ENV_O, x, y);
      if (oxygen < 0.05) this.envFields.deposit(ENV_R, x, y, decayed * SEDIMENT_REDUCTANT * (1 - oxygen / 0.05));
    }
  }

  /** WP-42: the assimilated share of grazed energy; the rest leaks into the C field. */
  /**
   * Share of drifting food dissolving per tick: the setting, else FOOD_DISSOLVE_RATE in terrain
   * worlds and 0 in classic (dissolving changes how much food is in the water, which would move
   * the classic world's random stream and its frozen flow; tests/golden-flow.ts).
   */
  /**
   * Evolution v4 controls for the next division, or null when every v4 genetics setting is off
   * (classic by default). One reused object; its rng is the v4 stream (state.evolution).
   */
  private v4Genetics(): V4Genetics | null {
    const terrain = !!this.terrainFor();
    const read = (value: number | undefined, fallback: number, max: number): number =>
      typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : terrain ? fallback : 0;
    const v4 = this.v4Controls;
    v4.duplication = read(this.settings.geneDuplication, V4_DEFAULTS.geneDuplication, 1);
    v4.wakeRate = read(this.settings.dormantWakeRate, V4_DEFAULTS.dormantWakeRate, 1);
    v4.silenceRate = read(this.settings.geneSilenceRate, V4_DEFAULTS.geneSilenceRate, 1);
    v4.stepSizeEvolution = read(this.settings.stepSizeEvolution, V4_DEFAULTS.stepSizeEvolution, 1);
    v4.switchingJump = read(this.settings.switchingJumpRate, V4_DEFAULTS.switchingJumpRate, 1);
    v4.plasmidJump = read(this.settings.plasmidJumpRate, V4_DEFAULTS.plasmidJumpRate, 1);
    return v4.duplication > 0 || v4.wakeRate > 0 || v4.silenceRate > 0 || v4.stepSizeEvolution > 0 || v4.switchingJump > 0 || v4.plasmidJump > 0 ? v4 : null;
  }

  /** The v4 random stream: its own state, saved with the world, seeded from the world seed. */
  private readonly evolutionRandom = (): number => {
    const stream = (this.state.evolution ??= { rng: ((this.state.randomSeed ^ 0x0e70e4) >>> 0) || 1 });
    stream.rng = (stream.rng + 0x6d2b79f5) >>> 0;
    let value = stream.rng;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };

  private readonly v4Controls: V4Genetics = { rng: this.evolutionRandom, duplication: 0, wakeRate: 0, silenceRate: 0, stepSizeEvolution: 0, switchingJump: 0, plasmidJump: 0 };

  /** Evolution v4: plasmid transfers per tick per unit of transfer trait (terrain default; 0 in classic). */
  private plasmidSpread(): number {
    const value = this.settings.plasmidSpread;
    if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.min(1, value));
    return this.terrainFor() ? V4_DEFAULTS.plasmidSpread : 0;
  }

  /**
   * Evolution v4: a plasmid copies itself into the nearest touching cell that has none (any
   * neighbour, kin or not). The recipient works the carried pathway at once, and pays for it; a
   * thin gold thread is shown between the two.
   */
  private tryPlasmidTransfer(donor: Protocell, deadIds: Set<number>): void {
    // Copying the plasmid across costs the donor; a starving cell does not try.
    const cost = donor.maxEnergy * V4.plasmidConjugationCost;
    if (!(donor.energy > cost * 2)) return;
    const reach = donor.size * 2.2;
    let best: Protocell | null = null;
    let bestDistanceSq = reach * reach;
    this.cellGrid.forEachRadius(donor.x, donor.y, reach + MAX_PROTOCELL_SIZE, (other) => {
      if (other.id === donor.id || other.plasmidPathway !== undefined || deadIds.has(other.id)) return;
      const dx = other.x - donor.x;
      const dy = other.y - donor.y;
      const touch = (donor.size + other.size) * 1.15;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq >= bestDistanceSq || distanceSq > touch * touch) return;
      best = other;
      bestDistanceSq = distanceSq;
    });
    const recipient = best as Protocell | null;
    if (!recipient) return;
    recipient.plasmidPathway = donor.plasmidPathway;
    recipient.plasmidStrength = donor.plasmidStrength;
    recipient.plasmidTransfer = donor.plasmidTransfer;
    if (recipient.enzymeTemp && donor.enzymeTemp && donor.plasmidPathway !== undefined && !((recipient.pathways?.[donor.plasmidPathway] ?? 0) > 0)) {
      // The carried enzyme keeps its own temperature optimum.
      recipient.enzymeTemp[donor.plasmidPathway] = donor.enzymeTemp[donor.plasmidPathway];
    }
    deriveTraits(recipient, this.settings, GENOME_LIMITS);
    donor.energy -= cost;
    this.state.plasmidTransfers = (this.state.plasmidTransfers ?? 0) + 1;
    const dx = Math.max(-127, Math.min(127, Math.round(recipient.x - donor.x)));
    const dy = Math.max(-127, Math.min(127, Math.round(recipient.y - donor.y)));
    this.emitEvent(SIM_EVENT.plasmidTransfer, donor.x, donor.y, (dx + 128) * 256 + (dy + 128));
  }

  /**
   * Evolution v4, switching on demand (every V4.regulateEvery ticks, regulated cells only): turn up
   * the pathway that pays best here and turn the others down toward V4.expressionFloor, at a speed
   * set by the cell's regulator. Grazing is judged by what the cell actually grazed lately, the
   * chemistries by what they would pay at this spot (reductant, oxidant, light, carbon, temperature).
   */
  private regulateExpression(cell: Protocell): void {
    const pathways = cell.pathways!;
    const expression = cell.expression!;
    const grazeUnit = Math.max(0.05, grazeEfficiency(cell.enzymes ? { enzymes: cell.enzymes } : undefined));
    cell.grazeRate = (cell.grazeRate ?? 0) * 0.6 + 0.4 * ((cell.grazeAccum ?? 0) / V4.regulateEvery / grazeUnit);
    cell.grazeAccum = 0;
    let working = 0;
    for (let k = 0; k < pathways.length; k += 1) if (pathways[k] > 0 && k !== ENZYME.engulf) working += 1;
    if (working < 2) return;
    const fields = this.settings.environmentFieldsEnabled !== false;
    const sizeFactor = (cell.baseSize / FOUNDER_SIZE) ** 2;
    const temps = cell.enzymeTemp ?? DEFAULT_ENZYME_TEMPS;
    let best = -1;
    let bestYield = 0;
    for (let k = 0; k < pathways.length; k += 1) {
      if (!(pathways[k] > 0) || k === ENZYME.engulf) continue;
      const pays = k === ENZYME.graze ? cell.grazeRate : fields ? pathwayPotential(k, temps[k] ?? 0.5, cell.x, cell.y, sizeFactor, this.envFields, this.producerFirst() ? PRODUCER.ambientOxidant : METABOLISM.chemolithAmbientOxidant, this.producerFirst() ? PRODUCER.chemolithRate : METABOLISM.chemolithRate) : 0;
      if (pays > bestYield) {
        bestYield = pays;
        best = k;
      }
    }
    if (best < 0) return;
    const rate = clamp(cell.switching ?? 0, 0, 1) * V4.regulateRate;
    for (let k = 0; k < pathways.length; k += 1) {
      if (!(pathways[k] > 0) || k === ENZYME.engulf) continue;
      const target = k === best ? 1 : V4.expressionFloor;
      expression[k] = clamp(expression[k] + (target - expression[k]) * rate, V4.expressionFloor, 1);
    }
    deriveTraits(cell, this.settings, GENOME_LIMITS);
  }

  private foodDissolveRate(): number {
    const rate = this.settings.foodDissolveRate ?? (this.terrainFor() ? FOOD_DISSOLVE_RATE : 0);
    return Number.isFinite(rate) ? Math.max(0, rate) : 0;
  }

  /** Water temperature at (x, y), or undefined when the chemistry fields are off. */
  private localTemperature(x: number, y: number): number | undefined {
    if (this.settings.localPathwayTuning === false || this.settings.environmentFieldsEnabled === false) return undefined;
    return this.envFields.sample(ENV_T, x, y);
  }

  private assimilate(cell: Protocell, energy: number): number {
    const scale = this.grazeScale;
    if (scale < 1 && this.settings.environmentFieldsEnabled !== false) {
      const lost = energy * (1 - scale);
      if (lost > 0) this.envFields.deposit(ENV_C, cell.x, cell.y, lost * METABOLISM.grazeLeakCarbon);
    }
    return energy * scale;
  }

  private releaseDetritus(x: number, y: number, energyUnits: number): void {
    this.emitEvent(SIM_EVENT.lysis, x, y, energyUnits);
    // Part of a lysed cell dissolves straight into the water as organic carbon.
    if (this.settings.environmentFieldsEnabled !== false && energyUnits > 0) {
      this.envFields.deposit(ENV_C, x, y, energyUnits * METABOLISM.grazeLeakCarbon);
    }
    const count = Math.min(4, Math.floor(energyUnits / Math.max(1, this.settings.foodEnergyValue) + random()));
    for (let index = 0; index < count; index += 1) {
      const profile = foodProfile("dense");
      this.state.chemicalParticles.push({
        id: this.state.counters.nextChemicalParticleId++,
        x: x + randomBetween(-2, 2),
        y: y + randomBetween(-2, 2),
        vx: randomBetween(-0.03, 0.03),
        vy: profile.settlingSpeed * 0.4,
        age: 0,
        energy: 0.6,
        size: profile.size * 0.85,
        kind: "dense",
        buoyancy: profile.buoyancy * 0.6,
        settlingSpeed: profile.settlingSpeed,
        flowCoupling: profile.flowCoupling,
        settled: false
      });
    }
  }

  /** WP-43: pick up one ability from the nearest touching cell (horizontal gene transfer); it works at once. */
  private tryGeneTransfer(cell: Protocell, deadIds: Set<number>): void {
    const reach = cell.size * 2.4;
    let donor: Protocell | null = null;
    let bestDistanceSq = reach * reach;
    this.cellGrid.forEachRadius(cell.x, cell.y, reach + MAX_PROTOCELL_SIZE, (other) => {
      if (other.id === cell.id || deadIds.has(other.id)) return;
      const dx = other.x - cell.x;
      const dy = other.y - cell.y;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq >= bestDistanceSq) return;
      donor = other;
      bestDistanceSq = distanceSq;
    });
    const source = donor as Protocell | null;
    if (!source) return;
    if (transferTrait(cell, source, random)) {
      deriveTraits(cell, this.settings, GENOME_LIMITS);
      this.state.genesTransferred = (this.state.genesTransferred ?? 0) + 1;
    }
  }

  /** WP-41: fill controllerInputs for a cell (see SENSE in bio/controller.ts). */
  private senseForController(cell: Protocell, flow: FlowSample): void {
    const inputs = this.controllerInputs;
    inputs.fill(0);
    const height = Math.max(1, this.settings.worldHeight);
    const axisX = Math.cos(cell.orientation);
    const axisY = Math.sin(cell.orientation);
    const probe = cell.size * 3 + 6;
    const countFood = (x: number, y: number): number => {
      let count = 0;
      this.foodGrid.forEachRadius(x, y, probe, () => {
        count += 1;
      });
      return count;
    };
    const ahead = countFood(cell.x + axisX * probe, cell.y + axisY * probe);
    const behind = countFood(cell.x - axisX * probe, cell.y - axisY * probe);
    inputs[SENSE.foodGradient] = clamp((ahead - behind) / 4, -1, 1);
    inputs[SENSE.foodLocal] = clamp((ahead + behind) / 8, 0, 1);
    const depth = clamp(cell.y / height, 0, 1);
    inputs[SENSE.depth] = depth;
    const terrain = this.terrainFor();
    inputs[SENSE.light] = Math.exp(-depth * 3.2) * (terrain ? terrain.sky(cell.x, cell.y) : 1);
    let threat = 0;
    let prey = 0;
    let contact = 0;
    const touch = cell.size * 2.2;
    this.cellGrid.forEachRadius(cell.x, cell.y, 36, (other) => {
      if (other.id === cell.id) return;
      if (other.features.carnivorous && other.size > cell.size) threat += 1;
      else if (other.size < cell.size) prey += 1;
      const dx = other.x - cell.x;
      const dy = other.y - cell.y;
      if (dx * dx + dy * dy < touch * touch) contact = 1;
    });
    inputs[SENSE.threat] = clamp(threat / 3, 0, 1);
    inputs[SENSE.prey] = clamp(prey / 6, 0, 1);
    inputs[SENSE.contact] = contact;
    inputs[SENSE.energy] = clamp(cell.energy / Math.max(1, cell.maxEnergy), 0, 1);
    inputs[SENSE.flowUp] = clamp(-flow.vy * 3, -1, 1);
    inputs[SENSE.memory] = controllerOutput(cell.ctl, ACT.thrust);
    if (this.settings.environmentFieldsEnabled !== false) {
      // Chemistry gradients along the body axis (concentration per px, scaled to ~-1..1).
      const g = this.envGradientScratch;
      this.envFields.gradient(ENV_R, cell.x, cell.y, g);
      inputs[SENSE.reductantGradient] = clamp((g.x * axisX + g.y * axisY) * 40, -1, 1);
      this.envFields.gradient(ENV_O, cell.x, cell.y, g);
      inputs[SENSE.oxidantGradient] = clamp((g.x * axisX + g.y * axisY) * 40, -1, 1);
      this.envFields.gradient(ENV_C, cell.x, cell.y, g);
      inputs[SENSE.carbonGradient] = clamp((g.x * axisX + g.y * axisY) * 40, -1, 1);
      inputs[SENSE.temperature] = clamp(this.envFields.sample(ENV_T, cell.x, cell.y), 0, 1);
    }
  }

  private recordCellDeath(cellId: number, deadIds: Set<number>, cause: ProtocellDeathCause): boolean {
    if (deadIds.has(cellId)) return false;
    deadIds.add(cellId);
    this.state.counters.deaths += 1;
    const byCause = this.state.deathsByCause ?? (this.state.deathsByCause = {});
    byCause[cause] = (byCause[cause] ?? 0) + 1;
    return true;
  }

  private cellMetabolicCost(cell: Protocell): number {
    const movement = cell.features.movement;
    // WP-40: base metabolism scales allometrically with body size (founder size = 1),
    // and every gene beyond the founder genome costs a little upkeep.
    let cost = this.settings.baseMetabolicRate * (cell.morphology.maintenanceMultiplier ?? 1) * (cell.sizeCostFactor ?? 1);
    cost += cell.geneUpkeep ?? 0;

    if (movement?.flagella.length) {
      cost += this.settings.flagellumMaintenanceCost * movement.flagella.length;
    }

    if (cell.features.carnivorous) {
      const predatorCostFactor = predatorTraitEnergyCostFactor(cell, this.settings);
      cost += this.settings.baseMetabolicRate * (this.settings.predatorMetabolicMultiplier - 1) * predatorCostFactor;
      cost += this.settings.predatorFixedMaintenanceCost * predatorCostFactor;
    }

    cost += armsRaceMaintenanceCostFor(cell, this.settings);
    cost += parasitismMaintenanceCostFor(cell, this.settings);
    // Crowding stress is competition for room. The mud is separate room: buried cells
    // feel only how full the sediment is, not how full the water is. An empty sediment
    // is therefore an open niche when the water is packed.
    const terrain = this.terrain;
    if (terrain && (cell.burrow ?? 0) >= BURROW_MIN && cell.y > terrain.floorY(cell.x) + 2 && terrain.sedimentDepth(cell.x) > 0) {
      this.buriedThisTick += 1;
      return Math.max(0, cost * this.mudCrowdingMultiplier);
    }
    return Math.max(0, cost * this.crowdingMultiplier);
  }

  private canDivide(cell: Protocell): boolean {
    // Evolution v4: an infected cell is making virions, not daughters.
    if (!(cell.energy >= cell.maxEnergy - 0.0001 && cell.virusTimer === undefined)) return false;
    // Food web overhaul: with carbon as a currency, a new cell's biomass has to be gathered first.
    return !this.carbonOn() || (cell.carbon ?? 0) >= this.carbonQuota(cell) - 0.0001;
  }

  /** Diagnostics: carbon fixed from CO2 since the world was loaded (carbon currency only; not saved). */
  carbonFixed = 0;

  /** Evolution v4 virus settings, or null when viruses are off (classic by default). */
  private virusSettings(): { infectivity: number; originRate: number; latentTicks: number } | null {
    const terrain = !!this.terrainFor();
    const read = (value: number | undefined, fallback: number, max: number): number =>
      typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : terrain ? fallback : 0;
    const infectivity = read(this.settings.virusInfectivity, VIRUS_DEFAULTS.infectivity, 1);
    const originRate = read(this.settings.virusOriginRate, VIRUS_DEFAULTS.originRate, 1);
    if (infectivity <= 0 && originRate <= 0) return null;
    const latent = this.settings.virusLatentTicks;
    return { infectivity, originRate, latentTicks: typeof latent === "number" && Number.isFinite(latent) ? Math.max(1, latent) : VIRUS_DEFAULTS.latentTicks };
  }

  private virusState(): VirusState {
    let viruses = this.state.viruses;
    const width = Math.max(2, Math.ceil(this.settings.worldWidth / VIRUS.cell));
    const height = Math.max(2, Math.ceil(this.settings.worldHeight / VIRUS.cell));
    if (!viruses || viruses.width !== width || viruses.height !== height) {
      viruses = createVirusState(this.state.randomSeed, this.settings.worldWidth, this.settings.worldHeight);
      this.state.viruses = viruses;
    }
    return viruses;
  }

  /** Evolution v4: virus fields spread and fade; now and then a new strain arises on the commonest receptor. */
  private stepViruses(dt: number): void {
    const settings = this.virusSettings();
    if (!settings && !this.state.viruses) return;
    const viruses = this.virusState();
    const tick = Math.floor(this.state.elapsedTicks);
    if (tick % VIRUS.updateEvery === 0) stepVirusFields(viruses, VIRUS.updateEvery, this.virusScratch);
    if (!settings || settings.originRate <= 0) return;
    const cells = this.state.protocells;
    if (cells.length < VIRUS.originMinCells || virusRandom(viruses) >= settings.originRate * dt) return;
    const common = commonestReceptor(cells);
    // A strain on that surface is already circulating: no second copy.
    if (!common || viruses.strains.some((strain) => strain?.key === common.receptor)) return;
    const slot = addStrain(viruses, common.receptor, tick);
    if (slot >= 0) deposit(viruses, slot, common.cell.x, common.cell.y, VIRUS.burst * 4);
  }

  private readonly virusScratch: number[] = [];

  /** Evolution v4: an infected cell bursts: it dies, its body becomes detritus, virions spread (sometimes a new strain). */
  private burstCell(cell: Protocell, deadIds: Set<number>): void {
    this.recordCellDeath(cell.id, deadIds, "virus");
    this.releaseDetritus(cell.x, cell.y, bodyBiomass(cell) + Math.max(0, cell.energy));
    this.emitEvent(SIM_EVENT.virusBurst, cell.x, cell.y, cell.size);
    const viruses = this.state.viruses;
    if (!viruses) return;
    let slot = viruses.strains.findIndex((strain) => strain?.id === cell.virusStrain);
    if (slot < 0) return;
    viruses.strains[slot]!.kills += 1;
    const receptor = (cell.receptor ?? 0) & 0xffff;
    if (receptor !== viruses.strains[slot]!.key && virusRandom(viruses) < VIRUS.mutantChance) {
      const mutant = addStrain(viruses, receptor, Math.floor(this.state.elapsedTicks));
      if (mutant >= 0) slot = mutant;
    }
    deposit(viruses, slot, cell.x, cell.y, VIRUS.burst);
  }

  private divisionEnergyCostFor(cell: Protocell): number {
    const baseCost = this.settings.divisionEnergyCost * predatorDivisionMultiplierFor(cell, this.settings);
    return baseCost * (cell.morphology.divisionCostMultiplier ?? 1) + armsRaceDivisionSurchargeFor(cell, this.settings) + parasitismDivisionSurchargeFor(cell, this.settings);
  }

  private tryPredation(predator: Protocell, deadIds: Set<number>, retiredIds: Set<number>): void {
    const captureRadius = predator.morphology.captureRadius * (predator.morphology.contactFactor ?? 1) + predator.size * 0.72;
    let bestPrey: Protocell | null = null;
    let bestDistanceSq = Number.POSITIVE_INFINITY;
    this.cellGrid.forEachRadius(predator.x, predator.y, captureRadius + MAX_PROTOCELL_SIZE, (prey) => {
      if (deadIds.has(prey.id) || retiredIds.has(prey.id) || !canPredatorEat(predator, prey)) return;
      if (this.sheltered(prey, predator)) return;

      const dx = prey.x - predator.x;
      const dy = prey.y - predator.y;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq > captureRadius * captureRadius || distanceSq >= bestDistanceSq) return;
      bestPrey = prey;
      bestDistanceSq = distanceSq;
    });

    const prey = bestPrey as Protocell | null;
    if (!prey) return;

    ensureEnergyFields(prey, this.settings);
    if (random() > predationSuccessChance(predator, prey) * this.escapeFactor(predator, prey)) {
      predator.energy -= this.settings.failedPredationEnergyCost;
      const dx = prey.x - predator.x;
      const dy = prey.y - predator.y;
      const distance = Math.max(0.001, Math.hypot(dx, dy));
      const nx = dx / distance;
      const ny = dy / distance;
      predator.vx -= nx * 0.06;
      predator.vy -= ny * 0.04;
      prey.vx += nx * 0.08;
      prey.vy += ny * 0.04;
      return;
    }

    predator.energy -= this.settings.predatorAttackCost;
    if (this.tryEndosymbiosis(predator, prey, deadIds)) return;
    recordSpeciesPredation(this.state, this.settings, predator, prey);
    const wallLevel = Math.max(0, Math.floor(prey.features.cellWall?.level ?? 0));
    if (wallLevel > 0) {
      const breachLevel = Math.max(0, Math.floor(predator.features.lyticBreach?.level ?? 0));
      const predatorSpecies = this.state.species[predator.speciesId];
      const preySpecies = this.state.species[prey.speciesId];
      recordArmsRaceEvent(this.state, this.settings, predator, {
        type: "predation_milestone",
        title: `${predatorSpecies?.name ?? "Predators"} breached walled prey`,
        description: `${predatorSpecies?.name ?? "A predator lineage"} overcame a level ${wallLevel} cell wall in ${preySpecies?.name ?? "a prey lineage"}.`,
        relatedSpeciesId: prey.speciesId,
        data: { wallLevel, breachLevel }
      });
    }
    const gained = Math.max(
      this.settings.predatorMinEnergyGain,
      Math.max(0, prey.energy) * this.settings.predatorDigestionEfficiency
    );
    predator.energy = clamp(predator.energy + gained, 0, predator.maxEnergy);
    this.income[INCOME.prey] += gained;
    if (this.incomeByCell) this.cellIncome(predator.id)[4] += gained;
    if (this.carbonOn()) this.gainCarbon(predator, gained + ((prey.carbon ?? 0) + this.carbonQuota(prey)) * this.settings.predatorDigestionEfficiency);
    predator.energyUnitsConsumed += gained;
    predator.foodEatenSinceDivision += 1;
    predator.foodCount = predator.foodEatenSinceDivision;
    updateVisualGrowthSize(predator, this.settings);
    this.recordCellDeath(prey.id, deadIds, "predation");
    this.state.counters.predationEvents += 1;
    this.emitEvent(SIM_EVENT.predation, prey.x, prey.y, prey.size);
    // WP-43: sloppy feeding. What the predator does not assimilate becomes detritus.
    this.releaseDetritus(prey.x, prey.y, Math.max(0, prey.energy - gained) + bodyBiomass(prey) * (1 - this.settings.predatorDigestionEfficiency));
  }

  /**
   * Share of a successful attack that still lands once the prey's speed is counted. A prey cell
   * faster than its predator (burst speed from its flagella, slowed by any wall) escapes up to
   * evasionStrength of attacks, fully at twice the predator's speed; equal or slower prey get no
   * escape. With walls weighing cells down this makes armour and speed rival defences, and a
   * predator answers each differently (a breach, or a stronger stroke). The predator's speed counts
   * as at least REFERENCE_SPRINT (a typical first swimmer), so against a predator that cannot swim
   * a first weak flagellum earns a weak escape, not the full one.
   */
  private escapeFactor(predator: Protocell, prey: Protocell): number {
    const strength = this.settings.evasionStrength;
    if (!(strength > 0)) return 1;
    const preySpeed = sprintOf(prey, this.settings.wallDrag);
    if (preySpeed <= 0) return 1;
    const predatorSpeed = sprintOf(predator, this.settings.wallDrag);
    const edge = preySpeed / Math.max(predatorSpeed, REFERENCE_SPRINT) - 1;
    return 1 - Math.min(1, strength) * clamp(edge, 0, 1);
  }

  /**
   * A grazer with weak engulfing (SCAVENGE) swallows a much smaller, unwalled, non-predator
   * neighbour outside its own colony. Weaker than predation in every way: smaller prey, lower
   * odds, a share of the prey's energy that grows with engulfing.
   */
  private tryScavenge(cell: Protocell, deadIds: Set<number>, retiredIds: Set<number>): void {
    const threshold = 1 / Math.max(1, Math.floor(this.settings.maxPredatorLevel));
    const engulf = Math.min(threshold, cell.pathways?.[ENZYME.engulf] ?? 0);
    const strength = engulf / threshold;
    const maxPreySize = cell.size * (SCAVENGE.sizeBase + engulf * SCAVENGE.sizePerEngulf);
    const captureRadius = cell.morphology.captureRadius * (cell.morphology.contactFactor ?? 1) + cell.size * 0.72;
    let best: Protocell | null = null;
    let bestDistanceSq = captureRadius * captureRadius;
    this.cellGrid.forEachRadius(cell.x, cell.y, captureRadius + MAX_PROTOCELL_SIZE, (prey) => {
      if (prey.id === cell.id || deadIds.has(prey.id) || retiredIds.has(prey.id)) return;
      if (prey.features.carnivorous || prey.features.cellWall) return;
      if (cell.colonyId !== undefined && prey.colonyId === cell.colonyId) return;
      if (effectivePreySize(prey) >= maxPreySize || areSisters(cell, prey)) return;
      const dx = prey.x - cell.x;
      const dy = prey.y - cell.y;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq >= bestDistanceSq || this.sheltered(prey, cell)) return;
      best = prey;
      bestDistanceSq = distanceSq;
    });
    const prey = best as Protocell | null;
    if (!prey) return;
    if (random() > SCAVENGE.successAtThreshold * strength) {
      cell.energy = Math.max(0, cell.energy - SCAVENGE.failCost);
      return;
    }
    ensureEnergyFields(prey, this.settings);
    const share = this.settings.predatorDigestionEfficiency * strength;
    const gained = Math.max(0, prey.energy) * share;
    cell.energy = clamp(cell.energy + gained, 0, cell.maxEnergy);
    this.income[INCOME.prey] += gained;
    if (this.incomeByCell) this.cellIncome(cell.id)[4] += gained;
    if (this.carbonOn()) this.gainCarbon(cell, gained + ((prey.carbon ?? 0) + this.carbonQuota(prey)) * share);
    cell.energyUnitsConsumed += gained;
    recordSpeciesPredation(this.state, this.settings, cell, prey);
    this.recordCellDeath(prey.id, deadIds, "predation");
    this.state.counters.predationEvents += 1;
    this.emitEvent(SIM_EVENT.predation, prey.x, prey.y, prey.size);
    this.releaseDetritus(prey.x, prey.y, Math.max(0, prey.energy - gained) + bodyBiomass(prey) * (1 - share));
  }

  private tryParasitism(
    parasite: Protocell,
    dt: number,
    deadIds: Set<number>,
    retiredIds: Set<number>
  ): void {
    const parasiteLevel = clamp(Math.floor(parasite.parasiteLevel), 0, Math.max(0, Math.floor(this.settings.maxParasiteLevel)));
    if (parasiteLevel <= 0 || parasite.features.carnivorous) return;

    const contactRadius =
      parasite.size * (1.15 + parasiteLevel * 0.08) +
      parasite.morphology.captureRadius * 0.36 * (parasite.morphology.contactFactor ?? 1);
    let host: Protocell | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    this.cellGrid.forEachRadius(parasite.x, parasite.y, contactRadius + MAX_PROTOCELL_SIZE, (candidate) => {
      if (
        candidate.id === parasite.id ||
        deadIds.has(candidate.id) ||
        retiredIds.has(candidate.id) ||
        candidate.energy <= this.settings.parasiteMinHostEnergy ||
        // WP-43: the parasite's key must fit the host's surface receptor (lock and key).
        (parasite.parasiteKey !== undefined &&
          candidate.receptor !== undefined &&
          keyDistance(parasite.parasiteKey, candidate.receptor) > this.settings.parasiteKeyTolerance)
      ) return;
      const dx = candidate.x - parasite.x;
      const dy = candidate.y - parasite.y;
      const distance = Math.hypot(dx, dy);
      const effectiveRadius = contactRadius + candidate.size * 0.72;
      if (distance > effectiveRadius) return;
      const score = distance - candidate.energy * 0.015;
      if (score >= bestScore) return;
      host = candidate;
      bestScore = score;
    });

    const targetHost = host as Protocell | null;
    if (!targetHost) return;

    ensureEnergyFields(targetHost, this.settings);
    const resistance = clamp(Math.floor(targetHost.parasiteResistance), 0, Math.max(0, Math.floor(this.settings.maxParasiteResistance)));
    const levelDifference = parasiteLevel - resistance;
    const resistanceFactor = levelDifference >= 0
      ? 1 + levelDifference * 0.22
      : levelDifference === -1
        ? 0.45
        : levelDifference === -2
          ? 0.2
          : 0.08;
    const siphonRate =
      this.settings.parasiteSiphonRate *
      (0.72 + parasiteLevel * 0.48) *
      (parasite.morphology.contactFactor ?? 1) *
      clamp(resistanceFactor, 0.05, 1.55);
    const availableEnergy = Math.max(0, targetHost.energy - this.settings.parasiteMinHostEnergy);
    const drained = Math.min(availableEnergy, siphonRate * dt);
    if (drained <= 0) return;

    targetHost.energy = Math.max(0, targetHost.energy - drained);
    parasite.energy = clamp(parasite.energy + drained * this.settings.parasiteSiphonEfficiency, 0, parasite.maxEnergy);
    this.income[INCOME.parasite] += drained * this.settings.parasiteSiphonEfficiency;
    if (this.carbonOn()) this.gainCarbon(parasite, drained * this.settings.parasiteSiphonEfficiency);
    parasite.energyUnitsConsumed += drained / Math.max(0.001, this.settings.foodEnergyValue);

    const dx = targetHost.x - parasite.x;
    const dy = targetHost.y - parasite.y;
    const distance = Math.max(0.001, Math.hypot(dx, dy));
    const tether = drained * 0.012;
    parasite.vx += (dx / distance) * tether;
    parasite.vy += (dy / distance) * tether;
    targetHost.vx -= (dx / distance) * tether * 0.4;
    targetHost.vy -= (dy / distance) * tether * 0.4;
  }

  private absorbFood(cell: Protocell, eatenFoodIds: Set<number>): void {
    if (cell.energy >= cell.maxEnergy) return;
    const growthBonus = Math.max(0, cell.size - cell.baseSize);
    const baseAbsorbRadius = cell.morphology.captureRadius + growthBonus * 0.7;
    this.foodGrid.forEachRadius(cell.x, cell.y, baseAbsorbRadius + 4, (particle) => {
      if (eatenFoodIds.has(particle.id)) return;

      const dx = particle.x - cell.x;
      const dy = particle.y - cell.y;
      const absorbRadius = baseAbsorbRadius + Math.max(2, particle.size);
      if (dx * dx + dy * dy > absorbRadius * absorbRadius) return;

      eatenFoodIds.add(particle.id);
      cell.foodEatenSinceDivision += 1;
      cell.foodCount = cell.foodEatenSinceDivision;
      cell.energyUnitsConsumed += 1;
      // A particle is worth exactly what it holds (ecology update: it used to be at least half a
      // unit, so particles holding 0.24-0.5 paid out more than they carried into the deposit).
      cell.energy = clamp(cell.energy + this.assimilate(cell, this.settings.foodEnergyValue * particle.energy), 0, cell.maxEnergy);
      updateVisualGrowthSize(cell, this.settings);
      return false;
    });
  }

  private absorbFoodClouds(cell: Protocell, dt: number): void {
    if (this.state.foodClouds.length === 0) return;
    if (cell.energy >= cell.maxEnergy) return;

    const growthBonus = Math.max(0, cell.size - cell.baseSize);
    const captureRadius = cell.morphology.captureRadius + growthBonus * 0.7;
    const captureEfficiency =
      (cell.morphology.feedingEfficiency ?? 1) *
      (0.72 + clamp(cell.morphology.captureRadius / Math.max(1, cell.baseSize * 1.2) - 1, 0, 0.8) * 0.18);
    let absorbedAny = false;
    this.foodCloudGrid.forEachRadius(cell.x, cell.y, captureRadius + this.settings.foodCloudMaxRadius, (cloud) => {
      if (cloud.energy < this.settings.foodCloudMinEnergy) return;
      const dx = cloud.x - cell.x;
      const dy = cloud.y - cell.y;
      const effectiveRadius = cloud.radius + captureRadius;
      const distance = Math.hypot(dx, dy);
      if (distance >= effectiveRadius) return;

      const falloff = 1 - distance / Math.max(1, effectiveRadius);
      const kindAccess = cloud.kind === "sedimentCloud" ? 0.88 : cloud.kind === "mixedCloud" ? 0.96 : 1;
      // A cloud holds food in particle units (merged particles' energy; it settles into the
      // deposit in the same units), so a unit taken from it is worth foodEnergyValue, exactly
      // like a particle or a deposit unit. (Ecology update: it used to give 1, a twelfth.)
      const unitValue = Math.max(0.001, this.settings.foodEnergyValue);
      const uptake = this.settings.foodCloudAbsorptionRate * captureEfficiency * cloud.density * falloff * kindAccess * dt;
      const absorbed = Math.min(cloud.energy, uptake, Math.max(0, cell.maxEnergy - cell.energy) / unitValue);
      if (absorbed <= 0) return;

      cloud.energy -= absorbed;
      updateFoodCloudDensity(cloud);
      cell.energy = clamp(cell.energy + this.assimilate(cell, absorbed * unitValue), 0, cell.maxEnergy);
      const foodEquivalent = absorbed;
      cell.foodEatenSinceDivision += foodEquivalent;
      cell.foodCount = cell.foodEatenSinceDivision;
      cell.energyUnitsConsumed += foodEquivalent;
      absorbedAny = true;
      if (cell.energy >= cell.maxEnergy) return false;
      return undefined;
    });

    if (absorbedAny) updateVisualGrowthSize(cell, this.settings);
  }

  private absorbChemicalHaze(cell: Protocell, dt: number): void {
    if (!this.settings.chemicalHazeEnabled || cell.energy >= cell.maxEnergy) return;
    const field = this.state.chemicalHaze;
    if (field.energy.length === 0) return;

    const gx = clamp((cell.x / Math.max(1, this.settings.worldWidth)) * (field.width - 1), 0, field.width - 1);
    const gy = clamp((cell.y / Math.max(1, this.settings.worldHeight)) * (field.height - 1), 0, field.height - 1);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(field.width - 1, x0 + 1);
    const y1 = Math.min(field.height - 1, y0 + 1);
    const tx = gx - x0;
    const ty = gy - y0;
    const i00 = y0 * field.width + x0;
    const i10 = y0 * field.width + x1;
    const i01 = y1 * field.width + x0;
    const i11 = y1 * field.width + x1;
    const localHaze = lerp(lerp(field.energy[i00], field.energy[i10], tx), lerp(field.energy[i01], field.energy[i11], tx), ty);
    if (localHaze <= 0.005) return;

    const captureEfficiency =
      (cell.morphology.feedingEfficiency ?? 1) *
      (0.55 + clamp(cell.morphology.captureRadius / Math.max(1, cell.baseSize * 1.2) - 1, 0, 0.8) * 0.1);
    const uptake = this.settings.chemicalHazeAbsorptionRate * localHaze * captureEfficiency * dt;
    const absorbed = Math.min(localHaze, uptake, Math.max(0, cell.maxEnergy - cell.energy));
    if (absorbed <= 0) return;

    cell.energy = clamp(cell.energy + this.assimilate(cell, absorbed), 0, cell.maxEnergy);
    // What the cell takes leaves the haze (ecology update: it used to remove a quarter,
    // so three quarters of every uptake was energy from nothing).
    const removal = absorbed;
    field.energy[i00] = Math.max(0, field.energy[i00] - removal * (1 - tx) * (1 - ty));
    field.energy[i10] = Math.max(0, field.energy[i10] - removal * tx * (1 - ty));
    field.energy[i01] = Math.max(0, field.energy[i01] - removal * (1 - tx) * ty);
    field.energy[i11] = Math.max(0, field.energy[i11] - removal * tx * ty);
  }

  private absorbDeposit(cell: Protocell, reach = 1): void {
    const energyNeeded = Math.max(0, cell.maxEnergy - cell.energy);
    if (energyNeeded <= 0) return;

    const captureWidth = cell.morphology.captureRadius + cell.size * 0.55;
    const start = depositIndexForX(cell.x - captureWidth, this.settings.worldWidth, this.state.depositCells.length);
    const end = depositIndexForX(cell.x + captureWidth, this.settings.worldWidth, this.state.depositCells.length);
    const cellWidth = this.settings.worldWidth / this.state.depositCells.length;
    const uptakeRate = DEPOSIT_UPTAKE_RATE * reach * (cell.morphology.feedingEfficiency ?? 1) * (1 + clamp(cell.size / FOUNDER_SIZE - 1, 0, 1) * 0.25);
    let remaining = Math.min(energyNeeded / Math.max(0.001, this.settings.foodEnergyValue), uptakeRate);

    for (let index = start; index <= end && remaining > 0; index += 1) {
      const deposit = this.state.depositCells[index];
      if (!deposit || deposit.amount <= 0.002) continue;
      const cellX = (index + 0.5) * cellWidth;
      const influence = clamp(1 - Math.abs(cellX - cell.x) / Math.max(1, captureWidth + cellWidth * 0.5), 0, 1);
      if (influence <= 0) continue;
      const eaten = Math.min(deposit.amount, remaining * (0.35 + influence * 0.65));
      deposit.amount -= eaten;
      cell.foodEatenSinceDivision += eaten;
      cell.foodCount = cell.foodEatenSinceDivision;
      cell.energyUnitsConsumed += eaten;
      cell.energy = clamp(cell.energy + this.assimilate(cell, eaten * this.settings.foodEnergyValue), 0, cell.maxEnergy);
      remaining -= eaten;
    }

    if (cell.foodEatenSinceDivision > 0) updateVisualGrowthSize(cell, this.settings);
  }

  // WP-40: daughters inherit a mutated copy of the parent's genome and express it.
  // Evolution v3 (bio/heredity.ts): each daughter is a copy of the parent's traits
  // with small changes, now and then a level step, and rarely a weak new ability.
  private splitCell(parent: Protocell): Protocell[] {
    const angle = random() * Math.PI * 2;
    // The trait surcharge on top of the base division threshold is the cost of
    // dividing; the rest is split evenly between the daughters.
    const surcharge = Math.max(0, parent.maxEnergy - this.settings.maxProtocellEnergy);
    const inheritedEnergy = Math.max(1, (parent.energy - surcharge) / 2);
    const first = this.createInheritedCell(parent, inheritedEnergy, angle);
    const firstJump = this.lastJump;
    const second = this.createInheritedCell(parent, inheritedEnergy, angle + Math.PI);
    const secondJump = this.lastJump;
    this.assignColony(parent, first, second);
    const firstInnovation = featureInnovation(parent, first, firstJump);
    const secondInnovation = featureInnovation(parent, second, secondJump);
    if (firstInnovation?.gained) first.colorGenome = mutateColorGenome(first.colorGenome, COLOR_INNOVATION_SHIFT_MULTIPLIER, true);
    if (secondInnovation?.gained) second.colorGenome = mutateColorGenome(second.colorGenome, COLOR_INNOVATION_SHIFT_MULTIPLIER, true);
    this.countInnovation(firstInnovation);
    this.countInnovation(secondInnovation);
    this.recordArmsRaceTraitOrigins(parent, first);
    this.recordArmsRaceTraitOrigins(parent, second);
    maybeAssignDaughterSpecies(this.state, this.settings, parent, first, firstInnovation);
    maybeAssignDaughterSpecies(this.state, this.settings, parent, second, secondInnovation);

    this.state.counters.births += 2;
    this.emitEvent(SIM_EVENT.division, parent.x, parent.y, parent.size);
    if (first.speciesId !== parent.speciesId) this.emitEvent(SIM_EVENT.speciation, first.x, first.y, first.size);
    if (second.speciesId !== parent.speciesId) this.emitEvent(SIM_EVENT.speciation, second.x, second.y, second.size);
    return [first, second];
  }

  /**
   * WP-45: sticky daughters can stay together. Each daughter's own kin adhesion
   * decides whether it stays bonded; a new colony forms only when both stay.
   * Colonies are capped so one clump cannot swallow the tank.
   */
  private assignColony(parent: Protocell, first: Protocell, second: Protocell): void {
    const stays = (daughter: Protocell): boolean => {
      const kin = daughter.adhesionKin ?? 0;
      return kin >= 0.25 && random() < 0.4 + 0.6 * kin;
    };
    const firstStays = stays(first);
    const secondStays = stays(second);
    const parentColony = parent.colonyId;
    const colonySize = parentColony !== undefined ? parent.colonySize ?? 1 : 0;
    if (parentColony !== undefined && colonySize < MAX_COLONY_SIZE) {
      if (firstStays) first.colonyId = parentColony;
      if (secondStays) second.colonyId = parentColony;
    } else if (parentColony === undefined && firstStays && secondStays) {
      const id = (this.state.nextColonyId = (this.state.nextColonyId ?? 1) + 1);
      first.colonyId = id;
      second.colonyId = id;
    }
  }

  /**
   * WP-45: colony mechanics, once per tick before cells move. Members are pulled
   * toward their colony's centre (soft springs), share velocity so the clump moves
   * and sinks as one, and strongly bonded colonies share energy. Bonds break when
   * stretched too far or, rarely, at random for weakly sticky cells.
   */
  private updateColonies(dt: number): void {
    const colonies = this.colonyScratch;
    colonies.clear();
    for (const cell of this.state.protocells) {
      if (cell.colonyId === undefined) continue;
      let entry = colonies.get(cell.colonyId);
      if (!entry) {
        entry = { n: 0, x: 0, y: 0, vx: 0, vy: 0, energy: 0, size: 0 };
        colonies.set(cell.colonyId, entry);
      }
      entry.n += 1;
      entry.x += cell.x;
      entry.y += cell.y;
      entry.vx += cell.vx;
      entry.vy += cell.vy;
      entry.energy += cell.energy;
      entry.size += cell.size;
    }
    for (const cell of this.state.protocells) {
      if (cell.colonyId === undefined) {
        cell.colonySize = 1;
        continue;
      }
      const entry = colonies.get(cell.colonyId)!;
      if (entry.n < 2) {
        cell.colonyId = undefined;
        cell.colonySize = 1;
        continue;
      }
      cell.colonySize = entry.n;
      const cx = entry.x / entry.n;
      const cy = entry.y / entry.n;
      const dx = cx - cell.x;
      const dy = cy - cell.y;
      const distance = Math.hypot(dx, dy);
      const rest = Math.sqrt(entry.n) * (entry.size / entry.n) * 1.3;
      const kin = cell.adhesionKin ?? 0;
      if (distance > rest * 4 || random() < (1 - kin) * 0.0004 * dt) {
        cell.colonyId = undefined;
        cell.colonySize = 1;
        continue;
      }
      if (distance > rest && distance > 0.001) {
        const pull = ((distance - rest) / distance) * 0.02 * dt;
        cell.vx += dx * pull;
        cell.vy += dy * pull;
      }
      const blend = Math.min(1, 0.15 * dt);
      cell.vx += (entry.vx / entry.n - cell.vx) * blend;
      cell.vy += (entry.vy / entry.n - cell.vy) * blend;
      if (kin >= 0.6) cell.energy += (entry.energy / entry.n - cell.energy) * Math.min(1, 0.02 * dt);
    }
  }

  private countInnovation(innovation: FeatureJumpResult | null): void {
    if (!innovation) return;
    this.state.counters.evolutionaryJumpEvents += 1;
    if (innovation.gained) this.state.counters.featureGainEvents += 1;
    else this.state.counters.featureLossEvents += 1;
  }

  private createInheritedCell(parent: Protocell, energy: number, angle: number): Protocell {
    const traits = copyHeritable(parent);
    this.lastJump = mutateHeritable(traits, this.settings, GENOME_LIMITS, random, 1, this.localTemperature(parent.x, parent.y), this.v4Genetics());
    const baseSize = traits.baseSize;
    const offset = Math.max(baseSize, parent.baseSize) * 0.62;
    const cell: Protocell = {
      id: this.state.counters.nextProtocellId++,
      x: parent.x + Math.cos(angle) * offset,
      y: parent.y + Math.sin(angle) * 0.45 * offset,
      vx: parent.vx * 0.45,
      vy: parent.vy * 0.45,
      orientation: wrapAngle(parent.orientation + randomBetween(-0.18, 0.18)),
      angularVelocity: parent.angularVelocity * 0.35 + randomBetween(-0.012, 0.012),
      size: baseSize,
      baseSize,
      buoyancy: traits.buoyancy,
      energy,
      maxEnergy: parent.maxEnergy,
      energyUnitsConsumed: parent.energyUnitsConsumed * 0.48,
      foodCount: 0,
      foodEatenSinceDivision: 0,
      generation: parent.generation + 1,
      lineageId: parent.lineageId,
      speciesId: parent.speciesId,
      colorGenome: mutateColorGenome(parent.colorGenome),
      parasiteLevel: traits.parasiteLevel,
      parasiteResistance: traits.parasiteResistance,
      membrane: traits.membrane,
      morphology: computeMorphology(traits.membrane, baseSize),
      features: traits.features,
      receptor: traits.receptor,
      parasiteKey: traits.parasiteKey,
      ...(traits.controller ? { controller: traits.controller, ctl: createControllerState() } : {}),
      adhesionKin: traits.adhesionKin,
      adhesionSurface: traits.adhesionSurface,
      burrow: traits.burrow,
      pathways: traits.pathways,
      enzymeTemp: traits.enzymeTemp,
      detox: traits.detox,
      mutator: traits.mutator,
      predatorCost: traits.predatorCost,
      dormant: traits.dormant,
      dormantTemp: traits.dormantTemp,
      stepScale: traits.stepScale,
      switching: traits.switching,
      plasmidPathway: traits.plasmidPathway,
      plasmidStrength: traits.plasmidStrength,
      plasmidTransfer: traits.plasmidTransfer,
      ancestors: familyOf(parent),
      // Carbon currency: one quota became the second body; any surplus is shared.
      carbon: this.carbonOn() ? Math.max(0, ((parent.carbon ?? 0) - this.carbonQuota(parent)) / 2) : undefined,
      // A daughter starts in its parent's regulatory state (cytoplasm is inherited).
      expression: traits.switching && parent.expression ? parent.expression.slice() : undefined,
      grazeRate: traits.switching ? parent.grazeRate : undefined,
      ...(parent.symbionts?.length ? { symbionts: parent.symbionts.map((symbiont) => ({ ...symbiont })) } : {})
    };
    deriveTraits(cell, this.settings, GENOME_LIMITS);
    ensureBodyOrientation(cell, parent.orientation);
    ensureEnergyFields(cell, this.settings);
    return shapeProtocell(cell);
  }

  private recordArmsRaceTraitOrigins(parent: Protocell, daughter: Protocell): void {
    const species = this.state.species[daughter.speciesId];
    if (!parent.features.movement?.rhythmicBeating && daughter.features.movement?.rhythmicBeating) {
      recordArmsRaceEvent(this.state, this.settings, daughter, {
        type: "innovation_acquired",
        title: `Rhythmic beating evolved in ${species ? speciesLabel(species) : "a swimming lineage"}`,
        description: `${species ? speciesLabel(species) : "A swimming lineage"} began pulsing flagella in a looping beat sequence.`,
        data: { beats: daughter.features.movement.pulsePattern.length, generation: daughter.generation }
      });
    }

    if (!parent.features.cellWall && daughter.features.cellWall) {
      recordArmsRaceEvent(this.state, this.settings, daughter, {
        type: "innovation_acquired",
        title: `Cell Wall evolved in ${species ? speciesLabel(species) : "a prey lineage"}`,
        description: `${species ? speciesLabel(species) : "A prey lineage"} acquired a protective cell wall at level ${daughter.features.cellWall.level}.`,
        data: { level: daughter.features.cellWall.level, generation: daughter.generation }
      });
    }

    if (!parent.features.lyticBreach && daughter.features.lyticBreach) {
      recordArmsRaceEvent(this.state, this.settings, daughter, {
        type: "innovation_acquired",
        title: `Lytic Breach evolved in ${species ? speciesLabel(species) : "a predator lineage"}`,
        description: `${species ? speciesLabel(species) : "A predator lineage"} acquired lytic breach at level ${daughter.features.lyticBreach.level}.`,
        data: { level: daughter.features.lyticBreach.level, generation: daughter.generation }
      });
    }

    if ((parent.parasiteLevel ?? 0) <= 0 && daughter.parasiteLevel > 0) {
      recordArmsRaceEvent(this.state, this.settings, daughter, {
        type: "innovation_acquired",
        title: `Parasitism evolved in ${species ? speciesLabel(species) : "a siphoning lineage"}`,
        description: `${species ? speciesLabel(species) : "A lineage"} began siphoning energy from nearby host cells.`,
        data: { level: daughter.parasiteLevel, generation: daughter.generation }
      });
    }

    if ((parent.parasiteResistance ?? 0) <= 0 && daughter.parasiteResistance > 0) {
      recordArmsRaceEvent(this.state, this.settings, daughter, {
        type: "innovation_acquired",
        title: `Parasite resistance evolved in ${species ? speciesLabel(species) : "a host lineage"}`,
        description: `${species ? speciesLabel(species) : "A lineage"} acquired resistance to energy siphoning.`,
        data: { level: daughter.parasiteResistance, generation: daughter.generation }
      });
    }
  }

  /**
   * WP-44: life keeps originating. Protocells form spontaneously in chimney
   * micropores at a tiny rate that does not depend on the population. In a busy
   * tank they are quietly outcompeted; in an empty one, life re-originates.
   * Off (rate 0) in the golden flow test.
   */
  private maybeSpontaneousOrigin(dt: number): void {
    const rate = this.settings.abiogenesisRate;
    if (!(rate > 0)) return;
    if (random() >= rate * dt) return;

    let spawn: { x: number; y: number };
    if (usesImageMappedEnvironment(this.settings)) {
      spawn = this.protocellSpawnPoint(0, 1);
    } else {
      this.poreSitesForWorld();
      const pores = this.originPores;
      const pore = pores[Math.floor(random() * pores.length)];
      spawn = pore
        ? { x: pore.x + pore.nx * (FOUNDER_SIZE + 2), y: pore.y + pore.ny * (FOUNDER_SIZE + 2) }
        : this.protocellSpawnPoint(0, 1);
    }
    const founder = createFounderCell(this.state, this.settings, spawn.x, spawn.y);
    this.tuneProducerFounder(founder);
    // Each origin is chemically distinct: a strongly varied copy of the minimal founder.
    const traits = copyHeritable(founder);
    mutateHeritable(traits, this.settings, GENOME_LIMITS, random, 6, this.localTemperature(spawn.x, spawn.y), this.v4Genetics());
    const cell = shapeProtocell({ ...founder, ...traits, size: traits.baseSize, morphology: computeMorphology(traits.membrane, traits.baseSize) });
    if (cell.controller) cell.ctl = createControllerState();
    deriveTraits(cell, this.settings, GENOME_LIMITS);
    ensureEnergyFields(cell, this.settings);
    this.state.protocells.push(cell);
    this.state.spontaneousOrigins = (this.state.spontaneousOrigins ?? 0) + 1;
    this.emitEvent(SIM_EVENT.origin, cell.x, cell.y, cell.size);
  }

  private poreSitesForWorld(): PoreSite[] {
    const variant = this.settings.environmentVariant;
    const key = `${this.settings.worldWidth}x${this.settings.worldHeight}:${this.state.randomSeed}:${variant}`;
    if (this.poreSiteKey !== key) {
      this.poreSites = geometryPoreSites(variant, this.settings.worldWidth, this.settings.worldHeight, this.state.randomSeed);
      // Abiogenesis happens in the alkaline towers: warm, porous, hydrogen-rich, with a natural proton gradient.
      const alkaline = this.poreSites.filter((site) => geometryVentChemistry(variant, site.ventIndex).kind === "alkaline");
      this.originPores = alkaline.length > 0 ? alkaline : this.poreSites;
      this.poreSiteKey = key;
    }
    return this.poreSites;
  }

  /** Solid terrain of the current world, or null (classic and image worlds have only a floor height). */
  private terrainFor(): Terrain | null {
    // Called per cell and per food particle: compare the parts instead of building a key string.
    const settings = this.settings;
    if (this.terrainWidth !== settings.worldWidth || this.terrainHeight !== settings.worldHeight || this.terrainVariant !== settings.environmentVariant) {
      this.terrain = geometryTerrain(settings.environmentVariant, settings.worldWidth, settings.worldHeight);
      this.terrainWidth = settings.worldWidth;
      this.terrainHeight = settings.worldHeight;
      this.terrainVariant = settings.environmentVariant;
    }
    return this.terrain;
  }

  private seedProtocells(count: number, x?: number, y?: number, spot?: number): void {
    const where = typeof spot === "number" && Number.isFinite(spot) ? clamp(spot, 0, 0.999999) : undefined;
    for (let index = 0; index < count; index += 1) {
      const { x: spawnX, y: spawnY } = this.protocellSpawnPoint(index, count, x, y, where);
      const founder = createFounderCell(this.state, this.settings, spawnX, spawnY);
      this.tuneProducerFounder(founder);
      this.state.protocells.push(founder);
    }
  }

  /** Producer-first: a founder's chemistry works best at the temperature of the water it arose in. */
  private tuneProducerFounder(cell: Protocell): void {
    if (!this.producerFirst() || !cell.enzymeTemp) return;
    const temperature = this.localTemperature(cell.x, cell.y);
    if (temperature !== undefined && Number.isFinite(temperature)) cell.enzymeTemp[ENZYME.chemolith] = clamp(temperature, 0, 1);
  }

  private protocellSpawnPoint(index: number, count: number, x?: number, y?: number, spot?: number): { x: number; y: number } {
    if (x === undefined && y === undefined && usesImageMappedEnvironment(this.settings)) {
      const candidates = this.state.habitatZones.filter((zone) =>
        zone.kind === "basin" || zone.kind === "plumeEdge" || zone.kind === "ventCore" || zone.kind === "channel"
      );
      const zone = candidates.length ? candidates[index % candidates.length] : undefined;
      if (zone) {
        const width = this.settings.worldWidth;
        const height = this.settings.worldHeight;
        const radius = Math.max(18, zone.radius * Math.min(width, height));
        const angle = randomBetween(-Math.PI, Math.PI);
        const distance = Math.sqrt(random()) * radius * (zone.kind === "ventCore" ? 0.24 : 0.4);
        return {
          x: clamp(zone.x * width + Math.cos(angle) * distance, FOUNDER_SIZE + 2, width - FOUNDER_SIZE - 2),
          y: clamp(zone.y * height + Math.sin(angle) * distance * 0.72, FOUNDER_SIZE + 2, height - FOUNDER_SIZE - 2)
        };
      }
    }

    if (x === undefined && y === undefined && this.terrainFor()) {
      // Seeded founders start where life starts: at the mouths of the alkaline pores.
      this.poreSitesForWorld();
      const pores = Math.max(1, this.originPores.length);
      const first = spot === undefined ? 3 : Math.floor(spot * pores);
      const pore = this.originPores[(index * 7 + first) % pores];
      if (pore) return { x: pore.x + pore.nx * (FOUNDER_SIZE + 2), y: pore.y + pore.ny * (FOUNDER_SIZE + 2) };
    }

    const slot = spot !== undefined ? (spot + index / Math.max(1, count)) % 1 : count === 1 ? 0.5 : (index + 0.5) / count;
    const spawnX = x ?? this.settings.worldWidth * (0.2 + slot * 0.6 + randomBetween(-0.02, 0.02));
    const floorY = substrateSurfaceY(spawnX, this.settings.worldWidth, this.settings.worldHeight, this.settings);
    const spawnY = y ?? Math.min(floorY - FOUNDER_SIZE - 8, this.settings.worldHeight * (0.42 + random() * 0.12));
    return { x: spawnX, y: spawnY };
  }

  private dropUpgrade(type: UpgradeType, x: number, y: number): void {
    const margin = 18;
    this.state.upgradeParticles.push({
      id: this.state.counters.nextUpgradeParticleId++,
      x: clamp(x, margin, this.settings.worldWidth - margin),
      y: clamp(y, margin, this.settings.worldHeight - margin),
      vx: randomBetween(-0.08, 0.08),
      vy: randomBetween(0.035, 0.09),
      type,
      color: upgradeColor(type),
      radius: 6,
      claimed: false
    });
  }

  private seedCarnivory(): void {
    if (this.state.protocells.length === 0) return;
    const cell = this.state.protocells[Math.floor(random() * this.state.protocells.length)];
    this.applyDirectedUpgradeToCell(cell, "carnivorous");
  }

  private seedRhythmicMovement(): void {
    if (this.state.protocells.length === 0) return;

    const ready = this.state.protocells.filter(
      (cell) => cell.features.movement && cell.features.movement.flagella.length > 1 && !cell.features.movement.rhythmicBeating?.enabled
    );
    const movers = this.state.protocells.filter((cell) => cell.features.movement && !cell.features.movement.rhythmicBeating?.enabled);
    const pool = ready.length ? ready : movers.length ? movers : this.state.protocells;
    const cell = pool[Math.floor(random() * pool.length)];
    this.applyDirectedUpgradeToCell(cell, "rhythmicBeating");
  }

  private seedCellWall(): void {
    const candidates = this.state.protocells.filter((cell) => !cell.features.carnivorous);
    if (candidates.length === 0) return;
    const cell = candidates[Math.floor(random() * candidates.length)];
    this.applyDirectedUpgradeToCell(cell, "cellWall");
  }

  private seedLyticBreach(): void {
    if (this.state.protocells.length === 0) return;
    const predators = this.state.protocells.filter((cell) => cell.features.carnivorous);
    const cell = predators.length
      ? predators[Math.floor(random() * predators.length)]
      : this.state.protocells[Math.floor(random() * this.state.protocells.length)];
    if (!cell.features.carnivorous) this.applyDirectedUpgradeToCell(cell, "carnivorous");
    this.applyDirectedUpgradeToCell(cell, "lyticBreach");
  }

  private seedParasitism(): void {
    const candidates = this.state.protocells.filter((cell) => !cell.features.carnivorous);
    if (candidates.length === 0) return;
    const cell = candidates[Math.floor(random() * candidates.length)];
    this.applyDirectedUpgradeToCell(cell, "parasitism");
  }

  private applyParasitismEvolutionaryJump(cell: Protocell): boolean {
    if (cell.features.carnivorous) return false;
    const maxLevel = Math.max(1, Math.floor(this.settings.maxParasiteLevel));
    const current = clamp(Math.floor(cell.parasiteLevel ?? 0), 0, maxLevel);
    if (current >= maxLevel) return false;
    cell.parasiteLevel = current + 1;
    return true;
  }

  private applyDirectedUpgradeToCell(cell: Protocell, type: UpgradeType): boolean {
    ensureEnergyFields(cell, this.settings);
    const finishUpgrade = (applied: boolean): boolean => {
      if (applied) {
        cell.colorGenome = mutateColorGenome(cell.colorGenome, COLOR_INNOVATION_SHIFT_MULTIPLIER, true);
        // The edit is to the cell's heritable traits, so daughters inherit it.
        deriveTraits(cell, this.settings, GENOME_LIMITS);
      }
      return applied;
    };

    if (type === "movement") {
      if (!cell.features.movement) cell.features.movement = createInitialMovementTrait();
      else addMovementFlagellum(cell.features.movement);
      return finishUpgrade(true);
    }

    if (type === "rhythmicBeating") {
      if (!cell.features.movement) cell.features.movement = createInitialMovementTrait();
      while (cell.features.movement.flagella.length < 2) {
        if (!addMovementFlagellum(cell.features.movement)) break;
      }
      return finishUpgrade(activateRhythmicBeating(cell.features.movement));
    }

    if (type === "carnivorous") {
      // Predation is the engulfing pathway: raise it to the next predator level.
      const maxLevel = Math.max(1, Math.floor(this.settings.maxPredatorLevel));
      const pathways = cell.pathways ?? (cell.pathways = [1, 0, 0, 0, 0]);
      const level = Math.floor(clamp(pathways[ENZYME.engulf], 0, 1) * maxLevel);
      if (level >= maxLevel) return finishUpgrade(false);
      pathways[ENZYME.engulf] = Math.min(1, (level + 1.05) / maxLevel);
      return finishUpgrade(true);
    }

    if (type === "cellWall") {
      if (cell.features.carnivorous) return false;
      const nextLevel = Math.min(
        Math.max(1, Math.floor(this.settings.maxCellWallLevel)),
        Math.max(0, Math.floor(cell.features.cellWall?.level ?? 0)) + 1
      );
      cell.features.cellWall = {
        level: nextLevel,
        costMultiplier: armsRaceTraitCostMultiplier(cell.features.cellWall, this.settings)
      };
      cell.features.lyticBreach = undefined;
      return finishUpgrade(true);
    }

    if (type === "parasitism") {
      return finishUpgrade(this.applyParasitismEvolutionaryJump(cell));
    }

    if (!cell.features.carnivorous) return finishUpgrade(false);
    const nextLevel = Math.min(
      Math.max(1, Math.floor(this.settings.maxLyticBreachLevel)),
      Math.max(0, Math.floor(cell.features.lyticBreach?.level ?? 0)) + 1
    );
    cell.features.lyticBreach = {
      level: nextLevel,
      costMultiplier: armsRaceTraitCostMultiplier(cell.features.lyticBreach, this.settings)
    };
    cell.features.cellWall = undefined;
    return finishUpgrade(true);
  }

  private resizeWorld(width: number, height: number): void {
    const nextWidth = Math.max(320, width);
    const nextHeight = Math.max(240, height);
    const oldWidth = this.settings.worldWidth;
    const oldHeight = this.settings.worldHeight;
    if (Math.abs(nextWidth - oldWidth) < 1 && Math.abs(nextHeight - oldHeight) < 1) return;

    const sx = nextWidth / Math.max(1, oldWidth);
    const sy = nextHeight / Math.max(1, oldHeight);

    this.settings.worldWidth = nextWidth;
    this.settings.worldHeight = nextHeight;
    this.state.settings.worldWidth = nextWidth;
    this.state.settings.worldHeight = nextHeight;

    if (usesImageMappedEnvironment(this.settings)) {
      this.state.vents = createDefaultVents(this.settings);
      this.resetVentRuntimeState();
    } else {
      for (const [index, vent] of this.state.vents.entries()) {
        const visual = this.ventSpec(index);
        vent.x = visual.x * nextWidth;
        vent.y = geometryVentMouthY(this.settings.environmentVariant, visual, nextWidth, nextHeight);
        vent.radius = visual.radius * nextWidth;
      }
    }
    this.state.foodEmitters = createDefaultFoodEmitters(this.settings, this.state.vents);
    this.secondaryEmitterBudgets = this.state.foodEmitters.map(() => 0);
    this.state.bottomSeeps = createDefaultBottomSeeps(this.settings);
    this.bottomSeepBudgets = this.state.bottomSeeps.map(() => 0);
    for (const particle of this.state.chemicalParticles) {
      particle.x *= sx;
      particle.y *= sy;
    }
    for (const cell of this.state.protocells) {
      cell.x *= sx;
      cell.y *= sy;
    }
    for (const upgrade of this.state.upgradeParticles) {
      upgrade.x *= sx;
      upgrade.y *= sy;
    }
    this.markFlowFieldDirty();
    this.envFields.syncLayout(this.settings, this.state.flowField);
    this.loggedImageSourceMapping = false;
    this.logImageSourceMappingOnce("resize");
  }

  private sampleFlow(x: number, y: number, out?: FlowSample): FlowSample {
    const width = this.settings.worldWidth;
    const height = this.settings.worldHeight;
    const buckets = habitatZoneBucketsFor(this.state.habitatZones, width, height);
    const habitat = sampleHabitatZones(this.state.habitatZones, x, y, width, height, this.state.elapsedTicks, buckets);
    return this.sampleFlowWithHabitat(x, y, habitat, out);
  }

  /**
   * Flow for protocells. Same as sampleFlow() except the direct swell term comes
   * from a coarse grid refreshed every few ticks instead of being evaluated per
   * cell. Cells are biology (not pinned by the golden flow test), and this is
   * the dominant cost in crowded worlds. Food and clouds still use sampleFlow().
   */
  private sampleCellFlow(x: number, y: number, out: FlowSample): FlowSample {
    const width = this.settings.worldWidth;
    const height = this.settings.worldHeight;
    const buckets = habitatZoneBucketsFor(this.state.habitatZones, width, height);
    const habitat = sampleHabitatZones(this.state.habitatZones, x, y, width, height, this.state.elapsedTicks, buckets);
    const field = this.state.flowField;
    const gx = clamp((x / Math.max(1, width)) * (field.width - 1), 0, field.width - 1);
    const gy = clamp((y / Math.max(1, height)) * (field.height - 1), 0, field.height - 1);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(field.width - 1, x0 + 1);
    const y1 = Math.min(field.height - 1, y0 + 1);
    const tx = gx - x0;
    const ty = gy - y0;
    out.vx = lerp(lerp(field.vx[y0 * field.width + x0], field.vx[y0 * field.width + x1], tx), lerp(field.vx[y1 * field.width + x0], field.vx[y1 * field.width + x1], tx), ty);
    out.vy = lerp(lerp(field.vy[y0 * field.width + x0], field.vy[y0 * field.width + x1], tx), lerp(field.vy[y1 * field.width + x0], field.vy[y1 * field.width + x1], tx), ty);
    const swell = this.cellSwellGridFor();
    const sx = clamp((x / Math.max(1, width)) * (swell.width - 1), 0, swell.width - 1);
    const sy = clamp((y / Math.max(1, height)) * (swell.height - 1), 0, swell.height - 1);
    const sx0 = Math.floor(sx);
    const sy0 = Math.floor(sy);
    const sx1 = Math.min(swell.width - 1, sx0 + 1);
    const sy1 = Math.min(swell.height - 1, sy0 + 1);
    const ux = sx - sx0;
    const uy = sy - sy0;
    out.vx += lerp(lerp(swell.vx[sy0 * swell.width + sx0], swell.vx[sy0 * swell.width + sx1], ux), lerp(swell.vx[sy1 * swell.width + sx0], swell.vx[sy1 * swell.width + sx1], ux), uy);
    out.vy += lerp(lerp(swell.vy[sy0 * swell.width + sx0], swell.vy[sy0 * swell.width + sx1], ux), lerp(swell.vy[sy1 * swell.width + sx0], swell.vy[sy1 * swell.width + sx1], ux), uy);
    const habitatScale = usesImageMappedEnvironment(this.settings) ? 0.55 : 1;
    const habitatFlowMultiplier = 1 + (habitat.flowMultiplier - 1) * habitatScale;
    out.vx = clamp(out.vx * habitatFlowMultiplier + habitat.vx * habitatScale, -0.5, 0.5);
    out.vy = clamp(out.vy * habitatFlowMultiplier + habitat.vy * habitatScale, -0.78, 0.22);
    const terrain = this.terrainFor();
    if (terrain) terrain.shapeFlow(x, y, out, this.terrainProbe);
    return out;
  }

  /** Coarse grid of the direct swell term for cells, refreshed every 3 ticks. */
  private cellSwellGridFor(): { width: number; height: number; vx: Float32Array; vy: Float32Array } {
    const width = this.settings.worldWidth;
    const height = this.settings.worldHeight;
    const grid = this.cellSwellGrid;
    // Per-cell call: compare numbers, not a key string.
    if (grid.worldWidth === width && grid.worldHeight === height && this.state.elapsedTicks - grid.tick < 3 && this.state.elapsedTicks >= grid.tick) return grid;
    const gridWidth = 64;
    const gridHeight = 36;
    if (grid.vx.length !== gridWidth * gridHeight) {
      grid.vx = new Float32Array(gridWidth * gridHeight);
      grid.vy = new Float32Array(gridWidth * gridHeight);
    }
    grid.width = gridWidth;
    grid.height = gridHeight;
    const strataMap = isStrataVentMap(this.settings);
    const sample = this.protocellSwellScratch;
    for (let row = 0; row < gridHeight; row += 1) {
      const y = (row / (gridHeight - 1)) * height;
      for (let col = 0; col < gridWidth; col += 1) {
        const x = (col / (gridWidth - 1)) * width;
        sample.vx = 0;
        sample.vy = 0;
        addDirectSwellFlow(
          x,
          y,
          sample,
          width,
          height,
          this.state.elapsedTicks,
          this.settings.oceanSwell * (strataMap ? 0.82 : 1),
          this.settings.bottomCurrentStrength * (strataMap ? 0.82 : 1),
          this.settings.eddyStrength * (strataMap ? 0.72 : 1)
        );
        grid.vx[row * gridWidth + col] = sample.vx;
        grid.vy[row * gridWidth + col] = sample.vy;
      }
    }
    grid.worldWidth = width;
    grid.worldHeight = height;
    grid.tick = this.state.elapsedTicks;
    return grid;
  }

  /** Floor height for cells from a per-pixel table (classic); image maps use the exact profile. */
  private cellFloorY(x: number): number {
    if (usesImageMappedEnvironment(this.settings)) {
      return substrateSurfaceY(x, this.settings.worldWidth, this.settings.worldHeight, this.settings);
    }
    const width = Math.max(1, Math.round(this.settings.worldWidth));
    // Per-cell call: only build the key string when the world could have changed.
    if (this.cellFloorWidth !== width || this.cellFloorHeight !== this.settings.worldHeight || this.cellFloorVariant !== this.settings.environmentVariant) {
      this.cellFloorWidth = width;
      this.cellFloorHeight = this.settings.worldHeight;
      this.cellFloorVariant = this.settings.environmentVariant;
      this.cellFloorKey = "";
    }
    const key = this.cellFloorKey || `${width}x${this.settings.worldHeight}:${this.settings.environmentVariant}`;
    if (this.cellFloorKey !== key) {
      this.cellFloorTable = new Float32Array(width + 2);
      for (let px = 0; px <= width + 1; px += 1) {
        this.cellFloorTable[px] = geometryFloorY(this.settings.environmentVariant, px, this.settings.worldWidth, this.settings.worldHeight);
      }
      this.cellFloorKey = key;
    }
    const position = clamp(x, 0, width);
    const left = Math.floor(position);
    const t = position - left;
    return this.cellFloorTable[left] * (1 - t) + this.cellFloorTable[left + 1] * t;
  }

  private sampleFlowWithHabitat(x: number, y: number, habitat: HabitatSample, out: FlowSample = { vx: 0, vy: 0 }): FlowSample {
    const field = this.state.flowField;
    const gx = clamp((x / Math.max(1, this.settings.worldWidth)) * (field.width - 1), 0, field.width - 1);
    const gy = clamp((y / Math.max(1, this.settings.worldHeight)) * (field.height - 1), 0, field.height - 1);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(field.width - 1, x0 + 1);
    const y1 = Math.min(field.height - 1, y0 + 1);
    const tx = gx - x0;
    const ty = gy - y0;
    const i00 = y0 * field.width + x0;
    const i10 = y0 * field.width + x1;
    const i01 = y1 * field.width + x0;
    const i11 = y1 * field.width + x1;
    const vx0 = lerp(field.vx[i00], field.vx[i10], tx);
    const vx1 = lerp(field.vx[i01], field.vx[i11], tx);
    const vy0 = lerp(field.vy[i00], field.vy[i10], tx);
    const vy1 = lerp(field.vy[i01], field.vy[i11], tx);
    out.vx = lerp(vx0, vx1, ty);
    out.vy = lerp(vy0, vy1, ty);
    const strataMap = isStrataVentMap(this.settings);
    const directFlowScale = strataMap ? 0.82 : 1;
    addDirectSwellFlow(
      x,
      y,
      out,
      this.settings.worldWidth,
      this.settings.worldHeight,
      this.state.elapsedTicks,
      this.settings.oceanSwell * directFlowScale,
      this.settings.bottomCurrentStrength * (strataMap ? 0.82 : 1),
      this.settings.eddyStrength * (strataMap ? 0.72 : 1)
    );
    const habitatScale = usesImageMappedEnvironment(this.settings) ? (strataMap ? 0.55 : 0.55) : 1;
    const habitatFlowMultiplier = 1 + (habitat.flowMultiplier - 1) * habitatScale;
    out.vx = clamp(out.vx * habitatFlowMultiplier + habitat.vx * habitatScale, -0.5, 0.5);
    out.vy = clamp(out.vy * habitatFlowMultiplier + habitat.vy * habitatScale, -0.78, 0.22);
    const terrain = this.terrainFor();
    if (terrain) terrain.shapeFlow(x, y, out, this.terrainProbe);
    return out;
  }
}

function createInitialState(
  settings: AbiogenesisSettings,
  randomSeed: number,
  randomState = randomSeed
): AbiogenesisState {
  const vents = createDefaultVents(settings);
  return {
    version: 1,
    elapsedTicks: 0,
    randomSeed: normalizeRandomWord(randomSeed, 1),
    randomState: normalizeRandomWord(randomState, normalizeRandomWord(randomSeed, 1)),
    runtime: {
      foodEmitBudgets: [],
      secondaryEmitterBudgets: [],
      bottomSeepBudgets: [],
      ventTargetTimers: [],
      offscreenFoodBudget: 0,
      volcanicEventTimer: 0,
      foodCloudMergeTimer: 0,
      statsRefreshTimer: 0,
      flowFieldUpdateAccumulator: 0,
      flowFieldNeedsRefresh: true
    },
    settings: { ...settings },
    stats: createEmptyStats(),
    counters: {
      nextProtocellId: 1,
      nextProtocellLineageId: 1,
      nextChemicalParticleId: 1,
      nextFoodCloudId: 1,
      nextUpgradeParticleId: 1,
      nextSpeciesIndex: 1,
      nextGenusIndex: 1,
      nextHistoryEventId: 1,
      births: 0,
      deaths: 0,
      predationEvents: 0,
      evolutionaryJumpEvents: 0,
      featureGainEvents: 0,
      featureLossEvents: 0
    },
    deathsByCause: {},
    spontaneousOrigins: 0,
    genesTransferred: 0,
    milestones: createMilestoneLog(),
    nextColonyId: 1,
    vents,
    foodEmitters: createDefaultFoodEmitters(settings, vents),
    bottomSeeps: createDefaultBottomSeeps(settings),
    flowField: createFlowField(settings),
    chemicalHaze: createChemicalHazeField(settings),
    chemicalParticles: [],
    foodClouds: [],
    depositCells: createDepositCells(),
    protocells: [],
    upgradeParticles: [],
    habitatZones: createDefaultHabitatZones(settings),
    species: {},
    historyEvents: [],
    dominantSpeciesId: undefined
  };
}

function assertLoadableStateShape(input: unknown): asserts input is Partial<AbiogenesisState> {
  if (!isRecord(input) || Array.isArray(input)) {
    throw new Error("Cannot rebuild Abiogenesis simulation from an empty or non-object state.");
  }
  if (input.version !== undefined && input.version !== 1) {
    throw new Error(`Unsupported Abiogenesis state version: ${String(input.version)}`);
  }

  if (input.version === 1) {
    for (const field of ["settings", "counters", "protocells", "species"] as const) {
      if (!(field in input)) throw new Error(`Abiogenesis state version 1 is missing ${field}.`);
    }
  }

  for (const field of ["settings", "stats", "counters", "runtime", "flowField", "chemicalHaze", "species"] as const) {
    const value = input[field];
    if (value !== undefined && (!isRecord(value) || Array.isArray(value))) {
      throw new Error(`Abiogenesis state field ${field} must be an object.`);
    }
  }

  const arrayFields = [
    "vents",
    "foodEmitters",
    "bottomSeeps",
    "chemicalParticles",
    "foodClouds",
    "depositCells",
    "protocells",
    "upgradeParticles",
    "habitatZones",
    "historyEvents"
  ] as const;
  for (const field of arrayFields) {
    const value = input[field];
    if (value === undefined) continue;
    if (!Array.isArray(value)) throw new Error(`Abiogenesis state field ${field} must be an array.`);
    if (value.some((entry) => !isRecord(entry) || Array.isArray(entry))) {
      throw new Error(`Abiogenesis state field ${field} contains a malformed entry.`);
    }
  }

  if (Array.isArray(input.protocells)) {
    for (const cell of input.protocells) {
      const raw = cell as unknown as Record<string, unknown>;
      const hasCoreFields = ["id", "x", "y", "energy", "lineageId"].every((field) => field in raw);
      if (!hasCoreFields || !Array.isArray(raw.membrane) || !isRecord(raw.features) || Array.isArray(raw.features)) {
        throw new Error("Abiogenesis state contains a malformed protocell.");
      }
    }
  }

  for (const field of ["foodEmitters", "bottomSeeps"] as const) {
    const entries = input[field];
    if (Array.isArray(entries) && entries.some((entry) => typeof (entry as unknown as Record<string, unknown>).id !== "string")) {
      throw new Error(`Abiogenesis state field ${field} contains an entry without an id.`);
    }
  }
  if (Array.isArray(input.upgradeParticles) && input.upgradeParticles.some((entry) => !isUpgradeType((entry as unknown as Record<string, unknown>).type))) {
    throw new Error("Abiogenesis state contains an upgrade particle with an invalid type.");
  }
  if (
    Array.isArray(input.habitatZones) &&
    input.habitatZones.some((entry) => {
      const raw = entry as unknown as Record<string, unknown>;
      return typeof raw.id !== "string" || !isHabitatZoneKind(raw.kind);
    })
  ) {
    throw new Error("Abiogenesis state contains a malformed habitat zone.");
  }
  if (
    Array.isArray(input.historyEvents) &&
    input.historyEvents.some((entry) => {
      const raw = entry as unknown as Record<string, unknown>;
      return typeof raw.id !== "string" || !isTankHistoryEventType(raw.type);
    })
  ) {
    throw new Error("Abiogenesis state contains a malformed history event.");
  }

  if (isRecord(input.species) && !Array.isArray(input.species)) {
    for (const [id, species] of Object.entries(input.species)) {
      if (!id || !isRecord(species) || Array.isArray(species)) {
        throw new Error("Abiogenesis state contains a malformed species record.");
      }
    }
  }

  if (isRecord(input.flowField)) {
    if (input.flowField.vx !== undefined && !Array.isArray(input.flowField.vx)) {
      throw new Error("Abiogenesis flow field vx must be an array.");
    }
    if (input.flowField.vy !== undefined && !Array.isArray(input.flowField.vy)) {
      throw new Error("Abiogenesis flow field vy must be an array.");
    }
  }
  if (isRecord(input.chemicalHaze) && input.chemicalHaze.energy !== undefined && !Array.isArray(input.chemicalHaze.energy)) {
    throw new Error("Abiogenesis chemical haze energy must be an array.");
  }
}

function normalizeLoadedSettings(input: unknown): AbiogenesisSettings {
  const raw = isRecord(input) ? input : {};
  const settings = { ...DEFAULT_SETTINGS };
  const mutableSettings = settings as unknown as Record<string, unknown>;
  for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
    const value = raw[key];
    if (typeof fallback === "number") {
      mutableSettings[key] = finiteNumber(value, fallback, 0, 1_000_000);
    } else if (typeof fallback === "boolean") {
      mutableSettings[key] = typeof value === "boolean" ? value : fallback;
    } else {
      mutableSettings[key] = typeof value === "string" ? value : fallback;
    }
  }

  // Optional settings (lab live controls such as vent food, specialist advantage and the v4
  // controls) are not in DEFAULT_SETTINGS: keep the ones the save carried, within their ranges,
  // so a reload does not quietly put them back to their defaults.
  for (const live of LIVE_SETTINGS) {
    if (live.key in DEFAULT_SETTINGS) continue;
    const value = raw[live.key];
    if (typeof value === "number" && Number.isFinite(value)) mutableSettings[live.key] = Math.max(live.min, Math.min(live.max, value));
  }
  if (typeof raw.taxonomyRanks === "number" && Number.isFinite(raw.taxonomyRanks)) settings.taxonomyRanks = raw.taxonomyRanks;
  if (typeof raw.matBands === "number" && Number.isFinite(raw.matBands)) settings.matBands = raw.matBands;
  if (typeof raw.localPathwayTuning === "boolean") settings.localPathwayTuning = raw.localPathwayTuning;

  if (!isEnvironmentVariantId(settings.environmentVariant)) settings.environmentVariant = "classic";
  settings.backgroundImagePath = typeof settings.backgroundImagePath === "string"
    ? settings.backgroundImagePath
    : DEFAULT_SETTINGS.backgroundImagePath;
  if (settings.backgroundImagePath.trim().toLowerCase().startsWith("blob:")) {
    settings.backgroundImagePath = usesImageMappedEnvironment(settings)
      ? imageEnvironmentFor(settings).backgroundImagePath
      : DEFAULT_SETTINGS.backgroundImagePath;
  }
  settings.backgroundImageScale = finiteNumber(settings.backgroundImageScale, DEFAULT_SETTINGS.backgroundImageScale, 0.65, 1.65);
  settings.worldWidth = Math.round(finiteNumber(settings.worldWidth, DEFAULT_SETTINGS.worldWidth, 320, 10000));
  settings.worldHeight = Math.round(finiteNumber(settings.worldHeight, DEFAULT_SETTINGS.worldHeight, 240, 10000));
  settings.flowFieldWidth = Math.round(finiteNumber(settings.flowFieldWidth, DEFAULT_SETTINGS.flowFieldWidth, 16, 512));
  settings.flowFieldHeight = Math.round(finiteNumber(settings.flowFieldHeight, DEFAULT_SETTINGS.flowFieldHeight, 16, 512));
  settings.paused = Boolean(settings.paused);
  settings.simulationSpeedMultiplier = finiteNumber(settings.simulationSpeedMultiplier, DEFAULT_SETTINGS.simulationSpeedMultiplier, 0.25, 25);
  settings.maxSimStepsPerFrame = Math.round(finiteNumber(settings.maxSimStepsPerFrame, DEFAULT_SETTINGS.maxSimStepsPerFrame, 1, 60));
  settings.maxPredatorLevel = Math.round(finiteNumber(settings.maxPredatorLevel, DEFAULT_SETTINGS.maxPredatorLevel, 1, 100));
  settings.maxCellWallLevel = Math.round(finiteNumber(settings.maxCellWallLevel, DEFAULT_SETTINGS.maxCellWallLevel, 1, 100));
  settings.maxLyticBreachLevel = Math.round(finiteNumber(settings.maxLyticBreachLevel, DEFAULT_SETTINGS.maxLyticBreachLevel, 1, 100));
  settings.maxParasiteLevel = Math.round(finiteNumber(settings.maxParasiteLevel, DEFAULT_SETTINGS.maxParasiteLevel, 0, 100));
  settings.metabolicSizeExponent = finiteNumber(settings.metabolicSizeExponent, DEFAULT_SETTINGS.metabolicSizeExponent, 0, 4);
  settings.divisionSizeExponent = finiteNumber(settings.divisionSizeExponent, DEFAULT_SETTINGS.divisionSizeExponent, 0, 4);
  settings.abiogenesisRate = finiteNumber(settings.abiogenesisRate, DEFAULT_SETTINGS.abiogenesisRate, 0, 1);
  // A save made at the old default (1/4000, about once a minute) takes the new one; a chosen rate stays.
  if (settings.abiogenesisRate === 1 / 4000) settings.abiogenesisRate = DEFAULT_SETTINGS.abiogenesisRate;
  // Likewise the old breach odds (0.02), under which predators could not answer walls.
  if (settings.lyticBreachLevelUpChance === 0.02) settings.lyticBreachLevelUpChance = DEFAULT_SETTINGS.lyticBreachLevelUpChance;
  settings.populationSoftCap = finiteNumber(settings.populationSoftCap, DEFAULT_SETTINGS.populationSoftCap, 50, 100_000);
  settings.crowdingCostStrength = finiteNumber(settings.crowdingCostStrength, DEFAULT_SETTINGS.crowdingCostStrength, 0, 20);
  settings.parasiteKeyTolerance = Math.round(finiteNumber(settings.parasiteKeyTolerance, DEFAULT_SETTINGS.parasiteKeyTolerance, 0, 16));
  settings.horizontalTransferRate = finiteNumber(settings.horizontalTransferRate, DEFAULT_SETTINGS.horizontalTransferRate, 0, 1);
  // A save still at the old default (1/30000) was never set by hand: it follows the new default (off).
  if (Math.abs(settings.horizontalTransferRate - 1 / 30000) < 1e-12) settings.horizontalTransferRate = DEFAULT_SETTINGS.horizontalTransferRate;
  settings.endosymbiosisChance = finiteNumber(settings.endosymbiosisChance, DEFAULT_SETTINGS.endosymbiosisChance, 0, 1);
  settings.forcingEnabled = typeof settings.forcingEnabled === "boolean" ? settings.forcingEnabled : DEFAULT_SETTINGS.forcingEnabled;
  settings.dayNightMode = DAY_NIGHT_MODES.includes(settings.dayNightMode as DayNightMode) ? settings.dayNightMode : DEFAULT_SETTINGS.dayNightMode;
  settings.dayLengthTicks = finiteNumber(settings.dayLengthTicks, DEFAULT_SETTINGS.dayLengthTicks, 600, 100_000_000);
  settings.ventDriftStrength = finiteNumber(settings.ventDriftStrength, DEFAULT_SETTINGS.ventDriftStrength, 0, 2);
  settings.marineSnowRate = finiteNumber(settings.marineSnowRate, DEFAULT_SETTINGS.marineSnowRate, 0, 2);
  settings.habitatEnabled = typeof settings.habitatEnabled === "boolean" ? settings.habitatEnabled : DEFAULT_SETTINGS.habitatEnabled;
  settings.maxParasiteResistance = Math.round(finiteNumber(settings.maxParasiteResistance, DEFAULT_SETTINGS.maxParasiteResistance, 0, 100));
  settings.foodCloudActivationParticleCount = Math.round(finiteNumber(settings.foodCloudActivationParticleCount, DEFAULT_SETTINGS.foodCloudActivationParticleCount, 0, 1_000_000));
  settings.foodCloudMergeThreshold = Math.round(finiteNumber(settings.foodCloudMergeThreshold, DEFAULT_SETTINGS.foodCloudMergeThreshold, 1, 1_000_000));
  settings.foodCloudVisualSpeckles = Math.round(finiteNumber(settings.foodCloudVisualSpeckles, DEFAULT_SETTINGS.foodCloudVisualSpeckles, 0, 10_000));
  settings.visibleFoodParticleBudget = Math.round(finiteNumber(settings.visibleFoodParticleBudget, DEFAULT_SETTINGS.visibleFoodParticleBudget, 0, 1_000_000));
  settings.speciesExtinctionGraceTicks = finiteNumber(settings.speciesExtinctionGraceTicks, DEFAULT_SETTINGS.speciesExtinctionGraceTicks, 0, 1_000_000_000);
  settings.speciesStatsUpdateInterval = finiteNumber(settings.speciesStatsUpdateInterval, DEFAULT_SETTINGS.speciesStatsUpdateInterval, 1, 1_000_000);
  settings.maxHistoryEvents = Math.round(finiteNumber(settings.maxHistoryEvents, DEFAULT_SETTINGS.maxHistoryEvents, 1, 100_000));
  return settings;
}

function normalizeLoadedState(
  input: Partial<AbiogenesisState>,
  settings: AbiogenesisSettings,
  randomSeed: number,
  randomState: number
): AbiogenesisState {
  const base = createInitialState(settings, randomSeed, randomState);
  const raw = isRecord(input) ? input : {};
  const loadedHistoryEvents = Array.isArray(raw.historyEvents) ? raw.historyEvents.map(normalizeHistoryEvent) : [];
  const highestLoadedHistoryEventId = maxHistoryEventSequence(loadedHistoryEvents);
  const next: AbiogenesisState = {
    ...base,
    version: 1,
    elapsedTicks: finiteNumber(raw.elapsedTicks, 0, 0, Number.MAX_SAFE_INTEGER),
    randomSeed,
    randomState,
    runtime: normalizeLoadedRuntime(raw.runtime, base.runtime),
    settings,
    stats: normalizeLoadedStats(raw.stats, base.stats),
    counters: normalizeLoadedCounters(raw.counters, base.counters),
    deathsByCause: normalizeLoadedDeathsByCause(raw.deathsByCause),
    spontaneousOrigins: Math.floor(finiteNumber(raw.spontaneousOrigins, 0, 0, Number.MAX_SAFE_INTEGER)),
    genesTransferred: Math.floor(finiteNumber(raw.genesTransferred, 0, 0, Number.MAX_SAFE_INTEGER)),
    ...(isRecord(raw.habitat) && Array.isArray(raw.habitat.matHeight)
      ? { habitat: { matHeight: raw.habitat.matHeight.map((value) => finiteNumber(value, 0, 0, MAT_MAX_HEIGHT)), ...normalizeMatBands(raw.habitat, raw.habitat.matHeight.length) } }
      : {}),
    ...(isRecord(raw.forcing)
      ? {
          forcing: {
            rng: Math.floor(finiteNumber(raw.forcing.rng, 1, 0, 0xffffffff)) >>> 0,
            ventDrift: Array.isArray(raw.forcing.ventDrift) ? raw.forcing.ventDrift.map((value) => finiteNumber(value, 1, 0.15, 1.8)) : [],
            snowAccumulator: finiteNumber(raw.forcing.snowAccumulator, 0, 0, 10),
            ...(raw.forcing.baseOceanSwell !== undefined ? { baseOceanSwell: finiteNumber(raw.forcing.baseOceanSwell, 0, 0, 1) } : {})
          }
        }
      : {}),
    // Evolution v4: its random stream resumes where it was.
    ...(isRecord(raw.evolution) ? { evolution: { rng: Math.floor(finiteNumber(raw.evolution.rng, 1, 0, 0xffffffff)) >>> 0 } } : {}),
    milestones: normalizeMilestoneLog(raw.milestones),
    nextColonyId: Math.floor(finiteNumber(raw.nextColonyId, 1, 1, Number.MAX_SAFE_INTEGER)),
    vents: Array.isArray(raw.vents) ? raw.vents.map((vent, index) => normalizeVent(vent, base.vents[index] ?? base.vents[0])) : base.vents,
    foodEmitters: Array.isArray(raw.foodEmitters)
      ? raw.foodEmitters.map((emitter) => normalizeFoodEmitter(emitter)).filter((emitter): emitter is FoodEmitter => Boolean(emitter))
      : base.foodEmitters,
    bottomSeeps: Array.isArray(raw.bottomSeeps)
      ? raw.bottomSeeps.map((seep) => normalizeBottomSeep(seep)).filter((seep): seep is BottomSeepEmitter => Boolean(seep))
      : base.bottomSeeps,
    flowField: normalizeFlowField(raw.flowField, settings),
    chemicalHaze: normalizeChemicalHaze(raw.chemicalHaze, settings),
    chemicalParticles: Array.isArray(raw.chemicalParticles)
      ? raw.chemicalParticles.map((particle) => normalizeChemicalParticle(particle)).filter((particle): particle is ChemicalParticle => Boolean(particle))
      : [],
    foodClouds: Array.isArray(raw.foodClouds)
      ? raw.foodClouds.map((cloud) => normalizeFoodCloud(cloud)).filter((cloud): cloud is FoodCloud => Boolean(cloud))
      : [],
    depositCells: Array.isArray(raw.depositCells)
      ? raw.depositCells.map((deposit) => ({ amount: finiteNumber(isRecord(deposit) ? deposit.amount : 0, 0, 0, 1_000_000) }))
      : base.depositCells,
    protocells: Array.isArray(raw.protocells)
      ? raw.protocells.map((cell) => normalizeProtocell(cell, settings)).filter((cell): cell is Protocell => Boolean(cell))
      : [],
    upgradeParticles: Array.isArray(raw.upgradeParticles)
      ? raw.upgradeParticles.map((upgrade) => normalizeUpgradeParticle(upgrade)).filter((upgrade): upgrade is AbiogenesisState["upgradeParticles"][number] => Boolean(upgrade))
      : [],
    habitatZones: Array.isArray(raw.habitatZones)
      ? raw.habitatZones.map((zone) => normalizeHabitatZone(zone)).filter((zone): zone is HabitatZone => Boolean(zone))
      : base.habitatZones,
    species: normalizeLoadedSpecies(raw.species),
    ...(normalizeLoadedGenera(raw.genera) ? { genera: normalizeLoadedGenera(raw.genera) } : {}),
    ...(normalizeLineage(raw.lineage) ? { lineage: normalizeLineage(raw.lineage) } : {}),
    ...(normalizeVirusState(raw.viruses, settings.worldWidth, settings.worldHeight) ? { viruses: normalizeVirusState(raw.viruses, settings.worldWidth, settings.worldHeight) } : {}),
    ...(typeof raw.plasmidTransfers === "number" && Number.isFinite(raw.plasmidTransfers) ? { plasmidTransfers: Math.floor(Math.max(0, raw.plasmidTransfers)) } : {}),
    historyEvents: loadedHistoryEvents.slice(-settings.maxHistoryEvents),
    dominantSpeciesId: typeof raw.dominantSpeciesId === "string" ? raw.dominantSpeciesId as SpeciesId : undefined
  };

  normalizeUniqueEntityIds(next.protocells);
  normalizeUniqueEntityIds(next.chemicalParticles);
  normalizeUniqueEntityIds(next.foodClouds);
  normalizeUniqueEntityIds(next.upgradeParticles);
  normalizeCounters(next, highestLoadedHistoryEventId);
  if (next.dominantSpeciesId && !next.species[next.dominantSpeciesId]) next.dominantSpeciesId = undefined;
  return next;
}

function normalizeLoadedRuntime(
  input: unknown,
  fallback: AbiogenesisState["runtime"]
): AbiogenesisState["runtime"] {
  const raw = isRecord(input) && !Array.isArray(input) ? input : {};
  return {
    foodEmitBudgets: normalizeRuntimeArray(raw.foodEmitBudgets),
    secondaryEmitterBudgets: normalizeRuntimeArray(raw.secondaryEmitterBudgets),
    bottomSeepBudgets: normalizeRuntimeArray(raw.bottomSeepBudgets),
    ventTargetTimers: normalizeRuntimeArray(raw.ventTargetTimers),
    offscreenFoodBudget: finiteNumber(raw.offscreenFoodBudget, fallback.offscreenFoodBudget, 0, 1_000_000),
    volcanicEventTimer: finiteNumber(raw.volcanicEventTimer, fallback.volcanicEventTimer, 0, 1_000_000_000),
    foodCloudMergeTimer: finiteNumber(raw.foodCloudMergeTimer, fallback.foodCloudMergeTimer, -1_000_000_000, 1_000_000),
    statsRefreshTimer: finiteNumber(raw.statsRefreshTimer, fallback.statsRefreshTimer, 0, 1_000_000),
    flowFieldUpdateAccumulator: finiteNumber(raw.flowFieldUpdateAccumulator, fallback.flowFieldUpdateAccumulator, 0, 1_000_000),
    flowFieldNeedsRefresh: typeof raw.flowFieldNeedsRefresh === "boolean"
      ? raw.flowFieldNeedsRefresh
      : fallback.flowFieldNeedsRefresh
  };
}

function normalizeRuntimeArray(input: unknown): number[] {
  if (!Array.isArray(input)) return [];
  return input.map((value) => finiteNumber(value, 0, 0, 1_000_000));
}

function restoreRuntimeArray(input: unknown, fallback: number[]): number[] {
  if (!Array.isArray(input) || input.length !== fallback.length) return [...fallback];
  return input.map((value, index) => finiteNumber(value, fallback[index] ?? 0, 0, 1_000_000));
}

function normalizeLoadedStats(input: unknown, fallback: AbiogenesisStats): AbiogenesisStats {
  const raw = isRecord(input) ? input : {};
  const next = { ...fallback };
  const mutable = next as unknown as Record<string, unknown>;
  for (const [key, defaultValue] of Object.entries(fallback)) {
    const value = raw[key];
    if (typeof defaultValue === "number") mutable[key] = finiteNumber(value, defaultValue, 0, Number.MAX_SAFE_INTEGER);
    else if (typeof defaultValue === "boolean") mutable[key] = typeof value === "boolean" ? value : defaultValue;
    else if (typeof defaultValue === "string") mutable[key] = typeof value === "string" ? value : defaultValue;
  }
  next.dominantSpeciesId = typeof raw.dominantSpeciesId === "string" ? raw.dominantSpeciesId : undefined;
  return next;
}

function normalizeLoadedCounters(input: unknown, fallback: AbiogenesisCounters): AbiogenesisCounters {
  const raw = isRecord(input) ? input : {};
  const next = { ...fallback };
  const mutable = next as unknown as Record<string, unknown>;
  for (const [key, defaultValue] of Object.entries(fallback)) {
    const minimum = key.startsWith("next") ? 1 : 0;
    mutable[key] = Math.floor(finiteNumber(raw[key], defaultValue, minimum, Number.MAX_SAFE_INTEGER));
  }
  return next;
}

const PROTOCELL_DEATH_CAUSES: readonly ProtocellDeathCause[] = ["starvation", "movementCost", "predatorExhaustion", "predation", "driftedOff", "oxygen", "symbiosis", "virus"];

// Saves from before the per-cause breakdown existed load with an empty record;
// their earlier deaths simply stay unattributed.
function normalizeLoadedDeathsByCause(input: unknown): NonNullable<AbiogenesisState["deathsByCause"]> {
  const raw = isRecord(input) && !Array.isArray(input) ? input : {};
  const deathsByCause: NonNullable<AbiogenesisState["deathsByCause"]> = {};
  for (const cause of PROTOCELL_DEATH_CAUSES) {
    const value = Math.floor(finiteNumber(raw[cause], 0, 0, Number.MAX_SAFE_INTEGER));
    if (value > 0) deathsByCause[cause] = value;
  }
  return deathsByCause;
}

function normalizeLoadedSpecies(input: unknown): Record<SpeciesId, SpeciesRecord> {
  if (!isRecord(input) || Array.isArray(input)) return {};
  const species: Record<SpeciesId, SpeciesRecord> = {};
  for (const [id, value] of Object.entries(input)) {
    species[id] = normalizeSpeciesRecord(id, value);
  }
  return species;
}

function normalizeSpeciesRecord(id: SpeciesId, input: unknown): SpeciesRecord {
  const raw = isRecord(input) ? input : {};
  const stats = isRecord(raw.stats) ? raw.stats : {};
  const relationships = isRecord(raw.relationships) ? raw.relationships : {};
  const originReason: SpeciesRecord["originReason"] =
    raw.originReason === "innovation" || raw.originReason === "traitDivergence" ? raw.originReason : "founder";
  const extinctAtTimeYears = optionalFiniteNumber(raw.extinctAtTimeYears);
  const preyConsumed = normalizeRelationshipCounts(relationships.preyConsumed);
  const eatenBy = normalizeRelationshipCounts(relationships.eatenBy);

  return {
    id,
    parentSpeciesId: typeof raw.parentSpeciesId === "string" ? raw.parentSpeciesId : undefined,
    rootCladeId: typeof raw.rootCladeId === "string" ? raw.rootCladeId : undefined,
    name: typeof raw.name === "string" ? raw.name : id,
    color: typeof raw.color === "string" ? raw.color : "#b8fff0",
    createdAtTimeYears: finiteNumber(raw.createdAtTimeYears, 0, 0, Number.MAX_SAFE_INTEGER),
    createdAtGeneration: Math.floor(finiteNumber(raw.createdAtGeneration, 0, 0, Number.MAX_SAFE_INTEGER)),
    originReason,
    originCellId: normalizeStringOrFiniteNumber(raw.originCellId),
    originLineageId: normalizeStringOrFiniteNumber(raw.originLineageId),
    prototypeTraits: normalizeTraitVector(raw.prototypeTraits),
    features: Array.isArray(raw.features) ? raw.features.filter((feature): feature is string => typeof feature === "string") : [],
    population: Math.floor(finiteNumber(raw.population, 0, 0, Number.MAX_SAFE_INTEGER)),
    peakPopulation: Math.floor(finiteNumber(raw.peakPopulation, 0, 0, Number.MAX_SAFE_INTEGER)),
    currentFraction: finiteNumber(raw.currentFraction, 0, 0, 1),
    firstSeenTimeYears: finiteNumber(raw.firstSeenTimeYears, 0, 0, Number.MAX_SAFE_INTEGER),
    lastSeenTimeYears: finiteNumber(raw.lastSeenTimeYears, 0, 0, Number.MAX_SAFE_INTEGER),
    extinct: typeof raw.extinct === "boolean" ? raw.extinct : false,
    extinctAtTimeYears,
    stats: {
      avgEnergy: finiteNumber(stats.avgEnergy, 0, 0, Number.MAX_SAFE_INTEGER),
      avgSize: finiteNumber(stats.avgSize, 0, 0, Number.MAX_SAFE_INTEGER),
      avgGeneration: finiteNumber(stats.avgGeneration, 0, 0, Number.MAX_SAFE_INTEGER),
      avgComplexity: finiteNumber(stats.avgComplexity, 0, 0, Number.MAX_SAFE_INTEGER)
    },
    relationships: {
      preyConsumed,
      eatenBy,
      descendants: Array.isArray(relationships.descendants)
        ? [...new Set(relationships.descendants.filter((descendant): descendant is string => typeof descendant === "string"))]
        : [],
      // Optional bookkeeping fields are only kept when the save carried them, so a
      // loaded world is structurally identical to the one that was saved.
      ...(relationships.preyConsumedTotal !== undefined
        ? {
            preyConsumedTotal: Math.max(
              sumRelationshipCounts(preyConsumed),
              finiteNumber(relationships.preyConsumedTotal, 0, 0, Number.MAX_SAFE_INTEGER)
            )
          }
        : {}),
      ...(relationships.eatenByTotal !== undefined
        ? {
            eatenByTotal: Math.max(
              sumRelationshipCounts(eatenBy),
              finiteNumber(relationships.eatenByTotal, 0, 0, Number.MAX_SAFE_INTEGER)
            )
          }
        : {}),
      ...(relationships.compacted !== undefined ? { compacted: Boolean(relationships.compacted) } : {})
    },
    // Evolution v4 taxonomy (kept only when the save carried it).
    ...(typeof raw.genusId === "string" ? { genusId: raw.genusId } : {}),
    ...(typeof raw.family === "string" ? { family: raw.family } : {}),
    ...(typeof raw.latinName === "string" ? { latinName: raw.latinName } : {}),
    ...(typeof raw.pendingInnovation === "string" ? { pendingInnovation: raw.pendingInnovation } : {})
  };
}

/** Evolution v4: genera from a save (absent in older saves). */
function normalizeLoadedGenera(input: unknown): Record<string, GenusRecord> | undefined {
  if (!isRecord(input) || Array.isArray(input)) return undefined;
  const genera: Record<string, GenusRecord> = {};
  for (const [id, value] of Object.entries(input)) {
    if (!isRecord(value)) continue;
    genera[id] = {
      id,
      name: typeof value.name === "string" ? value.name : id,
      family: typeof value.family === "string" ? value.family : "graze",
      founderSpeciesId: typeof value.founderSpeciesId === "string" ? value.founderSpeciesId : "species_0",
      ...(typeof value.parentGenusId === "string" ? { parentGenusId: value.parentGenusId } : {}),
      innovation: typeof value.innovation === "string" ? value.innovation : "way",
      createdAtTimeYears: finiteNumber(value.createdAtTimeYears, 0, 0, Number.MAX_SAFE_INTEGER),
      ...(Array.isArray(value.convergentWith) ? { convergentWith: value.convergentWith.filter((item): item is string => typeof item === "string") } : {})
    };
  }
  return genera;
}

function normalizeTraitVector(input: unknown): TraitVector {
  const raw = isRecord(input) ? input : {};
  const traits: TraitVector = {
    size: finiteNumber(raw.size, 0, 0, 100),
    buoyancy: finiteNumber(raw.buoyancy, 0.5, 0, 1),
    roughness: finiteNumber(raw.roughness, 0, 0, 1),
    compactness: finiteNumber(raw.compactness, 1, 0, 1),
    elongation: finiteNumber(raw.elongation, 0, 0, 1),
    asymmetry: finiteNumber(raw.asymmetry, 0, 0, 1),
    spikiness: finiteNumber(raw.spikiness, 0, 0, 1),
    surfaceArea: finiteNumber(raw.surfaceArea, 0, 0, 100),
    sinkRate: finiteNumber(raw.sinkRate, 0, 0, 100),
    flowCoupling: finiteNumber(raw.flowCoupling, 0, 0, 100),
    captureEfficiency: finiteNumber(raw.captureEfficiency, 1, 0, 100),
    hasMovement: finiteNumber(raw.hasMovement, 0, 0, 1),
    hasCarnivory: finiteNumber(raw.hasCarnivory, 0, 0, 1),
    carnivoryLevel: finiteNumber(raw.carnivoryLevel, 0, 0, 100),
    parasiteLevel: finiteNumber(raw.parasiteLevel, 0, 0, 100),
    parasiteResistance: finiteNumber(raw.parasiteResistance, 0, 0, 100),
    hasRhythmicBeating: finiteNumber(raw.hasRhythmicBeating, 0, 0, 1),
    movementForce: finiteNumber(raw.movementForce, 0, 0, 100),
    movementInterval: finiteNumber(raw.movementInterval, 0, 0, 100),
    chemolith: finiteNumber(raw.chemolith, 0, 0, 1),
    photo: finiteNumber(raw.photo, 0, 0, 1),
    osmotroph: finiteNumber(raw.osmotroph, 0, 0, 1),
    holdfast: finiteNumber(raw.holdfast, 0, 0, 1),
    burrower: finiteNumber(raw.burrower, 0, 0, 1),
    hasController: finiteNumber(raw.hasController, 0, 0, 1)
  };
  const flatness = optionalFiniteNumber(raw.flatness);
  if (flatness !== undefined) traits.flatness = clamp(flatness, 0, 100);
  return traits;
}

function normalizeRelationshipCounts(input: unknown): Record<SpeciesId, number> {
  if (!isRecord(input) || Array.isArray(input)) return {};
  const counts: Record<SpeciesId, number> = {};
  for (const [speciesId, count] of Object.entries(input)) {
    counts[speciesId] = Math.floor(finiteNumber(count, 0, 0, Number.MAX_SAFE_INTEGER));
  }
  return counts;
}

function sumRelationshipCounts(counts: Record<SpeciesId, number>): number {
  return Object.values(counts).reduce((total, count) => total + count, 0);
}

function normalizeHistoryEvent(input: unknown): TankHistoryEvent {
  const raw = isRecord(input) ? input : {};
  const data: Record<string, number | string | boolean> = {};
  if (isRecord(raw.data) && !Array.isArray(raw.data)) {
    for (const [key, value] of Object.entries(raw.data)) {
      if (typeof value === "number" && Number.isFinite(value)) data[key] = value;
      else if (typeof value === "string" || typeof value === "boolean") data[key] = value;
    }
  }
  return {
    id: typeof raw.id === "string" ? raw.id : "event_0",
    timeYears: finiteNumber(raw.timeYears, 0, 0, Number.MAX_SAFE_INTEGER),
    type: isTankHistoryEventType(raw.type) ? raw.type : "species_origin",
    speciesId: typeof raw.speciesId === "string" ? raw.speciesId : undefined,
    relatedSpeciesId: typeof raw.relatedSpeciesId === "string" ? raw.relatedSpeciesId : undefined,
    title: typeof raw.title === "string" ? raw.title : "Recovered event",
    description: typeof raw.description === "string" ? raw.description : "Recovered from a legacy save.",
    data: Object.keys(data).length ? data : undefined
  };
}

function normalizeStringOrFiniteNumber(input: unknown): string | number | undefined {
  if (typeof input === "string") return input;
  return typeof input === "number" && Number.isFinite(input) ? input : undefined;
}

function normalizeUniqueEntityIds<T extends { id: number }>(items: T[]): void {
  const seen = new Set<number>();
  const reserved = new Set(items.filter((item) => Number.isSafeInteger(item.id) && item.id > 0).map((item) => item.id));
  let nextId = 1;
  for (const item of items) {
    if (Number.isSafeInteger(item.id) && item.id > 0 && !seen.has(item.id)) {
      seen.add(item.id);
      continue;
    }
    while (seen.has(nextId) || reserved.has(nextId)) nextId += 1;
    item.id = nextId;
    seen.add(nextId);
    nextId += 1;
  }
}

function normalizeCounters(state: AbiogenesisState, highestLoadedHistoryEventId = 0): void {
  state.counters.nextProtocellId = Math.max(
    Math.floor(finiteNumber(state.counters.nextProtocellId, 1, 1, Number.MAX_SAFE_INTEGER)),
    maxId(state.protocells) + 1
  );
  state.counters.nextChemicalParticleId = Math.max(
    Math.floor(finiteNumber(state.counters.nextChemicalParticleId, 1, 1, Number.MAX_SAFE_INTEGER)),
    maxId(state.chemicalParticles) + 1
  );
  state.counters.nextFoodCloudId = Math.max(
    Math.floor(finiteNumber(state.counters.nextFoodCloudId, 1, 1, Number.MAX_SAFE_INTEGER)),
    maxId(state.foodClouds) + 1
  );
  state.counters.nextUpgradeParticleId = Math.max(
    Math.floor(finiteNumber(state.counters.nextUpgradeParticleId, 1, 1, Number.MAX_SAFE_INTEGER)),
    maxId(state.upgradeParticles) + 1
  );
  state.counters.nextProtocellLineageId = Math.max(
    Math.floor(finiteNumber(state.counters.nextProtocellLineageId, 1, 1, Number.MAX_SAFE_INTEGER)),
    state.protocells.reduce((max, cell) => Math.max(max, cell.lineageId), 0) + 1
  );
  state.counters.nextSpeciesIndex = Math.floor(finiteNumber(state.counters.nextSpeciesIndex, 1, 1, Number.MAX_SAFE_INTEGER));
  state.counters.nextHistoryEventId = Math.max(
    Math.floor(finiteNumber(state.counters.nextHistoryEventId, 1, 1, Number.MAX_SAFE_INTEGER)),
    state.historyEvents.length + 1,
    highestLoadedHistoryEventId + 1,
    maxHistoryEventSequence(state.historyEvents) + 1
  );
}

function maxHistoryEventSequence(events: TankHistoryEvent[]): number {
  let maximum = 0;
  for (const event of events) {
    const match = /^event_(\d+)$/.exec(event.id);
    if (!match) continue;
    const sequence = Number(match[1]);
    if (Number.isSafeInteger(sequence) && sequence > maximum) maximum = sequence;
  }
  return maximum;
}

function normalizeVent(input: unknown, fallback: Vent): Vent {
  const raw = isRecord(input) ? input : {};
  return {
    id: Math.floor(finiteNumber(raw.id, fallback.id, 1, Number.MAX_SAFE_INTEGER)),
    x: finiteNumber(raw.x, fallback.x, -10000, 20000),
    y: finiteNumber(raw.y, fallback.y, -10000, 20000),
    radius: finiteNumber(raw.radius, fallback.radius, 0, 5000),
    activity: finiteNumber(raw.activity, fallback.activity, 0, 10),
    targetActivity: finiteNumber(raw.targetActivity, fallback.targetActivity, 0, 10),
    pulseTimer: finiteNumber(raw.pulseTimer, fallback.pulseTimer, 0, 10000),
    pulseStrength: finiteNumber(raw.pulseStrength, fallback.pulseStrength, 0, 10),
    phase: finiteNumber(raw.phase, fallback.phase, -100000, 100000),
    direction: finiteNumber(raw.direction, fallback.direction, -Math.PI * 2, Math.PI * 2),
    spread: finiteNumber(raw.spread, fallback.spread, 0, 10),
    jet: finiteNumber(raw.jet, fallback.jet, 0, 10)
  };
}

function normalizeFlowField(input: unknown, settings: AbiogenesisSettings): FlowField {
  const width = settings.flowFieldWidth;
  const height = settings.flowFieldHeight;
  const length = width * height;
  const raw = isRecord(input) ? input : {};
  return {
    width,
    height,
    vx: normalizeNumberArray(raw.vx, length),
    vy: normalizeNumberArray(raw.vy, length)
  };
}

function normalizeChemicalHaze(input: unknown, settings: AbiogenesisSettings): ChemicalHazeField {
  const width = settings.flowFieldWidth;
  const height = settings.flowFieldHeight;
  return {
    width,
    height,
    energy: normalizeNumberArray(isRecord(input) ? input.energy : undefined, width * height)
  };
}

function normalizeChemicalParticle(input: unknown): ChemicalParticle | null {
  if (!isRecord(input)) return null;
  const kind = input.kind === "dense" ? "dense" : "floaty";
  return {
    id: Math.floor(finiteNumber(input.id, 0, 0, Number.MAX_SAFE_INTEGER)),
    x: finiteNumber(input.x, 0, -10000, 20000),
    y: finiteNumber(input.y, 0, -10000, 20000),
    vx: finiteNumber(input.vx, 0, -100, 100),
    vy: finiteNumber(input.vy, 0, -100, 100),
    age: finiteNumber(input.age, 0, 0, Number.MAX_SAFE_INTEGER),
    energy: finiteNumber(input.energy, 1, 0, 100000),
    size: finiteNumber(input.size, 1, 0, 1000),
    kind,
    buoyancy: finiteNumber(input.buoyancy, kind === "dense" ? 0.1 : 0.8, 0, 1),
    settlingSpeed: finiteNumber(input.settlingSpeed, kind === "dense" ? 0.12 : 0.01, 0, 10),
    flowCoupling: finiteNumber(input.flowCoupling, kind === "dense" ? 0.45 : 1, 0, 10),
    settled: Boolean(input.settled)
  };
}

function normalizeFoodCloud(input: unknown): FoodCloud | null {
  if (!isRecord(input)) return null;
  const kind: FoodCloudKind =
    input.kind === "sedimentCloud" || input.kind === "mixedCloud" || input.kind === "bloomCloud"
      ? input.kind
      : "plumeCloud";
  const cloud: FoodCloud = {
    id: Math.floor(finiteNumber(input.id, 0, 0, Number.MAX_SAFE_INTEGER)),
    x: finiteNumber(input.x, 0, -10000, 20000),
    y: finiteNumber(input.y, 0, -10000, 20000),
    vx: finiteNumber(input.vx, 0, -100, 100),
    vy: finiteNumber(input.vy, 0, -100, 100),
    radius: finiteNumber(input.radius, 12, 1, 1000),
    energy: finiteNumber(input.energy, 1, 0, 1_000_000),
    density: finiteNumber(input.density, 0, 0, 1_000_000),
    age: finiteNumber(input.age, 0, 0, Number.MAX_SAFE_INTEGER),
    kind
  };
  updateFoodCloudDensity(cloud);
  return cloud;
}

function normalizeFoodEmitter(input: unknown): FoodEmitter | null {
  if (!isRecord(input) || typeof input.id !== "string") return null;
  const kind = isFoodEmitterKind(input.kind) ? input.kind : "diffuseSeep";
  return {
    id: input.id,
    kind,
    x: finiteNumber(input.x, 0, -10000, 20000),
    y: finiteNumber(input.y, 0, -10000, 20000),
    parentVentId: typeof input.parentVentId === "string" ? input.parentVentId : undefined,
    output: finiteNumber(input.output, 0, 0, 100),
    flowStrength: finiteNumber(input.flowStrength, 0, 0, 100),
    direction: finiteNumber(input.direction, -Math.PI / 2, -Math.PI * 2, Math.PI * 2),
    spread: finiteNumber(input.spread, 16, 0, 10000),
    denseFraction: finiteNumber(input.denseFraction, 0.25, 0, 1),
    floatyFraction: finiteNumber(input.floatyFraction, 0.75, 0, 1),
    activity: finiteNumber(input.activity, 0.3, 0, 10),
    pulseCoupling: finiteNumber(input.pulseCoupling, 0.2, 0, 10)
  };
}

function normalizeBottomSeep(input: unknown): BottomSeepEmitter | null {
  if (!isRecord(input) || typeof input.id !== "string") return null;
  return {
    id: input.id,
    kind: isBottomSeepKind(input.kind) ? input.kind : "microSeep",
    x: finiteNumber(input.x, 0, -10000, 20000),
    y: finiteNumber(input.y, 0, -10000, 20000),
    x2: optionalFiniteNumber(input.x2),
    y2: optionalFiniteNumber(input.y2),
    output: finiteNumber(input.output, 0, 0, 100),
    spread: finiteNumber(input.spread, 16, 0, 10000),
    flowStrength: finiteNumber(input.flowStrength, 0, 0, 100),
    denseFraction: finiteNumber(input.denseFraction, 0.5, 0, 1),
    floatyFraction: finiteNumber(input.floatyFraction, 0.25, 0, 1),
    hazeFraction: finiteNumber(input.hazeFraction, 0.25, 0, 1),
    activity: finiteNumber(input.activity, 0.3, 0, 10),
    pulsePhase: finiteNumber(input.pulsePhase, 0, -100000, 100000)
  };
}

function normalizeHabitatZone(input: unknown): HabitatZone | null {
  if (!isRecord(input) || typeof input.id !== "string" || !isHabitatZoneKind(input.kind)) return null;
  return {
    id: input.id,
    kind: input.kind,
    x: finiteNumber(input.x, 0.5, -10, 10),
    y: finiteNumber(input.y, 0.5, -10, 10),
    radius: finiteNumber(input.radius, 0.1, 0, 10),
    flowMultiplier: optionalFiniteNumber(input.flowMultiplier),
    foodRetention: optionalFiniteNumber(input.foodRetention),
    depositBias: optionalFiniteNumber(input.depositBias),
    turbulence: optionalFiniteNumber(input.turbulence),
    stress: optionalFiniteNumber(input.stress),
    swirlStrength: optionalFiniteNumber(input.swirlStrength),
    channelDirection: optionalFiniteNumber(input.channelDirection),
    channelStrength: optionalFiniteNumber(input.channelStrength)
  };
}

function normalizeProtocell(input: unknown, settings: AbiogenesisSettings): Protocell | null {
  if (!isRecord(input)) return null;
  const baseSize = finiteNumber(input.baseSize, FOUNDER_SIZE, MIN_PROTOCELL_SIZE, MAX_PROTOCELL_SIZE);
  const membrane = normalizeMembrane(input.membrane);
  const loadedOrientation = optionalFiniteNumber(input.orientation);
  const loadedHeading = isRecord(input.features) && isRecord(input.features.movement)
    ? optionalFiniteNumber(input.features.movement.headingOffset)
    : undefined;
  const orientation = loadedOrientation ?? loadedHeading ?? random() * Math.PI * 2;
  const morphology = isRecord(input.morphology)
    ? normalizeMorphology({ ...computeMorphology(membrane, baseSize), ...input.morphology }, membrane, baseSize)
    : computeMorphology(membrane, baseSize);
  const cell: Protocell = {
    id: Math.floor(finiteNumber(input.id, 0, 0, Number.MAX_SAFE_INTEGER)),
    x: finiteNumber(input.x, 0, -10000, settings.worldWidth + 10000),
    y: finiteNumber(input.y, 0, -10000, settings.worldHeight + 10000),
    vx: finiteNumber(input.vx, 0, -100, 100),
    vy: finiteNumber(input.vy, 0, -100, 100),
    orientation: wrapAngle(finiteNumber(orientation, 0, -Math.PI * 8, Math.PI * 8)),
    angularVelocity: finiteNumber(input.angularVelocity, 0, -1, 1),
    size: finiteNumber(input.size, baseSize, MIN_PROTOCELL_SIZE, MAX_PROTOCELL_SIZE * 2),
    baseSize,
    buoyancy: finiteNumber(input.buoyancy, 0.5, 0, 1),
    energy: finiteNumber(input.energy, settings.startingProtocellEnergy, 0, 1_000_000),
    maxEnergy: finiteNumber(input.maxEnergy, settings.maxProtocellEnergy, 1, 1_000_000),
    energyUnitsConsumed: finiteNumber(input.energyUnitsConsumed, 0, 0, Number.MAX_SAFE_INTEGER),
    foodCount: finiteNumber(input.foodCount, 0, 0, Number.MAX_SAFE_INTEGER),
    foodEatenSinceDivision: finiteNumber(input.foodEatenSinceDivision, finiteNumber(input.foodCount, 0, 0, Number.MAX_SAFE_INTEGER), 0, Number.MAX_SAFE_INTEGER),
    generation: Math.floor(finiteNumber(input.generation, 0, 0, Number.MAX_SAFE_INTEGER)),
    lineageId: Math.floor(finiteNumber(input.lineageId, 1, 1, Number.MAX_SAFE_INTEGER)),
    speciesId: typeof input.speciesId === "string" ? input.speciesId : "species_0",
    colorGenome: normalizeColorGenome(input.colorGenome, input.lineageId),
    parasiteLevel: Math.floor(finiteNumber(input.parasiteLevel, 0, 0, settings.maxParasiteLevel)),
    parasiteResistance: Math.floor(finiteNumber(input.parasiteResistance, 0, 0, settings.maxParasiteResistance)),
    membrane,
    morphology,
    features: normalizeCellFeatures(input.features, settings)
  };
  // WP-46: symbionts persist.
  if (Array.isArray(input.symbionts)) {
    cell.symbionts = input.symbionts.filter(isRecord).slice(0, 3).map((symbiont) => ({
      pathway: Math.floor(finiteNumber(symbiont.pathway, 0, 0, 4)),
      efficiency: finiteNumber(symbiont.efficiency, 0, 0, 1),
      lineageId: Math.floor(finiteNumber(symbiont.lineageId, 0, 0, Number.MAX_SAFE_INTEGER)),
      acquiredAt: finiteNumber(symbiont.acquiredAt, 0, 0, Number.MAX_SAFE_INTEGER)
    }));
  }
  // WP-45: colony membership persists.
  if (typeof input.colonyId === "number" && Number.isFinite(input.colonyId)) cell.colonyId = Math.floor(input.colonyId);
  // WP-41: controller state persists so a resumed world continues exactly.
  if (Array.isArray(input.ctl)) cell.ctl = input.ctl.map((value) => finiteNumber(value, 0, -1, 1));
  restoreHeritableTraits(cell, input, settings);
  if (typeof input.carbon === "number" && Number.isFinite(input.carbon)) cell.carbon = Math.max(0, input.carbon);
  ensureEnergyFields(cell, settings);
  updateVisualGrowthSize(cell, settings);
  return shapeProtocell(cell);
}

const INNOVATION_KINDS: CellFeatureKind[] = ["carnivorous", "parasitism", "rhythmicBeating", "movement", "holdfast", "burrower", "chemolith", "photo", "osmotroph"];

/**
 * The first ability a daughter gained (or else lost) relative to its parent. A
 * weak new pathway counts once it is established (0.25), which may be many
 * generations after its jump; carnivory counts when engulfing crosses the
 * predator threshold. With no such change, the daughter's jump (if any) is
 * reported, so an extra flagellum still shifts the lineage colour as it did in
 * the original.
 */
function featureInnovation(parent: Protocell, daughter: Protocell, jump: FeatureJumpResult | null): FeatureJumpResult | null {
  const before = featureKinds(parent);
  const after = featureKinds(daughter);
  for (const kind of INNOVATION_KINDS) if (after.has(kind) && !before.has(kind)) return { feature: kind, gained: true };
  for (const kind of INNOVATION_KINDS) if (before.has(kind) && !after.has(kind)) return { feature: kind, gained: false };
  return jump;
}

/** WP-48: restore a saved milestone log, or start a fresh one. */
function normalizeMilestoneLog(input: unknown): MilestoneLog {
  const fresh = createMilestoneLog();
  if (!isRecord(input)) return fresh;
  const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.map((item) => finiteNumber(item, 0, 0, Number.MAX_SAFE_INTEGER)) : []);
  const record = (value: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (isRecord(value)) for (const [key, item] of Object.entries(value)) out[key] = finiteNumber(item, 0, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    return out;
  };
  const series = isRecord(input.series) ? input.series : {};
  return {
    reached: record(input.reached),
    log: Array.isArray(input.log)
      ? input.log.filter(isRecord).map((item) => ({
          id: String(item.id ?? ""),
          tick: finiteNumber(item.tick, 0, 0, Number.MAX_SAFE_INTEGER),
          title: String(item.title ?? ""),
          detail: String(item.detail ?? ""),
          when: String(item.when ?? "")
        }))
      : [],
    series: { population: numbers(series.population), predators: numbers(series.predators), species: numbers(series.species) },
    lastSampleTick: finiteNumber(input.lastSampleTick, -1, -1, Number.MAX_SAFE_INTEGER),
    cooldowns: record(input.cooldowns)
  };
}

/** WP-45: colonies stop growing past this many members (new daughters bud off). */
const MAX_COLONY_SIZE = 32;

const DEFAULT_ENZYME_TEMPS = [0.5, 0.5, 0.5, 0.5, 0.5];

/** WP-56: render event types in snapshot.events ([type, x, y, value] records). */
export const SIM_EVENT = {
  division: 1,
  predation: 2,
  lysis: 3,
  speciation: 4,
  milestone: 5,
  volcanic: 6,
  origin: 7,
  /** Evolution v4: a virus-infected cell bursts (value = cell size). */
  virusBurst: 8,
  /** Evolution v4: a plasmid crosses to a touching cell (x, y = donor; value = (dx + 128) x 256 + (dy + 128) to the recipient). */
  plasmidTransfer: 9
} as const;
const MAX_PENDING_EVENTS = 2048;

/** Structural biomass of a cell body, in energy units (released as detritus when it dies). */
function bodyBiomass(cell: Protocell): number {
  return 0.8 * cell.baseSize * cell.baseSize;
}

/** Shared limits for genome expression (the sim's size and membrane bounds). */
const GENOME_LIMITS: HeredityLimits = {
  founderSize: FOUNDER_SIZE,
  minSize: MIN_PROTOCELL_SIZE,
  maxSize: MAX_PROTOCELL_SIZE,
  membranePoints: MEMBRANE_POINT_COUNT
};

/**
 * Heritable traits of a loaded cell. A v3 save stores them on the cell. A save
 * from the gene-list period (WP-40 to v3) stores a genome: it is read once, so
 * the cell keeps exactly the traits it had. Older saves get founder defaults for
 * what they lack. Derived fields are then recomputed.
 */
function restoreHeritableTraits(cell: Protocell, input: Record<string, unknown>, settings: AbiogenesisSettings): void {
  const numbers = (value: unknown, length: number, fallback: number[], min: number, max: number): number[] | null =>
    Array.isArray(value) && value.length === length ? value.map((item, index) => finiteNumber(item, fallback[index], min, max)) : null;
  const legacy = Array.isArray(input.pathways) ? undefined : normalizeGenome(input.genome);
  if (legacy) {
    const expressed = expressGenome(legacy, settings, GENOME_LIMITS, cell.features.movement);
    cell.pathways = expressed.enzymes.slice();
    cell.enzymeTemp = expressed.enzymeTemp.slice();
    cell.detox = Math.max(0, expressed.oxygenTolerance - 0.15);
    cell.mutator = expressed.mutator;
    cell.predatorCost = cell.features.carnivorous?.costMultiplier ?? 1;
    cell.receptor = expressed.receptor;
    cell.parasiteKey = expressed.parasiteKey;
    cell.controller = expressed.controller ? expressed.controller.slice() : undefined;
    cell.adhesionKin = expressed.adhesionKin;
    cell.adhesionSurface = expressed.adhesionSurface;
    cell.burrow = expressed.burrow;
  } else {
    const savedEnzymes = numbers(input.enzymes, 5, [1, 0, 0, 0, 0], 0, 1);
    cell.pathways = numbers(input.pathways, 5, [1, 0, 0, 0, 0], 0, 1) ?? savedEnzymes ?? [1, 0, 0, 0, 0];
    cell.enzymeTemp = numbers(input.enzymeTemp, 5, [0.5, 0.5, 0.5, 0.5, 0.5], 0, 1) ?? [0.5, 0.5, 0.5, 0.5, 0.5];
    cell.detox = finiteNumber(input.detox, 0, 0, 1);
    cell.mutator = finiteNumber(input.mutator, 1, 0.2, 4);
    cell.predatorCost = finiteNumber(input.predatorCost, cell.features.carnivorous?.costMultiplier ?? 1, 0, 1);
    cell.receptor = Math.floor(finiteNumber(input.receptor, (Math.abs(cell.lineageId) * 2654435761) % 65536, 0, 65535));
    cell.parasiteKey = Math.floor(finiteNumber(input.parasiteKey, 0, 0, 65535));
    cell.controller = Array.isArray(input.controller) ? input.controller.map((value) => finiteNumber(value, 0, -4, 4)) : undefined;
    cell.adhesionKin = finiteNumber(input.adhesionKin, 0, 0, 1);
    cell.adhesionSurface = finiteNumber(input.adhesionSurface, 0, 0, 1);
    cell.burrow = finiteNumber(input.burrow, 0, 0, 1);
    // Evolution v4 (optional; older saves have none).
    const dormant = numbers(input.dormant, 5, [0, 0, 0, 0, 0], 0, 1);
    if (dormant && dormant.some((value) => value > 0)) {
      cell.dormant = dormant;
      cell.dormantTemp = numbers(input.dormantTemp, 5, [0.5, 0.5, 0.5, 0.5, 0.5], 0, 1) ?? [0.5, 0.5, 0.5, 0.5, 0.5];
    } else {
      cell.dormant = undefined;
      cell.dormantTemp = undefined;
    }
    cell.stepScale = input.stepScale === undefined ? undefined : finiteNumber(input.stepScale, 1, 0.25, 3);
    cell.switching = input.switching === undefined ? undefined : finiteNumber(input.switching, 0, 0, 1) || undefined;
    cell.expression = cell.switching ? numbers(input.expression, 5, [1, 1, 1, 1, 1], 0.1, 1) ?? undefined : undefined;
    cell.grazeRate = cell.switching ? finiteNumber(input.grazeRate, 0, 0, 10) : undefined;
    cell.grazeAccum = cell.switching ? finiteNumber(input.grazeAccum, 0, 0, 1000) : undefined;
    cell.virusTimer = input.virusTimer === undefined ? undefined : finiteNumber(input.virusTimer, 1, 0, 1_000_000);
    const plasmidPathway = input.plasmidPathway === undefined ? undefined : Math.floor(finiteNumber(input.plasmidPathway, -1, -1, 4));
    if (plasmidPathway !== undefined && plasmidPathway >= 0) {
      cell.plasmidPathway = plasmidPathway;
      cell.plasmidStrength = finiteNumber(input.plasmidStrength, 0, 0, 1);
      cell.plasmidTransfer = finiteNumber(input.plasmidTransfer, 0, 0, 1);
    } else {
      cell.plasmidPathway = cell.plasmidStrength = cell.plasmidTransfer = undefined;
    }
    cell.virusStrain = cell.virusTimer === undefined ? undefined : Math.floor(finiteNumber(input.virusStrain, 0, 0, Number.MAX_SAFE_INTEGER));
    cell.ancestors = Array.isArray(input.ancestors) && input.ancestors.length > 0
      ? input.ancestors.slice(0, FAMILY_DEPTH).map((id) => Math.floor(finiteNumber(id, 0, 0, Number.MAX_SAFE_INTEGER)))
      : undefined;
    // Before genomes, a carnivore's level lived only on features.carnivorous: carry it into engulfing.
    if (!Array.isArray(input.pathways) && cell.features.carnivorous && !savedEnzymes) {
      cell.pathways[ENZYME.engulf] = Math.min(1, (cell.features.carnivorous.level + 0.5) / Math.max(1, Math.floor(settings.maxPredatorLevel)));
    }
  }
  if (cell.controller && (!Array.isArray(cell.ctl) || cell.ctl.length !== CONTROLLER_STATE_SIZE)) cell.ctl = createControllerState();
  if (!cell.controller) cell.ctl = undefined;
  deriveTraits(cell, settings, GENOME_LIMITS);
}

function normalizeCellFeatures(input: unknown, settings: AbiogenesisSettings): Protocell["features"] {
  const raw = isRecord(input) ? input : {};
  const carnivorous = isRecord(raw.carnivorous) || raw.carnivorous === true
    ? normalizeCarnivorousTrait(
        isRecord(raw.carnivorous) ? raw.carnivorous : undefined,
        settings.predatorMinCostMultiplier,
        settings.maxPredatorLevel
      )
    : undefined;
  return {
    movement: isRecord(raw.movement) ? normalizeMovementTrait(raw.movement) : undefined,
    carnivorous,
    cellWall: !carnivorous && isRecord(raw.cellWall)
      ? {
          level: Math.max(1, Math.floor(finiteNumber(raw.cellWall.level, 1, 1, settings.maxCellWallLevel))),
          costMultiplier: finiteNumber(raw.cellWall.costMultiplier, 1, settings.armsRaceMinCostMultiplier, 1)
        }
      : undefined,
    lyticBreach: carnivorous && isRecord(raw.lyticBreach)
      ? {
          level: Math.max(1, Math.floor(finiteNumber(raw.lyticBreach.level, 1, 1, settings.maxLyticBreachLevel))),
          costMultiplier: finiteNumber(raw.lyticBreach.costMultiplier, 1, settings.armsRaceMinCostMultiplier, 1)
        }
      : undefined
  };
}

function normalizeMovementTrait(input: Record<string, unknown>): Protocell["features"]["movement"] {
  const flagella = Array.isArray(input.flagella) && input.flagella.length
    ? input.flagella.map((flagellum) => isRecord(flagellum)
      ? {
          angle: finiteNumber(flagellum.angle, 0, -Math.PI * 4, Math.PI * 4),
          force: finiteNumber(flagellum.force, 0.08, 0, 10)
        }
      : { angle: 0, force: 0.08 })
    : [{ angle: 0, force: 0.08 }];
  const hasRhythmicBeating =
    flagella.length > 1 &&
    (isRecord(input.rhythmicBeating) || input.rhythmicBeating === true || input.pulseMode === "pattern");
  const pulsePattern = Array.isArray(input.pulsePattern)
    ? input.pulsePattern.map((value) => Math.floor(finiteNumber(value, 0, 0, flagella.length - 1))).slice(0, 20)
    : flagella.map((_, index) => index).slice(0, 20);
  return {
    flagella,
    interval: finiteNumber(input.interval, 180, 1, 5000),
    cooldown: finiteNumber(input.cooldown, 60, 0, 5000),
    mutationRate: finiteNumber(input.mutationRate, 0.05, 0, 1),
    impulseFlash: finiteNumber(input.impulseFlash, 0, 0, 1),
    rhythmicBeating: hasRhythmicBeating ? { enabled: true } : undefined,
    pulseMode: hasRhythmicBeating ? "pattern" : "synchronous",
    pulsePattern: hasRhythmicBeating && pulsePattern.length > 0 ? pulsePattern : [0],
    patternIndex: Math.floor(finiteNumber(input.patternIndex, 0, 0, Math.max(0, pulsePattern.length - 1))),
    headingOffset: finiteNumber(input.headingOffset, 0, -Math.PI * 4, Math.PI * 4),
    headingDrift: finiteNumber(input.headingDrift, 0.02, 0, 0.5),
    pulseJitter: finiteNumber(input.pulseJitter, 0.08, 0, 1),
    tumbleChance: finiteNumber(input.tumbleChance, 0.02, 0, 1),
    tumbleStrength: finiteNumber(input.tumbleStrength, 0.8, 0, Math.PI * 2)
  };
}

function normalizeUpgradeParticle(input: unknown): AbiogenesisState["upgradeParticles"][number] | null {
  if (!isRecord(input) || !isUpgradeType(input.type)) return null;
  return {
    id: Math.floor(finiteNumber(input.id, 0, 0, Number.MAX_SAFE_INTEGER)),
    x: finiteNumber(input.x, 0, -10000, 20000),
    y: finiteNumber(input.y, 0, -10000, 20000),
    vx: finiteNumber(input.vx, 0, -100, 100),
    vy: finiteNumber(input.vy, 0, -100, 100),
    type: input.type,
    color: typeof input.color === "string" ? input.color : upgradeColor(input.type),
    radius: finiteNumber(input.radius, 6, 1, 1000),
    claimed: Boolean(input.claimed)
  };
}

function createEmptyStats(): AbiogenesisStats {
  return {
    protocellCount: 0,
    foodParticleCount: 0,
    floatyFoodCount: 0,
    denseFoodCount: 0,
    settledFoodCount: 0,
    visibleRenderedFoodParticles: 0,
    foodCloudCount: 0,
    totalFoodCloudEnergy: 0,
    foodCloudModeActive: false,
    foodEmitterCount: 0,
    bottomSeepCount: 0,
    chemicalHazeEnergy: 0,
    depositedFoodAmount: 0,
    upgradeParticleCount: 0,
    births: 0,
    deaths: 0,
    predationEvents: 0,
    evolutionaryJumpEvents: 0,
    featureGainEvents: 0,
    featureLossEvents: 0,
    movementCellCount: 0,
    movementCellPercent: 0,
    rhythmicMovementCellCount: 0,
    averageFlagellaCount: 0,
    averageMovementForce: 0,
    averageMovementInterval: 0,
    carnivorousCellCount: 0,
    carnivorousCellPercent: 0,
    parasiteCellCount: 0,
    parasiteCellPercent: 0,
    averageParasiteLevel: 0,
    parasiteResistantCellCount: 0,
    averageParasiteResistance: 0,
    averageBuoyancy: 0,
    minBuoyancy: 0,
    maxBuoyancy: 0,
    averageVentActivity: 0,
    averageEnergy: 0,
    averageFoodEatenSinceDivision: 0,
    starvingCellCount: 0,
    averagePredatorEnergy: 0,
    averageMovementEnergyCost: 0,
    activeSpeciesCount: 0,
    extinctSpeciesCount: 0,
    dominantSpeciesId: undefined,
    dominantSpeciesName: "none",
    habitatZoneCount: 0
  };
}

function createDefaultVents(settings: AbiogenesisSettings): Vent[] {
  if (usesImageMappedEnvironment(settings)) {
    const fit = imageBackgroundFit(settings);
    return activeVentSpecs(settings).map((vent, index) => {
      const mouth = imageVentMouthPoint(vent, fit);
      return {
        id: index + 1,
        x: mouth.x,
        y: mouth.y,
        radius: vent.radius * fit.width,
        activity: vent.activity,
        targetActivity: vent.activity,
        pulseTimer: 0,
        pulseStrength: 0,
        phase: index * 1.73,
        direction: vent.direction,
        spread: vent.spread,
        jet: vent.jet
      };
    });
  }

  return activeVentSpecs(settings).map((vent, index) => ({
    id: index + 1,
    x: vent.x * settings.worldWidth,
    y: geometryVentMouthY(settings.environmentVariant, vent, settings.worldWidth, settings.worldHeight),
    radius: vent.radius * settings.worldWidth,
    activity: vent.activity,
    targetActivity: vent.activity,
    pulseTimer: 0,
    pulseStrength: 0,
    phase: index * 1.73,
    direction: vent.direction,
    spread: vent.spread,
    jet: vent.jet
  }));
}

function createDefaultFoodEmitters(settings: AbiogenesisSettings, vents: Vent[]): FoodEmitter[] {
  const emitters: FoodEmitter[] = [];
  const ventSpecs = activeVentSpecs(settings);

  if (usesImageMappedEnvironment(settings)) {
    const fit = imageBackgroundFit(settings);
    for (const [index, vent] of vents.entries()) {
      const visual = ventSpecs[index];
      if (!visual) continue;
      const parentVentId = `vent_${vent.id}`;
      for (let pore = 0; pore < visual.openings; pore += 1) {
        const offset = (pore - (visual.openings - 1) / 2) * visual.radius * fit.width * 0.62;
        emitters.push({
          id: `image_vent_${vent.id}_pore_${pore + 1}`,
          kind: "sidePore",
          x: vent.x + offset,
          y: vent.y + 3,
          parentVentId,
          output: 0.02 + visual.jet * 0.008,
          flowStrength: 0.018 + visual.jet * 0.008,
          direction: -Math.PI / 2 + visual.direction * 0.35 + (pore - (visual.openings - 1) / 2) * 0.06,
          spread: fit.width * (0.002 + visual.radius * 0.05),
          denseFraction: 0.2,
          floatyFraction: 0.8,
          activity: 0.28 + visual.activity * 0.08,
          pulseCoupling: 0.26
        });
      }
    }

    for (const spec of activeEmitterSpecs(settings)) {
      const point = imagePointToWorld(spec.x, spec.y ?? 0.84, fit);
      emitters.push({
        id: spec.id,
        kind: spec.kind,
        x: point.x,
        y: point.y,
        parentVentId: spec.parentVentIndex ? `vent_${spec.parentVentIndex}` : undefined,
        output: spec.output,
        flowStrength: spec.flowStrength,
        direction: spec.direction,
        spread: spec.spread,
        denseFraction: spec.denseFraction,
        floatyFraction: 1 - spec.denseFraction,
        activity: spec.activity,
        pulseCoupling: spec.pulseCoupling
      });
    }

    return emitters;
  }

  for (const [index, vent] of vents.entries()) {
    const visual = ventSpecs[index];
    const parentVentId = `vent_${vent.id}`;
    const baseY = geometryVentBaseY(settings.environmentVariant, visual, settings.worldWidth, settings.worldHeight);
    const largeVent = visual.height >= 0.15 || visual.jet > 0.9;
    const basePoreCount = largeVent ? (visual.jet > 1 ? 8 : 6) : visual.height > 0.115 ? 4 : 3;
    const poreCount = Math.ceil(basePoreCount * 2.5);

    for (let pore = 0; pore < poreCount; pore += 1) {
      const side = (pore + Math.floor(pore / 3) + (index % 2)) % 2 === 0 ? -1 : 1;
      const t = (pore + 0.65) / (poreCount + 0.35);
      const stagger = Math.sin((pore + 1) * 2.17 + index * 0.8) * 0.018;
      const topToBase = clamp(0.16 + t * 0.74 + stagger, 0.14, 0.9);
      const inset = 0.46 + ((pore + index) % 5) * 0.045;
      const surface = geometryChimneyPoint(settings.environmentVariant, visual, settings.worldWidth, settings.worldHeight, side, topToBase, inset);
      const outputScale = 0.22 + ((pore + index) % 4) * 0.018;
      emitters.push({
        id: `vent_${vent.id}_side_pore_${pore + 1}`,
        kind: "sidePore",
        x: surface.x,
        y: surface.y,
        parentVentId,
        output: (0.035 + visual.jet * 0.014 + (pore % 3) * 0.006) * outputScale,
        flowStrength: 0.032 + visual.jet * 0.018 + (pore % 2) * 0.006,
        direction: -Math.PI / 2 + side * (0.34 + (pore % 3) * 0.08) + visual.direction * 0.2,
        spread: settings.worldWidth * (0.0038 + visual.radius * 0.085),
        denseFraction: 0.2,
        floatyFraction: 0.8,
        activity: 0.34 + visual.activity * 0.12 + (pore % 2) * 0.025,
        pulseCoupling: largeVent ? 0.42 : 0.28
      });
    }

    const crackSide = index % 2 === 0 ? -1 : 1;
    const crack = geometryChimneyPoint(settings.environmentVariant, visual, settings.worldWidth, settings.worldHeight, crackSide, 0.95, 0.88);
    emitters.push({
      id: `vent_${vent.id}_base_crack`,
      kind: "baseCrack",
      x: crack.x,
      y: baseY - 3,
      parentVentId,
      output: 0.16 + visual.activity * 0.07 + (largeVent ? 0.1 : 0),
      flowStrength: 0.06 + visual.jet * 0.025,
      direction: -Math.PI / 2 + visual.direction * 0.6 + crackSide * 0.22,
      spread: settings.worldWidth * (0.018 + visual.radius * 0.5),
      denseFraction: largeVent ? 0.68 : 0.74,
      floatyFraction: largeVent ? 0.32 : 0.26,
      activity: 0.48 + visual.activity * 0.12,
      pulseCoupling: 0.36 + visual.pulseStrength * 0.12
    });
  }

  for (const spec of activeEmitterSpecs(settings)) {
    const x = spec.x * settings.worldWidth;
    const surfaceY = substrateSurfaceY(x, settings.worldWidth, settings.worldHeight, settings);
    const y =
      spec.y !== undefined
        ? spec.y * settings.worldHeight
        : spec.kind === "microStack"
          ? surfaceY - settings.worldHeight * 0.032
          : surfaceY - 5;
    emitters.push({
      id: spec.id,
      kind: spec.kind,
      x,
      y,
      parentVentId: spec.parentVentIndex ? `vent_${spec.parentVentIndex}` : undefined,
      output: spec.output,
      flowStrength: spec.flowStrength,
      direction: spec.direction,
      spread: spec.spread,
      denseFraction: spec.denseFraction,
      floatyFraction: 1 - spec.denseFraction,
      activity: spec.activity,
      pulseCoupling: spec.pulseCoupling
    });
  }

  return emitters;
}

function createDefaultBottomSeeps(settings: AbiogenesisSettings): BottomSeepEmitter[] {
  if (usesImageMappedEnvironment(settings)) {
    const fit = imageBackgroundFit(settings);
    return activeBottomSeepSpecs(settings).map((spec) => {
      const p1 = imagePointToWorld(spec.x, spec.y ?? 0.88, fit);
      const p2 = spec.x2 !== undefined ? imagePointToWorld(spec.x2, spec.y2 ?? spec.y ?? 0.88, fit) : undefined;
      return {
        id: spec.id,
        kind: spec.kind,
        x: p1.x,
        y: p1.y,
        x2: p2?.x,
        y2: p2?.y,
        output: spec.output,
        spread: spec.spread,
        flowStrength: spec.flowStrength,
        denseFraction: spec.denseFraction,
        floatyFraction: spec.floatyFraction,
        hazeFraction: spec.hazeFraction,
        activity: spec.activity,
        pulsePhase: spec.pulsePhase
      };
    });
  }

  return activeBottomSeepSpecs(settings).map((spec) => {
    const x = spec.x * settings.worldWidth;
    const x2 = spec.x2 !== undefined ? spec.x2 * settings.worldWidth : undefined;
    const y = spec.y !== undefined ? spec.y * settings.worldHeight : substrateSurfaceY(x, settings.worldWidth, settings.worldHeight, settings) - 2;
    const y2 =
      spec.y2 !== undefined
        ? spec.y2 * settings.worldHeight
        : x2 !== undefined
          ? substrateSurfaceY(x2, settings.worldWidth, settings.worldHeight, settings) - 2
          : undefined;
    return {
      id: spec.id,
      kind: spec.kind,
      x,
      y,
      x2,
      y2,
      output: spec.output,
      spread: spec.spread,
      flowStrength: spec.flowStrength,
      denseFraction: spec.denseFraction,
      floatyFraction: spec.floatyFraction,
      hazeFraction: spec.hazeFraction,
      activity: spec.activity,
      pulsePhase: spec.pulsePhase
    };
  });
}

function createFlowField(settings: AbiogenesisSettings): FlowField {
  const length = settings.flowFieldWidth * settings.flowFieldHeight;
  return {
    width: settings.flowFieldWidth,
    height: settings.flowFieldHeight,
    vx: Array.from({ length }, () => 0),
    vy: Array.from({ length }, () => 0)
  };
}

function createChemicalHazeField(settings: AbiogenesisSettings): ChemicalHazeField {
  const length = settings.flowFieldWidth * settings.flowFieldHeight;
  return {
    width: settings.flowFieldWidth,
    height: settings.flowFieldHeight,
    energy: Array.from({ length }, () => 0)
  };
}

function imageBackgroundFit(settings: AbiogenesisSettings): { x: number; y: number; width: number; height: number } {
  const scale = clamp(settings.backgroundImageScale || 1, 0.65, 1.65);
  const environment = imageEnvironmentFor(settings);
  const imageRatio = environment.backgroundImageAspectRatio;
  const fitMode = environment.backgroundImageFitMode ?? "contain";
  const canvasRatio = settings.worldWidth / Math.max(1, settings.worldHeight);
  let width = settings.worldWidth;
  let height = settings.worldHeight;

  if (fitMode === "cover" ? canvasRatio <= imageRatio : canvasRatio > imageRatio) {
    height = settings.worldHeight * scale;
    width = height * imageRatio;
  } else {
    width = settings.worldWidth * scale;
    height = width / imageRatio;
  }

  const verticalAlignment = environment.backgroundImageVerticalAlign ?? "center";
  const verticalOffset =
    verticalAlignment === "top"
      ? 0
      : verticalAlignment === "bottom"
        ? settings.worldHeight - height
        : (settings.worldHeight - height) * 0.5;

  return {
    x: (settings.worldWidth - width) * 0.5,
    y: verticalOffset,
    width,
    height
  };
}

function imagePointToWorld(x: number, y: number, fit: { x: number; y: number; width: number; height: number }): { x: number; y: number } {
  return {
    x: fit.x + x * fit.width,
    y: fit.y + y * fit.height
  };
}

function imageVentMouthPoint(vent: VentSpec, fit: { x: number; y: number; width: number; height: number }): { x: number; y: number } {
  return imagePointToWorld(vent.x, vent.baseY - vent.height, fit);
}

function createDepositCells(): DepositCell[] {
  return Array.from({ length: DEPOSIT_CELL_COUNT }, () => ({ amount: 0 }));
}

function createDefaultHabitatZones(settings: AbiogenesisSettings): HabitatZone[] {
  if (usesImageMappedEnvironment(settings)) {
    const fit = imageBackgroundFit(settings);
    const radiusScale = Math.min(fit.width, fit.height) / Math.max(1, Math.min(settings.worldWidth, settings.worldHeight));
    return activeHabitatZones(settings).map((zone) => {
      const point = imagePointToWorld(zone.x, zone.y, fit);
      return {
        ...zone,
        x: point.x / Math.max(1, settings.worldWidth),
        y: point.y / Math.max(1, settings.worldHeight),
        radius: zone.radius * radiusScale
      };
    });
  }

  return activeHabitatZones(settings).map((zone) => ({ ...zone }));
}

function createFounderCell(
  state: AbiogenesisState,
  settings: AbiogenesisSettings,
  x: number,
  y: number
): Protocell {
  const membrane = createFounderMembrane();
  const baseSize = FOUNDER_SIZE;
  const cell: Protocell = {
    id: state.counters.nextProtocellId++,
    x,
    y,
    vx: randomBetween(-0.05, 0.05),
    vy: randomBetween(-0.05, 0.05),
    orientation: random() * Math.PI * 2,
    angularVelocity: 0,
    size: baseSize,
    baseSize,
    buoyancy: 0.5,
    energy: settings.startingProtocellEnergy,
    maxEnergy: settings.maxProtocellEnergy,
    energyUnitsConsumed: 0,
    foodCount: 0,
    foodEatenSinceDivision: 0,
    generation: 0,
    lineageId: state.counters.nextProtocellLineageId++,
    speciesId: "species_0",
    colorGenome: createFounderColorGenome(),
    parasiteLevel: 0,
    parasiteResistance: 0,
    membrane,
    morphology: computeMorphology(membrane, baseSize),
    features: {}
  };
  founderTraits(cell, random, typeof settings.producerFirst === "number" && settings.producerFirst > 0);
  deriveTraits(cell, settings, GENOME_LIMITS);
  assignFounderSpecies(cell, state, settings);
  return shapeProtocell(cell);
}

function createFounderColorGenome(): ColorGenome {
  return { ...FOUNDER_COLOR_GENOME };
}

function mutateColorGenome(parent: ColorGenome | undefined, shiftMultiplier = 1, forceMutation = false): ColorGenome {
  const base = normalizeColorGenome(parent);
  const r = mutateColorChannel(base.r, shiftMultiplier);
  const g = mutateColorChannel(base.g, shiftMultiplier);
  const b = mutateColorChannel(base.b, shiftMultiplier);
  let next = { r: r.value, g: g.value, b: b.value };

  if (forceMutation && !r.changed && !g.changed && !b.changed) {
    const channel = Math.floor(random() * 3);
    const forced = mutateColorChannel(channel === 0 ? base.r : channel === 1 ? base.g : base.b, shiftMultiplier, true);
    next = {
      r: channel === 0 ? forced.value : next.r,
      g: channel === 1 ? forced.value : next.g,
      b: channel === 2 ? forced.value : next.b
    };
  }

  return next;
}

function isCanonicalColorGenome(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 3) return false;
  for (const channel of ["r", "g", "b"] as const) {
    const component = value[channel];
    if (
      typeof component !== "number" ||
      !Number.isInteger(component) ||
      Object.is(component, -0) ||
      component < MIN_COLOR_CHANNEL ||
      component > MAX_COLOR_CHANNEL
    ) {
      return false;
    }
  }
  return true;
}

function normalizeColorGenome(input: unknown, lineageSeed?: unknown): ColorGenome {
  if (isRecord(input)) {
    const hasRgb =
      Number.isFinite(Number(input.r)) ||
      Number.isFinite(Number(input.g)) ||
      Number.isFinite(Number(input.b));
    if (hasRgb) {
      return {
        r: Math.round(finiteNumber(input.r, FOUNDER_COLOR_GENOME.r, MIN_COLOR_CHANNEL, MAX_COLOR_CHANNEL)),
        g: Math.round(finiteNumber(input.g, FOUNDER_COLOR_GENOME.g, MIN_COLOR_CHANNEL, MAX_COLOR_CHANNEL)),
        b: Math.round(finiteNumber(input.b, FOUNDER_COLOR_GENOME.b, MIN_COLOR_CHANNEL, MAX_COLOR_CHANNEL))
      };
    }

    const hasLegacyHsl =
      Number.isFinite(Number(input.hue)) ||
      Number.isFinite(Number(input.saturation)) ||
      Number.isFinite(Number(input.lightness));
    if (hasLegacyHsl) {
      const hue = optionalFiniteNumber(input.hue) ?? seededHue(lineageSeed);
      return hslToRgb(
        finiteNumber(hue, 0, 0, 360),
        finiteNumber(input.saturation, 0.68, 0, 1),
        finiteNumber(input.lightness, 0.6, 0, 1)
      );
    }
  }

  return { ...FOUNDER_COLOR_GENOME };
}

function mutateColorChannel(value: number, shiftMultiplier = 1, forceMutation = false): { value: number; changed: boolean } {
  if (!forceMutation && random() >= COLOR_CHANNEL_MUTATION_CHANCE) {
    return {
      value: Math.round(clamp(value, MIN_COLOR_CHANNEL, MAX_COLOR_CHANNEL)),
      changed: false
    };
  }

  const magnitude = randomBetween(1, COLOR_CHANNEL_MUTATION_STEP) * Math.max(0.1, shiftMultiplier);
  let direction = random() < 0.5 ? -1 : 1;
  if (forceMutation && value >= MAX_COLOR_CHANNEL - 0.5) direction = -1;
  if (forceMutation && value <= MIN_COLOR_CHANNEL + 0.5) direction = 1;
  const next = Math.round(clamp(value + direction * magnitude, MIN_COLOR_CHANNEL, MAX_COLOR_CHANNEL));
  return {
    value: next,
    changed: next !== Math.round(value)
  };
}

function hslToRgb(hue: number, saturation: number, lightness: number): ColorGenome {
  const h = wrapAngleDegrees(hue) / 360;
  const s = clamp(saturation, 0, 1);
  const l = clamp(lightness, 0, 1);
  const hueToRgb = (p: number, q: number, t: number): number => {
    let nextT = t;
    if (nextT < 0) nextT += 1;
    if (nextT > 1) nextT -= 1;
    if (nextT < 1 / 6) return p + (q - p) * 6 * nextT;
    if (nextT < 1 / 2) return q;
    if (nextT < 2 / 3) return p + (q - p) * (2 / 3 - nextT) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: Math.round(clamp(hueToRgb(p, q, h + 1 / 3) * 255, MIN_COLOR_CHANNEL, MAX_COLOR_CHANNEL)),
    g: Math.round(clamp(hueToRgb(p, q, h) * 255, MIN_COLOR_CHANNEL, MAX_COLOR_CHANNEL)),
    b: Math.round(clamp(hueToRgb(p, q, h - 1 / 3) * 255, MIN_COLOR_CHANNEL, MAX_COLOR_CHANNEL))
  };
}

function seededHue(seed: unknown): number {
  const value = typeof seed === "number" && Number.isFinite(seed) ? seed : random() * 997;
  return wrapAngleDegrees((Math.sin(value * 12.9898) * 43758.5453) % 360);
}

function wrapAngleDegrees(degrees: number): number {
  const wrapped = degrees % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

function createFounderMembrane(): number[] {
  return Array.from({ length: MEMBRANE_POINT_COUNT }, () => 1);
}

function normalizeMembrane(input: unknown): number[] {
  if (!Array.isArray(input) || input.length === 0) return createFounderMembrane();

  const source = input.map((value) => finiteNumber(value, 1, 0.5, 1.6));
  if (source.length === MEMBRANE_POINT_COUNT) {
    return source.map((value) => clamp(value, 0.72, 1.32));
  }

  return Array.from({ length: MEMBRANE_POINT_COUNT }, (_, index) => {
    const sourcePosition = (index / MEMBRANE_POINT_COUNT) * source.length;
    const left = Math.floor(sourcePosition) % source.length;
    const right = (left + 1) % source.length;
    const t = sourcePosition - Math.floor(sourcePosition);
    return clamp(lerp(source[left], source[right], t), 0.72, 1.32);
  });
}

function normalizeMorphology(
  input: Partial<ProtocellMorphology> | undefined,
  membrane: number[],
  baseSize: number
): ProtocellMorphology {
  const computed = computeMorphology(membrane, baseSize);
  if (!input || !Number.isFinite(input.flowCoupling)) return computed;

  return {
    roughness: finiteNumber(input.roughness, computed.roughness, 0, 1),
    compactness: finiteNumber(input.compactness, computed.compactness, 0, 1),
    elongation: finiteNumber(input.elongation, computed.elongation, 0, 1),
    asymmetry: finiteNumber(input.asymmetry, computed.asymmetry, 0, 1),
    spikiness: finiteNumber(input.spikiness, computed.spikiness, 0, 1),
    surfaceArea: finiteNumber(input.surfaceArea, computed.surfaceArea, 0.6, 1.8),
    drag: finiteNumber(input.drag, computed.drag, 0.1, 1.2),
    stability: finiteNumber(input.stability, computed.stability, 0.05, 1.2),
    captureRadius: finiteNumber(input.captureRadius, computed.captureRadius, 0, baseSize * 4),
    sinkRate: finiteNumber(input.sinkRate, computed.sinkRate, 0, 0.3),
    flowCoupling: finiteNumber(input.flowCoupling, computed.flowCoupling, 0, 0.08),
    feedingEfficiency: finiteNumber(input.feedingEfficiency, computed.feedingEfficiency, 0.5, 1.7),
    divisionCostMultiplier: finiteNumber(input.divisionCostMultiplier, computed.divisionCostMultiplier, 0.8, 1.7),
    maintenanceMultiplier: finiteNumber(input.maintenanceMultiplier, computed.maintenanceMultiplier, 0.8, 1.7),
    swimmingEfficiency: finiteNumber(input.swimmingEfficiency, computed.swimmingEfficiency, 0.6, 1.4),
    turningEfficiency: finiteNumber(input.turningEfficiency, computed.turningEfficiency, 0.45, 1.35),
    contactFactor: finiteNumber(input.contactFactor, computed.contactFactor, 0.8, 1.6)
  };
}

function ensureEnergyFields(cell: Protocell, settings: AbiogenesisSettings): void {
  ensureBodyOrientation(cell);
  // WP-13/14: a genome that is already canonical normalizes to identical values,
  // so keep the object instead of allocating a copy per cell per tick. Genomes are
  // never mutated in place (mutateColorGenome returns a new object).
  if (!isCanonicalColorGenome(cell.colorGenome)) {
    cell.colorGenome = normalizeColorGenome(cell.colorGenome, cell.lineageId);
  }
  if (!Array.isArray(cell.membrane) || cell.membrane.length !== MEMBRANE_POINT_COUNT) {
    cell.membrane = normalizeMembrane(cell.membrane);
  }
  if (!cell.morphology || !Number.isFinite(cell.morphology.contactFactor)) {
    cell.morphology = normalizeMorphology(cell.morphology, cell.membrane, cell.baseSize);
  }
  cell.parasiteLevel = clamp(Math.floor(Number.isFinite(cell.parasiteLevel) ? cell.parasiteLevel : 0), 0, Math.max(0, Math.floor(settings.maxParasiteLevel)));
  cell.parasiteResistance = clamp(
    Math.floor(Number.isFinite(cell.parasiteResistance) ? cell.parasiteResistance : 0),
    0,
    Math.max(0, Math.floor(settings.maxParasiteResistance))
  );
  if (cell.features.carnivorous) cell.parasiteLevel = 0;
  cell.maxEnergy = effectiveMaxEnergyFor(cell, settings);

  if (!Number.isFinite(cell.energy)) {
    cell.energy = settings.startingProtocellEnergy;
  }
  cell.energy = clamp(cell.energy, 0, cell.maxEnergy);

  const progress = Number.isFinite(cell.foodEatenSinceDivision)
    ? cell.foodEatenSinceDivision
    : Number.isFinite(cell.foodCount)
      ? cell.foodCount
      : 0;
  cell.foodEatenSinceDivision = Math.max(0, progress);
  cell.foodCount = cell.foodEatenSinceDivision;
}

function armsRaceDivisionSurchargeFor(cell: Protocell, settings: AbiogenesisSettings): number {
  const wallLevel = Math.max(0, Math.floor(cell.features?.cellWall?.level ?? 0));
  const breachLevel = Math.max(0, Math.floor(cell.features?.lyticBreach?.level ?? 0));
  return (
    wallLevel * settings.cellWallDivisionCostPerLevel * armsRaceTraitCostMultiplier(cell.features?.cellWall, settings) +
    breachLevel * settings.lyticBreachDivisionCostPerLevel * armsRaceTraitCostMultiplier(cell.features?.lyticBreach, settings)
  );
}

function armsRaceMaintenanceCostFor(cell: Protocell, settings: AbiogenesisSettings): number {
  const wallLevel = Math.max(0, Math.floor(cell.features?.cellWall?.level ?? 0));
  const breachLevel = Math.max(0, Math.floor(cell.features?.lyticBreach?.level ?? 0));
  return (
    wallLevel * settings.cellWallMaintenanceCostPerLevel * armsRaceTraitCostMultiplier(cell.features?.cellWall, settings) +
    breachLevel * settings.lyticBreachMaintenanceCostPerLevel * armsRaceTraitCostMultiplier(cell.features?.lyticBreach, settings)
  );
}

function parasitismDivisionSurchargeFor(cell: Protocell, settings: AbiogenesisSettings): number {
  const parasiteLevel = clamp(Math.floor(cell.parasiteLevel ?? 0), 0, Math.max(0, Math.floor(settings.maxParasiteLevel)));
  const resistance = clamp(Math.floor(cell.parasiteResistance ?? 0), 0, Math.max(0, Math.floor(settings.maxParasiteResistance)));
  return parasiteLevel * settings.parasiteDivisionCostPerLevel + resistance * settings.parasiteResistanceDivisionCostPerLevel;
}

function parasitismMaintenanceCostFor(cell: Protocell, settings: AbiogenesisSettings): number {
  const parasiteLevel = clamp(Math.floor(cell.parasiteLevel ?? 0), 0, Math.max(0, Math.floor(settings.maxParasiteLevel)));
  const resistance = clamp(Math.floor(cell.parasiteResistance ?? 0), 0, Math.max(0, Math.floor(settings.maxParasiteResistance)));
  return parasiteLevel * settings.parasiteMaintenanceCostPerLevel + resistance * settings.parasiteResistanceMaintenanceCostPerLevel;
}

function armsRaceTraitCostMultiplier(
  trait: { costMultiplier?: number } | undefined,
  settings: AbiogenesisSettings
): number {
  return clamp(
    Number.isFinite(trait?.costMultiplier) ? trait!.costMultiplier! : 1,
    clamp(settings.armsRaceMinCostMultiplier, 0, 1),
    1
  );
}

function predatorTraitEnergyCostFactor(cell: Protocell, settings: AbiogenesisSettings): number {
  if (!cell.features?.carnivorous) return 1;
  const level = carnivoryLevel(cell);
  const levelFactor = 1 + Math.max(0, level - 1) * Math.max(0, settings.predatorLevelEnergyCostIncrease);
  const costMultiplier = clamp(
    Number.isFinite(cell.features.carnivorous.costMultiplier) ? cell.features.carnivorous.costMultiplier : 1,
    clamp(settings.predatorMinCostMultiplier, 0, 1),
    1
  );
  return levelFactor * costMultiplier;
}

function predatorDivisionMultiplierFor(cell: Protocell, settings: AbiogenesisSettings): number {
  if (!cell.features?.carnivorous) return 1;
  return settings.predatorDivisionCostMultiplier * predatorTraitEnergyCostFactor(cell, settings);
}

function divisionEnergyRequirementFor(cell: Protocell, settings: AbiogenesisSettings): number {
  const baseRequirement =
    settings.minEnergyToDivide *
    predatorDivisionMultiplierFor(cell, settings) *
    (cell.morphology.divisionCostMultiplier ?? 1) *
    // WP-70: a bigger body is more biomass to copy, so it divides later (r/K trade-off).
    Math.pow(Math.max(0.1, cell.baseSize) / FOUNDER_SIZE, settings.divisionSizeExponent ?? 0);
  return baseRequirement + armsRaceDivisionSurchargeFor(cell, settings) + parasitismDivisionSurchargeFor(cell, settings);
}

function effectiveMaxEnergyFor(cell: Protocell, settings: AbiogenesisSettings): number {
  return Math.max(settings.maxProtocellEnergy, divisionEnergyRequirementFor(cell, settings));
}

function updateVisualGrowthSize(cell: Protocell, settings: AbiogenesisSettings): void {
  const baselineEnergy = Math.min(settings.startingProtocellEnergy, cell.maxEnergy);
  const energyRange = Math.max(1, cell.maxEnergy - baselineEnergy);
  const progress = clamp((cell.energy - baselineEnergy) / energyRange, 0, 1);
  const stage = progress <= 0 ? 0 : Math.min(3, Math.floor((progress - 0.0001) * 3) + 1);
  cell.size = cell.baseSize * (1 + stage * 0.12);
}

function computeMorphology(membrane: number[], baseSize: number): ProtocellMorphology {
  const normalized = normalizeMembrane(membrane);
  let roughnessTotal = 0;
  let mean = 0;
  let xMoment = 0;
  let yMoment = 0;
  let centroidX = 0;
  let centroidY = 0;
  let secondDifferenceTotal = 0;
  let localPeakCount = 0;
  let perimeter = 0;

  for (let index = 0; index < normalized.length; index += 1) {
    const value = normalized[index];
    const previous = normalized[(index - 1 + normalized.length) % normalized.length];
    const next = normalized[(index + 1) % normalized.length];
    const angle = (index / normalized.length) * Math.PI * 2;
    const nextAngle = ((index + 1) / normalized.length) * Math.PI * 2;
    roughnessTotal += Math.abs(value - next);
    secondDifferenceTotal += Math.abs(previous - 2 * value + next);
    if (value > previous + 0.045 && value > next + 0.045) localPeakCount += 1;
    mean += value;
    xMoment += Math.abs(Math.cos(angle)) * value;
    yMoment += Math.abs(Math.sin(angle)) * value;
    centroidX += Math.cos(angle) * value;
    centroidY += Math.sin(angle) * value;
    const x0 = Math.cos(angle) * value;
    const y0 = Math.sin(angle) * value;
    const x1 = Math.cos(nextAngle) * next;
    const y1 = Math.sin(nextAngle) * next;
    perimeter += Math.hypot(x1 - x0, y1 - y0);
  }

  mean /= normalized.length;
  let variance = 0;
  for (const value of normalized) variance += (value - mean) * (value - mean);
  variance /= normalized.length;

  const roughness = clamp((roughnessTotal / normalized.length) / 0.18 + variance / 0.032, 0, 1);
  const elongation = clamp(Math.abs(xMoment - yMoment) / Math.max(0.001, Math.max(xMoment, yMoment)), 0, 1);
  const asymmetry = clamp(Math.hypot(centroidX, centroidY) / Math.max(0.001, mean * normalized.length), 0, 1);
  const surfaceArea = clamp(perimeter / (2 * Math.PI), 0.72, 1.55);
  const spikiness = clamp(
    (secondDifferenceTotal / normalized.length) / 0.11 + localPeakCount / Math.max(1, normalized.length * 0.45),
    0,
    1
  );
  const compactness = clamp(1 - roughness * 0.4 - spikiness * 0.28 - elongation * 0.18 - asymmetry * 0.24, 0, 1);
  const sizeRatio = baseSize / FOUNDER_SIZE;
  const stability = clamp(0.22 + compactness * 0.62 + (1 - elongation) * 0.12 - asymmetry * 0.18 - spikiness * 0.1, 0.08, 1);
  const drag = clamp(
    0.24 + roughness * 0.3 + spikiness * 0.22 + asymmetry * 0.16 + elongation * 0.08 + Math.max(0, sizeRatio - 1) * 0.14,
    0.16,
    0.96
  );
  const captureRadius = baseSize * (1.04 + roughness * 0.18 + spikiness * 0.16 + surfaceArea * 0.05 + Math.max(0, sizeRatio - 1) * 0.16);
  const sinkRate = clamp(
    0.026 + sizeRatio ** 1.45 * 0.044 + (1 - compactness) * 0.006 + spikiness * 0.003 - Math.max(0, 1 - sizeRatio) * 0.01,
    0.024,
    0.13
  );
  const flowCoupling = clamp(
    0.024 + roughness * 0.004 + spikiness * 0.003 - Math.max(0, sizeRatio - 1) * 0.011 + Math.max(0, 1 - sizeRatio) * 0.006,
    0.009,
    0.04
  );
  const feedingEfficiency = clamp(0.94 + roughness * 0.18 + spikiness * 0.22 + Math.max(0, surfaceArea - 1) * 0.28 - compactness * 0.03, 0.72, 1.45);
  const divisionCostMultiplier = clamp(
    1 + roughness * 0.08 + spikiness * 0.12 + elongation * 0.05 + asymmetry * 0.08 + Math.max(0, surfaceArea - 1) * 0.1,
    0.96,
    1.36
  );
  const maintenanceMultiplier = clamp(
    1 + roughness * 0.06 + spikiness * 0.1 + asymmetry * 0.08 + Math.max(0, surfaceArea - 1) * 0.08,
    0.96,
    1.32
  );
  const swimmingEfficiency = clamp(1 + elongation * 0.22 - roughness * 0.08 - spikiness * 0.07 - asymmetry * 0.06, 0.72, 1.28);
  const turningEfficiency = clamp(1 - elongation * 0.28 - asymmetry * 0.14 - spikiness * 0.06 + roughness * 0.06, 0.58, 1.14);
  const contactFactor = clamp(1 + spikiness * 0.28 + roughness * 0.12 + elongation * 0.07, 0.92, 1.42);

  return {
    roughness,
    compactness,
    elongation,
    asymmetry,
    spikiness,
    surfaceArea,
    drag,
    stability,
    captureRadius,
    sinkRate,
    flowCoupling,
    feedingEfficiency,
    divisionCostMultiplier,
    maintenanceMultiplier,
    swimmingEfficiency,
    turningEfficiency,
    contactFactor
  };
}

function protocellSinkRate(cell: Protocell): number {
  const buoyancy = clamp(Number.isFinite(cell.buoyancy) ? cell.buoyancy : 0.5, 0, 1);
  const baseSink = MAX_SINK_RATE + (MIN_SINK_RATE - MAX_SINK_RATE) * buoyancy;
  const sizeRatio = cell.size / FOUNDER_SIZE;
  const sizeFactor = 1 + clamp(sizeRatio - 1, 0, 1.4) * 0.32;
  const shapeFactor = 1 + (1 - cell.morphology.compactness) * 0.08 + (cell.morphology.spikiness ?? 0) * 0.035;
  return Math.max(MIN_SINK_RATE, baseSink * sizeFactor * shapeFactor);
}

function substrateSurfaceY(x: number, width: number, height: number, settings?: AbiogenesisSettings): number {
  if (settings && usesImageMappedEnvironment(settings)) {
    return imageMappedSubstrateSurfaceY(x, settings);
  }

  return geometryFloorY(settings?.environmentVariant, x, width, height);
}

function imageMappedSubstrateSurfaceY(x: number, settings: AbiogenesisSettings): number {
  const fit = imageBackgroundFit(settings);
  const normalizedX = clamp((x - fit.x) / Math.max(1, fit.width), 0, 1);
  const profile = imageEnvironmentFor(settings).terrainProfile;

  let left = profile[0];
  let right = profile[profile.length - 1];
  for (let index = 0; index < profile.length - 1; index += 1) {
    const current = profile[index];
    const next = profile[index + 1];
    if (normalizedX >= current.x && normalizedX <= next.x) {
      left = current;
      right = next;
      break;
    }
  }

  const span = Math.max(0.0001, right.x - left.x);
  const t = smoothstep(0, 1, (normalizedX - left.x) / span);
  const terrainY = left.y + (right.y - left.y) * t;
  const microContour =
    Math.sin(normalizedX * Math.PI * 18) * fit.height * 0.004 +
    Math.sin(normalizedX * Math.PI * 43 + 0.8) * fit.height * 0.002;
  const y = fit.y + terrainY * fit.height + microContour;

  return clamp(y, settings.worldHeight * 0.54, settings.worldHeight * 0.94);
}

function ventMouthX(vent: Vent, width: number, ventSpecs: readonly VentSpec[] = DEFAULT_VENTS, settings?: AbiogenesisSettings): number {
  if (settings && usesImageMappedEnvironment(settings)) return vent.x;
  const visual = ventSpecs[vent.id - 1];
  return vent.x + (visual?.lean ?? 0) * width;
}

function addDirectSwellFlow(
  x: number,
  y: number,
  out: FlowSample,
  width: number,
  height: number,
  frame: number,
  oceanSwell: number,
  bottomCurrentStrength: number,
  eddyStrength: number
): void {
  // WP-13: terms that depend only on the arguments below (not on x/y) are memoized
  // per argument set; per-point terms keep their exact expressions and order.
  const ctx = directSwellContext(width, height, frame, oceanSwell, bottomCurrentStrength, eddyStrength);
  const time = ctx.time;
  const nx = x / Math.max(1, width);
  const ny = y / Math.max(1, height);
  const phase = ctx.phase;
  const swellStrength = ctx.swellStrength;
  const bottomFactor = smoothstep(0.52, 0.94, ny);
  const lowerMidFactor = smoothstep(0.38, 0.82, ny);
  const swellX =
    Math.sin(time * 0.15 + y * 0.01 + phase) * swellStrength +
    Math.sin(time * 0.07 + x * 0.006 + y * 0.004) * swellStrength * 0.55;
  const swellY = Math.sin(time * 0.09 + x * 0.008 + phase * 0.4) * swellStrength * 0.18;
  const bottomReturnX = ctx.bottomReturnBase * bottomFactor;
  const underVentCrossflow = ctx.underVentBase * lowerMidFactor * Math.exp(-((nx - 0.53) ** 2) / 0.055);
  const bottomSwirlY = Math.sin(time * 0.08 + x * 0.01) * bottomCurrentStrength * oceanSwell * 0.014 * bottomFactor;

  out.vx += swellX + bottomReturnX + underVentCrossflow;
  out.vy += swellY + bottomSwirlY;

  // Only eddies whose bounding box reaches this point; the rest fail `distance > radius`.
  const bucket = circleBucketIndex(ctx.eddyBuckets, x, y);
  const first = bucket >= 0 ? ctx.eddyBuckets.start[bucket] : 0;
  const last = bucket >= 0 ? ctx.eddyBuckets.start[bucket + 1] : EDDY_ZONES.length;
  for (let candidate = first; candidate < last; candidate += 1) {
    const index = bucket >= 0 ? ctx.eddyBuckets.items[candidate] : candidate;
    const eddy = EDDY_ZONES[index];
    const cx = eddy.x * width;
    const cy = eddy.y * height;
    const dx = x - cx;
    const dy = y - cy;
    const radius = ctx.eddyRadius[index];
    const distance = Math.hypot(dx, dy);
    if (distance <= 0.001 || distance > radius) continue;

    const falloff = (1 - distance / radius) ** 1.4;
    const direction = eddy.strength >= 0 ? 1 : -1;
    const swirl = ctx.eddyStrengthScale[index] * falloff * ctx.eddySwellScale * ctx.eddyPulse[index];
    out.vx += (-dy / distance) * swirl * direction;
    out.vy += (dx / distance) * swirl * direction;
  }
}

type DirectSwellContext = {
  width: number;
  height: number;
  frame: number;
  oceanSwell: number;
  bottomCurrentStrength: number;
  eddyStrength: number;
  time: number;
  phase: number;
  swellStrength: number;
  /** Math.sin(time * 0.05 + phase * 0.7) * bottomCurrentStrength * oceanSwell * 0.07 */
  bottomReturnBase: number;
  /** Math.sin(time * 0.032 + phase) * bottomCurrentStrength * 0.038 */
  underVentBase: number;
  /** Math.max(1, eddy.radius * width * 0.95) */
  eddyRadius: Float64Array;
  /** Math.abs(eddy.strength) * eddyStrength */
  eddyStrengthScale: Float64Array;
  /** 0.024 + oceanSwell * 0.034 */
  eddySwellScale: number;
  /** 0.65 + Math.sin(time * 0.1 + eddy.phase) * 0.35 */
  eddyPulse: Float64Array;
  eddyBuckets: CircleBuckets;
};

let lastDirectSwellContext: DirectSwellContext | null = null;
let directSwellEddyBuckets: CircleBuckets | null = null;

function directSwellContext(
  width: number,
  height: number,
  frame: number,
  oceanSwell: number,
  bottomCurrentStrength: number,
  eddyStrength: number
): DirectSwellContext {
  const previous = lastDirectSwellContext;
  if (
    previous &&
    previous.width === width &&
    previous.height === height &&
    previous.frame === frame &&
    previous.oceanSwell === oceanSwell &&
    previous.bottomCurrentStrength === bottomCurrentStrength &&
    previous.eddyStrength === eddyStrength
  ) {
    return previous;
  }

  const time = frame * 0.016;
  const phase = frame * (0.0038 + oceanSwell * 0.0042);
  const eddyRadius = new Float64Array(EDDY_ZONES.length);
  const eddyStrengthScale = new Float64Array(EDDY_ZONES.length);
  const eddyPulse = new Float64Array(EDDY_ZONES.length);
  for (let index = 0; index < EDDY_ZONES.length; index += 1) {
    const eddy = EDDY_ZONES[index];
    eddyRadius[index] = Math.max(1, eddy.radius * width * 0.95);
    eddyStrengthScale[index] = Math.abs(eddy.strength) * eddyStrength;
    eddyPulse[index] = 0.65 + Math.sin(time * 0.1 + eddy.phase) * 0.35;
  }
  const bucketKey = `${width}x${height}`;
  if (directSwellEddyBuckets?.key !== bucketKey) {
    directSwellEddyBuckets = buildCircleBuckets(
      bucketKey,
      EDDY_ZONES.map((eddy, index) => ({ cx: eddy.x * width, cy: eddy.y * height, radius: eddyRadius[index] })),
      width,
      height
    );
  }

  lastDirectSwellContext = {
    width,
    height,
    frame,
    oceanSwell,
    bottomCurrentStrength,
    eddyStrength,
    time,
    phase,
    swellStrength: oceanSwell * 0.05,
    bottomReturnBase: Math.sin(time * 0.05 + phase * 0.7) * bottomCurrentStrength * oceanSwell * 0.07,
    underVentBase: Math.sin(time * 0.032 + phase) * bottomCurrentStrength * 0.038,
    eddyRadius,
    eddyStrengthScale,
    eddySwellScale: 0.024 + oceanSwell * 0.034,
    eddyPulse,
    eddyBuckets: directSwellEddyBuckets
  };
  return lastDirectSwellContext;
}

function effectiveActivity(vent: Vent): number {
  // WP-32: long-term drift multiplies activity (absent = exactly 1, so classic is unchanged).
  const drift = vent.drift ?? 1;
  if (vent.pulseTimer <= 0) return clamp(vent.activity * drift, 0.18, 2.85);
  const pulseProgress = 1 - vent.pulseTimer / 120;
  const pulse = Math.sin(clamp(pulseProgress, 0, 1) * Math.PI) * vent.pulseStrength;
  return clamp((vent.activity + pulse) * drift, 0.18, 2.85);
}

function ventFlowScale(ventOutput: number): number {
  return clamp(0.74 + Math.sqrt(Math.max(0, ventOutput)) * 0.3, 0.35, 1.95);
}

function pickFoodKind(denseFoodFraction: number): "floaty" | "dense" {
  return random() < denseFoodFraction ? "dense" : "floaty";
}

function foodProfile(kind: "floaty" | "dense"): {
  buoyancy: number;
  settlingSpeed: number;
  flowCoupling: number;
  size: number;
  initialVy: number;
  activityBuoyancy: number;
  outputBuoyancy: number;
  eventBuoyancy: number;
} {
  if (kind === "dense") {
    return {
      buoyancy: clamp(0.04 + random() * 0.18, 0.02, 0.28),
      settlingSpeed: 0.095 + random() * 0.135,
      flowCoupling: 0.34 + random() * 0.24,
      size: 1.55 + random() * 0.72,
      initialVy: 0.05 + random() * 0.12,
      activityBuoyancy: 0.004,
      outputBuoyancy: 0.035,
      eventBuoyancy: 0.018
    };
  }

  return {
    buoyancy: clamp(0.68 + random() * 0.24, 0.58, 0.98),
    settlingSpeed: 0.006 + random() * 0.012,
    flowCoupling: 0.96 + random() * 0.28,
    size: 0.95 + random() * 0.58,
    initialVy: -0.012 + random() * 0.026,
    activityBuoyancy: 0.02,
    outputBuoyancy: 0.12,
    eventBuoyancy: 0.12
  };
}

function foodWeightFactor(particle: ChemicalParticle): number {
  const raw = clamp((particle.age - FRESH_FOOD_TICKS) / FOOD_WEIGHT_TRANSITION_TICKS, 0, 1);
  return raw * raw * (3 - 2 * raw);
}

function foodCloudKindFromEnergy(floatyEnergy: number, denseEnergy: number, settledLikeEnergy: number): FoodCloudKind {
  const total = Math.max(0.0001, floatyEnergy + denseEnergy);
  const denseRatio = denseEnergy / total;
  const settledRatio = settledLikeEnergy / total;
  if (denseRatio > 0.62 || settledRatio > 0.72) return "sedimentCloud";
  if (floatyEnergy / total > 0.68) return "plumeCloud";
  return "mixedCloud";
}

function emitterFoodCloudKind(emitter: FoodEmitter): FoodCloudKind {
  if (emitter.kind === "baseCrack" || emitter.kind === "diffuseSeep") {
    return emitter.denseFraction > 0.58 ? "sedimentCloud" : "mixedCloud";
  }
  if (emitter.kind === "microStack" || emitter.kind === "sidePore") return emitter.denseFraction > 0.45 ? "mixedCloud" : "plumeCloud";
  return "plumeCloud";
}

function intermittentEmitterPulse(id: string, frame: number): number {
  const seed = hashStringToUnit(id);
  const period = 180 + seed * 260;
  const width = 12 + seed * 18;
  const phase = (frame + seed * period * 7.3) % period;
  if (phase > width) return 0;
  const envelope = Math.sin((phase / width) * Math.PI);
  const flicker = 0.82 + Math.sin(frame * 0.19 + seed * 17) * 0.18;
  return envelope * flicker;
}

function hashStringToUnit(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 10000) / 10000;
}

function foodCloudKindFlowMultiplier(kind: FoodCloudKind): number {
  if (kind === "plumeCloud" || kind === "bloomCloud") return 1;
  if (kind === "mixedCloud") return 0.7;
  return 0.4;
}

function foodCloudKindSettling(kind: FoodCloudKind): number {
  if (kind === "sedimentCloud") return 0.026;
  if (kind === "mixedCloud") return 0.011;
  return 0.002;
}

function updateFoodCloudDensity(cloud: FoodCloud): void {
  const normalizedArea = Math.max(1, (Math.PI * cloud.radius * cloud.radius) / 100);
  cloud.density = cloud.energy / normalizedArea;
}

function mergeFoodClouds(target: FoodCloud, incoming: FoodCloud, maxRadius: number): void {
  const totalEnergy = Math.max(0.0001, target.energy + incoming.energy);
  target.x = (target.x * target.energy + incoming.x * incoming.energy) / totalEnergy;
  target.y = (target.y * target.energy + incoming.y * incoming.energy) / totalEnergy;
  target.vx = (target.vx * target.energy + incoming.vx * incoming.energy) / totalEnergy;
  target.vy = (target.vy * target.energy + incoming.vy * incoming.energy) / totalEnergy;
  target.radius = clamp(Math.sqrt(target.radius * target.radius + incoming.radius * incoming.radius * 0.72), 10, maxRadius);
  target.energy = totalEnergy;
  target.kind = mergeFoodCloudKind(target.kind, incoming.kind);
  target.age = Math.min(target.age, incoming.age);
  updateFoodCloudDensity(target);
}

function mergeFoodCloudKind(a: FoodCloudKind, b: FoodCloudKind): FoodCloudKind {
  if (a === b) return a;
  if (a === "bloomCloud" || b === "bloomCloud") return "bloomCloud";
  return "mixedCloud";
}

function visibleFoodParticleCount(totalParticles: number, budget: number): number {
  if (budget <= 0) return 0;
  if (totalParticles <= budget) return totalParticles;
  const stride = Math.max(1, Math.ceil(totalParticles / budget));
  return Math.ceil(totalParticles / stride);
}

function shouldPrecompactSettledParticle(
  particle: ChemicalParticle,
  compactSettledParticles: boolean,
  compactionPressure: number,
  weight: number,
  bottomY: number
): boolean {
  if (!compactSettledParticles || !particle.settled || particle.energy <= 0) return false;
  if (weight < 0.28 && particle.age < FRESH_FOOD_TICKS + FOOD_WEIGHT_TRANSITION_TICKS * 0.35) return false;

  const floorContact = bottomY - particle.y <= Math.max(3, particle.size * 2.2);
  if (!floorContact) return false;

  const speed = Math.abs(particle.vx) + Math.abs(particle.vy);
  const speedPenalty = speed > 0.06 ? 0.35 : 1;
  const pressureChance =
    compactionPressure >= 4
      ? 1
      : compactionPressure >= 2
        ? 0.55
        : 0.12 + compactionPressure * 0.16 + weight * 0.08;
  return random() < clamp(pressureChance * speedPenalty, 0.05, 1);
}

function shouldDepositParticle(
  particle: ChemicalParticle,
  compactSettledParticles: boolean,
  ventLift: number,
  depositBias: number,
  compactionPressure: number,
  weight: number,
  landingBias = 1
): boolean {
  if (!particle.settled || ventLift > 0.045) return false;
  const speed = Math.abs(particle.vx) + Math.abs(particle.vy);
  const maxSettledSpeed = compactSettledParticles
    ? 0.052 + Math.min(0.05, compactionPressure * 0.006) * landingBias
    : 0.018 * landingBias;
  if (speed >= maxSettledSpeed) return false;

  if (compactSettledParticles && compactionPressure >= 4 && weight > 0.35) return true;
  if (landingBias > 1.5 && compactSettledParticles && weight > 0.18 && speed < maxSettledSpeed * 0.8) return true;

  const baseChance = compactSettledParticles
    ? 0.08 + compactionPressure * 0.035 + weight * 0.08
    : 0.012;
  return random() < clamp(baseChance * landingBias, 0.012, 0.9) * clamp(depositBias, 0.35, 2.35);
}

function volcanicEventIntensity(timer: number): number {
  if (timer <= 0) return 0;
  const progress = 1 - timer / VOLCANIC_EVENT_DURATION;
  return Math.sin(clamp(progress, 0, 1) * Math.PI) ** 0.72;
}

function depositIndexForX(x: number, width: number, count: number): number {
  return Math.floor(clamp((x / Math.max(1, width)) * count, 0, count - 1));
}

function ambientCurrent(x: number, y: number, width: number, height: number, frame: number, swell: number, phase: number): FlowSample {
  const nx = x / Math.max(1, width);
  const ny = y / Math.max(1, height);
  const time = frame * 0.004;
  const broadDrift =
    Math.sin(time + ny * 4.2) * 0.0032 +
    Math.sin(time * 0.63 + nx * 7.1) * 0.0018 +
    Math.sin(phase * 0.9 + ny * 3.6) * swell * 0.009;
  const verticalSway = Math.cos(time * 0.78 + nx * 5.6 + ny * 2.4) * (0.0014 + swell * 0.0018);
  const basinReturn = ny > 0.62 ? Math.sin(time * 0.9 + nx * 8.5 + phase) * (0.0022 + swell * 0.004) : 0;
  return { vx: broadDrift + basinReturn, vy: verticalSway + Math.sin(time * 0.52 + nx * 3.8) * 0.0008 };
}

type PreparedTerrainFlowFeature = {
  feature: (typeof TERRAIN_FEATURES)[number];
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  cos: number;
  sin: number;
};

function prepareTerrainFlowFeatures(width: number, height: number): PreparedTerrainFlowFeature[] {
  return TERRAIN_FEATURES.map((feature) => ({
    feature,
    cx: feature.x * width,
    cy: feature.y * height,
    rx: feature.rx * width,
    ry: feature.ry * height,
    cos: Math.cos(feature.angle),
    sin: Math.sin(feature.angle)
  }));
}

function applyTerrainFlow(
  px: number,
  py: number,
  vx: number,
  vy: number,
  features: PreparedTerrainFlowFeature[],
  frame: number,
  swell: number
): FlowSample {
  let nextVx = vx;
  let nextVy = vy;

  for (const prepared of features) {
    const { feature, cx, cy, rx, ry, cos, sin } = prepared;
    const localX = ((px - cx) * cos + (py - cy) * sin) / Math.max(1, rx);
    const localY = (-(px - cx) * sin + (py - cy) * cos) / Math.max(1, ry);
    const influence = Math.exp(-(localX * localX + localY * localY));
    if (influence < 0.015) continue;

    if (feature.type === "boulder" || feature.type === "ridge" || feature.type === "remnant") {
      const wake = localY < 0.55 ? Math.exp(-(localX * localX * 1.35 + localY * localY * 0.32)) : influence * 0.22;
      const damping = 1 - wake * 0.2 * feature.strength;
      nextVx *= damping;
      nextVy *= damping;
      const aroundX = -localY * cos - localX * sin;
      const aroundY = localX * cos - localY * sin;
      const ridgeSplit = feature.type === "ridge" ? 1.35 : 1;
      nextVx += aroundX * 0.0125 * ridgeSplit * feature.strength * influence;
      nextVy += aroundY * 0.008 * ridgeSplit * feature.strength * influence;
      if (localY < 0.2) {
        nextVx += -localX * 0.0075 * ridgeSplit * feature.strength * wake;
        nextVy += 0.007 * feature.strength * wake;
      }
    } else if (feature.type === "basin") {
      const basin = Math.exp(-(localX * localX * 1.3 + localY * localY * 0.72));
      nextVx *= 1 - basin * 0.32 * feature.strength;
      nextVy *= 1 - basin * 0.36 * feature.strength;
      nextVx += -localX * 0.008 * feature.strength * basin - localY * 0.005 * feature.strength * influence;
      nextVy += 0.011 * feature.strength * basin + localX * 0.0045 * feature.strength * influence;
    } else if (feature.type === "channel") {
      const channel = Math.exp(-(localX * localX * 2.8 + localY * localY * 0.35));
      nextVx += Math.sin(feature.angle) * (0.03 + swell * 0.014) * feature.strength * channel;
      nextVy -= Math.cos(feature.angle) * (0.037 + swell * 0.01) * feature.strength * channel;
    } else if (feature.type === "eddy") {
      const spin = feature.strength * influence * (0.012 + swell * 0.009 + Math.sin(frame * 0.01 + feature.x * 18) * 0.003);
      nextVx += -localY * spin;
      nextVy += localX * spin;
    } else if (feature.type === "overhang") {
      const pocket = Math.exp(-(localX * localX * 1.5 + (localY - 0.65) * (localY - 0.65) * 1.8));
      nextVx *= 1 - pocket * 0.36 * feature.strength;
      nextVy *= 1 - pocket * 0.44 * feature.strength;
      nextVx += -localX * 0.004 * pocket * feature.strength;
      nextVy += 0.008 * pocket * feature.strength;
    } else if (feature.type === "alcove") {
      const pocket = Math.exp(-(localX * localX * 1.1 + localY * localY * 0.95));
      const spin = feature.strength * pocket * 0.0085;
      nextVx *= 1 - pocket * 0.28 * feature.strength;
      nextVy *= 1 - pocket * 0.38 * feature.strength;
      nextVx += -localX * 0.006 * pocket + -localY * spin;
      nextVy += 0.008 * pocket + localX * spin;
    }
  }

  return { vx: nextVx, vy: nextVy };
}

function applyImageMappedTerrainFlow(
  px: number,
  py: number,
  vx: number,
  vy: number,
  settings: AbiogenesisSettings,
  habitatZones: HabitatZone[],
  frame: number
): FlowSample {
  const width = settings.worldWidth;
  const height = settings.worldHeight;
  const strataMap = isStrataVentMap(settings);
  const floorY = imageMappedSubstrateSurfaceY(px, settings);
  const leftFloor = imageMappedSubstrateSurfaceY(px - width * 0.012, settings);
  const rightFloor = imageMappedSubstrateSurfaceY(px + width * 0.012, settings);
  const slope = clamp((rightFloor - leftFloor) / Math.max(1, width * 0.024), -0.9, 0.9);
  const distanceAboveFloor = floorY - py;
  const nearFloor = smoothstep(strataMap ? height * 0.16 : height * 0.24, height * 0.02, Math.abs(distanceAboveFloor));
  const belowFloor = smoothstep(0, height * 0.06, py - floorY);
  const lowerWater = smoothstep(height * 0.58, height * 0.94, py);
  const fit = imageBackgroundFit(settings);
  const normalizedX = clamp((px - fit.x) / Math.max(1, fit.width), 0, 1);
  const time = frame * 0.004;
  const habitat = sampleHabitatZones(habitatZones, px, py, width, height, frame);

  let nextVx = vx * (1 - nearFloor * 0.16 - belowFloor * 0.32);
  let nextVy = vy * (1 - nearFloor * 0.2 - belowFloor * 0.38);

  // Follow the visible hilly seafloor instead of the classic procedural rock map.
  nextVx += -slope * ((strataMap ? 0.017 : 0.02) + settings.bottomCurrentStrength * (strataMap ? 0.011 : 0.012)) * nearFloor;
  nextVx += Math.sin(time * 0.8 + normalizedX * 9.5) * settings.bottomCurrentStrength * (strataMap ? 0.009 : 0.011) * lowerWater;
  nextVy += Math.max(0, -distanceAboveFloor / Math.max(1, height * 0.08)) * (strataMap ? 0.012 : 0.018);
  if (strataMap && distanceAboveFloor > height * 0.18) {
    const openWaterDrift = smoothstep(height * 0.18, height * 0.5, distanceAboveFloor);
    nextVx += Math.sin(time * 0.45 + normalizedX * 5.6) * settings.oceanSwell * 0.008 * openWaterDrift;
    nextVy += Math.cos(time * 0.38 + normalizedX * 4.2) * settings.oceanSwell * 0.003 * openWaterDrift;
  }

  // Image-specific habitats provide basin retention, channels, and small eddies.
  nextVx = nextVx * habitat.flowMultiplier + habitat.vx;
  nextVy = nextVy * habitat.flowMultiplier + habitat.vy;
  if (habitat.depositBias > 1.1 && nearFloor > 0.2) {
    nextVx *= clamp(1 - (habitat.depositBias - 1) * 0.12 * nearFloor, 0.72, 1);
    nextVy *= clamp(1 - (habitat.depositBias - 1) * 0.16 * nearFloor, 0.68, 1);
  }

  return { vx: nextVx, vy: nextVy };
}

function applyEddyZones(vx: number, vy: number, px: number, py: number, width: number, height: number, frame: number, swell: number, eddyStrength: number): FlowSample {
  let nextVx = vx;
  let nextVy = vy;
  for (const eddy of EDDY_ZONES) {
    const localX = (px - eddy.x * width) / Math.max(1, eddy.radius * width);
    const localY = (py - eddy.y * height) / Math.max(1, eddy.radius * height);
    const distanceSq = localX * localX + localY * localY;
    if (distanceSq > 3.8) continue;
    const influence = Math.exp(-distanceSq * 1.45);
    const phase = frame * (0.0038 + swell * 0.0042);
    const pulse = 0.72 + Math.sin(frame * 0.006 + eddy.phase + phase * 0.25) * 0.28;
    const spin = eddy.strength * eddyStrength * pulse * influence * (0.014 + swell * 0.018);
    const pocket = influence * 0.0018;
    nextVx += -localY * spin - localX * pocket;
    nextVy += localX * spin * 0.82 - localY * pocket * 0.7;
  }
  return { vx: nextVx, vy: nextVy };
}

function habitatZoneBucketsFor(zones: HabitatZone[], width: number, height: number): CircleBuckets {
  // Zones are never mutated in place (a new array replaces them), so the array
  // identity plus world size and zone count identify the geometry.
  // Called per cell per tick: compare numbers first, build the key string only on a miss.
  const cached = habitatBucketCache.get(zones);
  if (cached && cached.width === width && cached.height === height && cached.count === zones.length) return cached.buckets;
  const radiusScale = Math.min(width, height);
  const key = `${width}x${height}:${zones.length}`;
  const buckets = buildCircleBuckets(
    key,
    zones.map((zone) => ({ cx: zone.x * width, cy: zone.y * height, radius: Math.max(1, zone.radius * radiusScale) })),
    width,
    height
  );
  habitatBucketCache.set(zones, { width, height, count: zones.length, buckets });
  return buckets;
}

const habitatBucketCache = new WeakMap<HabitatZone[], { width: number; height: number; count: number; buckets: CircleBuckets }>();

function sampleHabitatZones(
  zones: HabitatZone[] | undefined,
  px: number,
  py: number,
  width: number,
  height: number,
  frame: number,
  buckets?: CircleBuckets
): HabitatSample {
  let flowMultiplier = 1;
  let foodRetention = 0;
  let depositBias = 1;
  let turbulence = 0;
  let vx = 0;
  let vy = 0;
  let dominantKind: HabitatZoneKind = "openWater";
  let dominantId = "open_water";
  let strongestInfluence = 0;
  const radiusScale = Math.min(width, height);
  const zoneList = zones ?? [];
  // With buckets, only zones whose bounding box can reach this point are visited
  // (same order); the rest would fail `distance >= radius` below anyway.
  const bucket = buckets ? circleBucketIndex(buckets, px, py) : -1;
  const first = bucket >= 0 ? buckets!.start[bucket] : 0;
  const last = bucket >= 0 ? buckets!.start[bucket + 1] : zoneList.length;

  for (let candidate = first; candidate < last; candidate += 1) {
    const zone = zoneList[bucket >= 0 ? buckets!.items[candidate] : candidate];
    const cx = zone.x * width;
    const cy = zone.y * height;
    const radius = Math.max(1, zone.radius * radiusScale);
    const dx = px - cx;
    const dy = py - cy;
    const distance = Math.hypot(dx, dy);
    if (distance >= radius) continue;

    const raw = 1 - distance / radius;
    const influence = raw * raw * (3 - 2 * raw);
    if (influence > strongestInfluence) {
      strongestInfluence = influence;
      dominantKind = zone.kind;
      dominantId = zone.id;
    }

    if (zone.flowMultiplier !== undefined) {
      flowMultiplier += (zone.flowMultiplier - 1) * influence;
    }
    foodRetention += (zone.foodRetention ?? 0) * influence;
    depositBias += ((zone.depositBias ?? 1) - 1) * influence;
    turbulence += (zone.turbulence ?? 0) * influence;

    if (zone.channelStrength && zone.channelDirection !== undefined) {
      vx += Math.cos(zone.channelDirection) * zone.channelStrength * influence;
      vy += Math.sin(zone.channelDirection) * zone.channelStrength * influence;
    }

    if (zone.swirlStrength && distance > 0.001) {
      const pulse = 0.78 + Math.sin(frame * 0.006 + zone.x * 17 + zone.y * 11) * 0.22;
      const spin = zone.swirlStrength * influence * pulse;
      vx += (-dy / distance) * spin;
      vy += (dx / distance) * spin * 0.85;
    }
  }

  return {
    kind: dominantKind,
    id: dominantId,
    flowMultiplier: clamp(flowMultiplier, 0.38, 1.55),
    foodRetention: clamp(foodRetention, -0.45, 0.6),
    depositBias: clamp(depositBias, 0.35, 2.35),
    turbulence: clamp(turbulence, 0, 0.7),
    vx,
    vy
  };
}

type SimulationRandomCursor = {
  readonly next: () => number;
  readonly state: number;
};

let simulationSeedCounter = 0;

function createSimulationRandomSeed(): number {
  simulationSeedCounter = (simulationSeedCounter + 0x9e3779b9) >>> 0;
  try {
    if (typeof globalThis.crypto?.getRandomValues === "function") {
      return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] >>> 0;
    }
  } catch {
    // Fall through to local entropy when secure browser entropy is unavailable.
  }

  const highResolutionTime = typeof performance !== "undefined" && Number.isFinite(performance.now())
    ? Math.floor(performance.now() * 1000)
    : 0;
  return mixRandomWord((Date.now() ^ highResolutionTime ^ simulationSeedCounter) >>> 0);
}

function normalizeLoadedRandomState(input: Partial<AbiogenesisState>): { randomSeed: number; randomState: number } {
  const legacySeed = deriveLegacyRandomSeed(input);
  const randomSeed = normalizeRandomWord(input.randomSeed, legacySeed);
  return {
    randomSeed,
    randomState: normalizeRandomWord(input.randomState, randomSeed)
  };
}

function deriveLegacyRandomSeed(input: Partial<AbiogenesisState>): number {
  const raw = isRecord(input) ? input : {};
  let hash = 0x811c9dc5;
  const mix = (value: unknown): void => {
    const text = String(value ?? "");
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  };

  mix(raw.version);
  mix(raw.elapsedTicks);
  if (isRecord(raw.counters)) {
    for (const key of ["nextProtocellId", "nextProtocellLineageId", "nextChemicalParticleId", "births", "deaths"] as const) {
      mix(raw.counters[key]);
    }
  }
  if (Array.isArray(raw.protocells)) {
    mix(raw.protocells.length);
    for (const cell of raw.protocells) {
      if (!isRecord(cell)) continue;
      mix(cell.id);
      mix(cell.lineageId);
      mix(cell.generation);
      mix(cell.x);
      mix(cell.y);
      mix(cell.energy);
    }
  }
  if (isRecord(raw.species) && !Array.isArray(raw.species)) {
    for (const id of Object.keys(raw.species).sort()) mix(id);
  }
  return mixRandomWord(hash);
}

function createSimulationRandomCursor(initialState: number): SimulationRandomCursor {
  let state = normalizeRandomWord(initialState, 1);
  return {
    next: () => {
      const result = advanceSimulationRandom(state);
      state = result.state;
      return result.value;
    },
    get state() {
      return state;
    }
  };
}

function advanceSimulationRandom(currentState: number): { state: number; value: number } {
  const state = (normalizeRandomWord(currentState, 1) + 0x6d2b79f5) >>> 0;
  let value = state;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return {
    state,
    value: ((value ^ (value >>> 14)) >>> 0) / 0x100000000
  };
}

function mixRandomWord(value: number): number {
  let mixed = value >>> 0;
  mixed ^= mixed >>> 16;
  mixed = Math.imul(mixed, 0x7feb352d);
  mixed ^= mixed >>> 15;
  mixed = Math.imul(mixed, 0x846ca68b);
  mixed ^= mixed >>> 16;
  return mixed >>> 0;
}

function normalizeRandomWord(value: unknown, fallback: number): number {
  const number = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim() !== ""
      ? Number(value)
      : Number.NaN;
  return Number.isFinite(number) ? Math.trunc(number) >>> 0 : Math.trunc(fallback) >>> 0;
}

function withScopedMathRandom<T>(source: () => number, operation: () => T): T {
  return withRandomSource(source, operation);
}

function cloneState(state: AbiogenesisState): AbiogenesisState {
  return JSON.parse(JSON.stringify(state)) as AbiogenesisState;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function finiteNumber(value: unknown, fallback: number, min = -Number.MAX_VALUE, max = Number.MAX_VALUE): number {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
  if (!Number.isFinite(number)) return fallback;
  return clamp(number, min, max);
}

function optionalFiniteNumber(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
  return Number.isFinite(number) ? number : undefined;
}

function normalizeNumberArray(input: unknown, length: number): number[] {
  const next = Array.from({ length }, () => 0);
  if (!Array.isArray(input)) return next;
  const count = Math.min(length, input.length);
  for (let index = 0; index < count; index += 1) {
    next[index] = finiteNumber(input[index], 0, -100000, 100000);
  }
  return next;
}

function maxId(items: Array<{ id: number }>): number {
  return items.reduce((max, item) => Math.max(max, Math.floor(finiteNumber(item.id, 0, 0, Number.MAX_SAFE_INTEGER))), 0);
}

function isEnvironmentVariantId(value: unknown): value is AbiogenesisSettings["environmentVariant"] {
  return (
    value === "classic" ||
    value === "deepSeaVentVisuals" ||
    value === "imageBackground" ||
    value === "basinVentMap" ||
    value === "ecologyVentMap" ||
    value === "cavernVentMap" ||
    value === "strataVentMap" ||
    value === "terrarium"
  );
}

function isFoodEmitterKind(value: unknown): value is FoodEmitterKind {
  return value === "mainVent" || value === "sidePore" || value === "baseCrack" || value === "diffuseSeep" || value === "microStack";
}

function isBottomSeepKind(value: unknown): value is BottomSeepKind {
  return value === "crackSeep" || value === "diffuseSeepBand" || value === "microSeep";
}

function isHabitatZoneKind(value: unknown): value is HabitatZoneKind {
  return value === "ventCore" || value === "plumeEdge" || value === "basin" || value === "shelter" || value === "channel" || value === "eddy" || value === "openWater";
}

function isUpgradeType(value: unknown): value is UpgradeType {
  return value === "movement" || value === "rhythmicBeating" || value === "carnivorous" || value === "cellWall" || value === "lyticBreach" || value === "parasitism";
}

function isTankHistoryEventType(value: unknown): value is TankHistoryEvent["type"] {
  return (
    value === "species_origin" ||
    value === "innovation_acquired" ||
    value === "species_dominant" ||
    value === "species_extinct" ||
    value === "population_boom" ||
    value === "population_crash" ||
    value === "first_predation" ||
    value === "predation_milestone" ||
    value === "mass_extinction"
  );
}

function randomBetween(min: number, max: number): number {
  return min + (max - min) * random();
}

function wrapAngle(angle: number): number {
  const fullTurn = Math.PI * 2;
  const wrapped = angle % fullTurn;
  return wrapped < 0 ? wrapped + fullTurn : wrapped;
}

function upgradeColor(type: UpgradeType): string {
  switch (type) {
    case "movement":
      return "#ffb45f";
    case "rhythmicBeating":
      return "#63d8ff";
    case "carnivorous":
      return "#ff4f87";
    case "cellWall":
      return "#b8f6ff";
    case "lyticBreach":
      return "#d58cff";
    case "parasitism":
      return "#66ff91";
  }
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
